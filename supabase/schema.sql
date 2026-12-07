-- =====================================================================
-- Mana Bazar — production database schema for Supabase (Postgres)
--
-- HOW TO RUN: Supabase dashboard → SQL Editor → New query → paste this
-- whole file → Run. Then run supabase/seed.sql once.
-- Safe to re-run: everything uses "if not exists" / "create or replace".
--
-- Roles: customer, owner (shop owner), delivery (delivery partner), admin.
-- Every table has Row Level Security (RLS) on, so each person can only
-- read/write the rows they are allowed to — even if someone copies the
-- public "anon" key out of the website.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- 1. PROFILES (one row per login, linked to Supabase Auth)
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  role        text not null default 'customer'
              check (role in ('customer','owner','delivery','admin')),
  name        text not null default '',
  phone       text not null default '',
  address     text,
  lat         double precision,
  lng         double precision,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

-- Helper functions used by the security policies below.
create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and active
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'admin' from public.profiles where id = auth.uid() and active), false)
$$;

-- "Trusted" = admin user, OR the server itself (Supabase SQL editor,
-- service-role key used by our payment webhook). Normal logged-in users
-- and visitors are never trusted.
create or replace function public.is_trusted() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or coalesce(current_setting('mana.internal', true), '') = 'on'
      or coalesce(nullif(current_setting('role', true), ''), 'none') not in ('authenticated', 'anon')
$$;

-- When someone signs up, create their profile automatically.
-- They may sign up as customer, owner or delivery — never as admin.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  wanted text := coalesce(new.raw_user_meta_data->>'role', 'customer');
begin
  if wanted not in ('customer','owner','delivery') then
    wanted := 'customer';
  end if;
  insert into public.profiles (id, role, name, phone, address)
  values (
    new.id,
    wanted,
    coalesce(new.raw_user_meta_data->>'name', ''),
    coalesce(new.raw_user_meta_data->>'phone', ''),
    new.raw_user_meta_data->>'address'
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Nobody can change their own role or blocked status; only admin can.
create or replace function public.protect_profile_fields() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_trusted() then
    new.role := old.role;
    new.active := old.active;
  end if;
  return new;
end $$;

drop trigger if exists protect_profile_fields on public.profiles;
create trigger protect_profile_fields
  before update on public.profiles
  for each row execute function public.protect_profile_fields();

-- First-run admin: the very first logged-in person who calls this becomes
-- admin. After one admin exists it does nothing (no hardcoded admin).
create or replace function public.claim_first_admin() returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return false; end if;
  if exists (select 1 from public.profiles where role = 'admin') then return false; end if;
  perform set_config('mana.internal', 'on', true);
  update public.profiles set role = 'admin' where id = auth.uid();
  perform set_config('mana.internal', 'off', true);
  return true;
end $$;

-- ---------------------------------------------------------------------
-- 2. CATEGORIES (admin can add new business categories any time)
-- ---------------------------------------------------------------------
create table if not exists public.categories (
  id          text primary key,              -- e.g. 'grocery'
  name        text not null,                 -- English
  name_te     text not null default '',      -- Telugu
  icon        text not null default '🏪',
  color       text not null default '#f5f5f5',
  group_name  text not null default 'Other', -- e.g. 'Food & Beverages'
  kind        text not null default 'products'
              check (kind in ('products','services')), -- salon/laundry = services
  sort        int  not null default 100,
  active      boolean not null default true
);

-- ---------------------------------------------------------------------
-- 3. SHOPS (+ KYC verification)
-- ---------------------------------------------------------------------
create table if not exists public.shops (
  id                  uuid primary key default gen_random_uuid(),
  owner_id            uuid references public.profiles(id) on delete set null,
  name                text not null,
  category_id         text not null references public.categories(id),
  address             text not null default '',
  icon                text not null default '🏪',
  banner_url          text,
  lat                 double precision,
  lng                 double precision,
  phone               text not null default '',
  upi_id              text,
  is_open             boolean not null default true,
  closed_message      text,                     -- shown when shop is OFF
  status              text not null default 'pending'
                      check (status in ('pending','approved','rejected','blocked')),
  -- KYC details for admin verification
  kyc_status          text not null default 'not_submitted'
                      check (kyc_status in ('not_submitted','submitted','verified','rejected')),
  owner_legal_name    text,
  gst_number          text,
  fssai_number        text,                     -- food shops
  drug_license_number text,                     -- medical shops
  trade_license_number text,
  kyc_doc_path        text,                     -- file in private 'kyc-docs' bucket
  kyc_note            text,                     -- admin's reason if rejected
  eta_minutes         int not null default 30,  -- prep/pack time
  min_order           numeric(10,2) not null default 0,
  delivery_radius_km  numeric(5,2) not null default 5,
  rating_avg          numeric(3,2) not null default 0,
  rating_count        int not null default 0,
  prices_confirmed_at timestamptz,              -- daily price check by owner
  is_sample           boolean not null default false,
  created_at          timestamptz not null default now()
);
create index if not exists shops_owner_idx on public.shops(owner_id);
create index if not exists shops_category_idx on public.shops(category_id);

-- Owners can edit their shop, but only admin can approve / verify KYC.
create or replace function public.protect_shop_fields() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_trusted() then
    new.status      := old.status;
    new.kyc_note    := old.kyc_note;
    new.rating_avg  := old.rating_avg;
    new.rating_count:= old.rating_count;
    new.is_sample   := old.is_sample;
    new.owner_id    := old.owner_id;
    -- owner may move KYC to 'submitted' but never to 'verified'
    if new.kyc_status not in ('not_submitted','submitted') then
      new.kyc_status := old.kyc_status;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists protect_shop_fields on public.shops;
create trigger protect_shop_fields
  before update on public.shops
  for each row execute function public.protect_shop_fields();

-- New shops always start as pending (even if someone sends other values).
create or replace function public.new_shop_defaults() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_trusted() then
    new.status := 'pending';
    new.is_sample := false;
    new.owner_id := auth.uid();
    if new.kyc_status not in ('not_submitted','submitted') then
      new.kyc_status := 'not_submitted';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists new_shop_defaults on public.shops;
create trigger new_shop_defaults
  before insert on public.shops
  for each row execute function public.new_shop_defaults();

-- ---------------------------------------------------------------------
-- 4. PRODUCTS (and services like haircut / laundry per kg)
-- ---------------------------------------------------------------------
create table if not exists public.products (
  id          uuid primary key default gen_random_uuid(),
  shop_id     uuid not null references public.shops(id) on delete cascade,
  name        text not null,
  description text,
  price       numeric(10,2) not null check (price >= 0),
  mrp         numeric(10,2),
  unit        text not null default '1 pc',
  emoji       text not null default '📦',
  image_url   text,
  in_stock    boolean not null default true,
  stock_qty   int,                               -- null = not tracked
  offer_text  text,                              -- e.g. 'Buy 2 get 1'
  barcode     text,                              -- EAN/UPC printed on the pack
  updated_at  timestamptz not null default now(),
  created_at  timestamptz not null default now()
);
create index if not exists products_shop_idx on public.products(shop_id);
alter table public.products add column if not exists barcode text;  -- for older databases
create index if not exists products_barcode_idx on public.products (barcode) where barcode is not null;
create unique index if not exists products_shop_barcode_uniq on public.products (shop_id, barcode)
  where barcode is not null and barcode <> '';

-- ---------------------------------------------------------------------
-- 5. DELIVERY PARTNERS (extra details for role = 'delivery')
-- ---------------------------------------------------------------------
create table if not exists public.delivery_partners (
  id              uuid primary key references public.profiles(id) on delete cascade,
  vehicle_type    text not null default 'bike',
  vehicle_number  text,
  driving_license text,
  approved        boolean not null default false,  -- admin approves
  is_online       boolean not null default false,
  current_lat     double precision,
  current_lng     double precision,
  last_seen       timestamptz,
  created_at      timestamptz not null default now()
);

create or replace function public.protect_partner_fields() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_trusted() then
    if tg_op = 'INSERT' then
      new.approved := false;
      new.id := auth.uid();
    else
      new.approved := old.approved;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists protect_partner_fields on public.delivery_partners;
create trigger protect_partner_fields
  before insert or update on public.delivery_partners
  for each row execute function public.protect_partner_fields();

-- ---------------------------------------------------------------------
-- 6. SETTINGS (single row, admin-controlled)
-- ---------------------------------------------------------------------
create table if not exists public.settings (
  id                     int primary key default 1 check (id = 1),
  delivery_fee           numeric(10,2) not null default 20,
  free_delivery_above    numeric(10,2) not null default 499,
  commission_percent     numeric(5,2)  not null default 5,
  partner_pay_per_order  numeric(10,2) not null default 25,
  support_phone          text
);
insert into public.settings (id) values (1) on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- 7. PROMO CODES & HOME BANNERS
-- ---------------------------------------------------------------------
create table if not exists public.promo_codes (
  code          text primary key,               -- e.g. 'WELCOME50'
  description   text not null default '',
  discount_type text not null default 'flat' check (discount_type in ('flat','percent')),
  value         numeric(10,2) not null check (value > 0),
  min_order     numeric(10,2) not null default 0,
  max_discount  numeric(10,2),
  shop_id       uuid references public.shops(id) on delete cascade, -- null = all shops
  active        boolean not null default true,
  expires_at    timestamptz,
  created_at    timestamptz not null default now()
);

create table if not exists public.banners (
  id         uuid primary key default gen_random_uuid(),
  title      text not null,
  subtitle   text,
  image_url  text,
  shop_id    uuid references public.shops(id) on delete cascade,
  promo_code text references public.promo_codes(code) on delete set null,
  active     boolean not null default true,
  sort       int not null default 100,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 8. ORDERS
-- ---------------------------------------------------------------------
create sequence if not exists public.order_seq start 1001;

create table if not exists public.orders (
  id                  uuid primary key default gen_random_uuid(),
  code                text unique not null default ('MB' || nextval('public.order_seq')),
  customer_id         uuid not null references public.profiles(id),
  shop_id             uuid not null references public.shops(id),
  delivery_partner_id uuid references public.profiles(id),
  items               jsonb not null,            -- [{product_id,name,price,qty,unit,emoji}]
  item_total          numeric(10,2) not null,
  delivery_fee        numeric(10,2) not null default 0,
  discount            numeric(10,2) not null default 0,
  promo_code          text,
  total               numeric(10,2) not null,
  payment_method      text not null check (payment_method in ('cod','upi','razorpay')),
  payment_status      text not null default 'pending'
                      check (payment_status in ('pending','paid','failed','refunded')),
  razorpay_order_id   text,
  razorpay_payment_id text,
  allow_substitutes   boolean not null default true,
  address             text not null,
  lat                 double precision,
  lng                 double precision,
  note                text,
  status              text not null default 'placed'
                      check (status in ('placed','accepted','packed','picked_up',
                                        'out_for_delivery','delivered','cancelled','rejected')),
  history             jsonb not null default '[]'::jsonb,
  created_at          timestamptz not null default now(),
  delivered_at        timestamptz
);
create index if not exists orders_customer_idx on public.orders(customer_id);
create index if not exists orders_shop_idx on public.orders(shop_id);
create index if not exists orders_partner_idx on public.orders(delivery_partner_id);
create index if not exists orders_status_idx on public.orders(status);

-- Is the current user allowed to see this order?
create or replace function public.can_see_order(o public.orders) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or o.customer_id = auth.uid()
      or o.delivery_partner_id = auth.uid()
      or exists (select 1 from public.shops s where s.id = o.shop_id and s.owner_id = auth.uid())
$$;

-- Is the current user an approved delivery partner who is online?
create or replace function public.is_available_partner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.delivery_partners p
                 where p.id = auth.uid() and p.approved and p.is_online)
$$;

-- Can the current user see this person's profile (name/phone)?
-- Yes if it's themselves, they're admin, or they share an order.
create or replace function public.can_see_profile(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select pid = auth.uid() or public.is_admin()
      or exists (select 1 from public.orders o
                 left join public.shops s on s.id = o.shop_id
                 where public.can_see_order(o)
                   and pid in (o.customer_id, o.delivery_partner_id, s.owner_id))
$$;

-- Keep order rules on the server so nobody can cheat from the browser:
--  * the customer cannot mark their own order paid or change prices
--  * every status change is recorded in history
create or replace function public.guard_order_update() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  is_owner boolean := exists (select 1 from public.shops s where s.id = old.shop_id and s.owner_id = auth.uid());
begin
  if public.is_trusted() then
    null; -- admin / server may change anything
  else
    -- money / item fields are frozen after placing the order
    new.items := old.items; new.item_total := old.item_total;
    new.delivery_fee := old.delivery_fee; new.discount := old.discount;
    new.total := old.total; new.customer_id := old.customer_id;
    new.shop_id := old.shop_id; new.promo_code := old.promo_code;
    -- payment status only changes through the Razorpay webhook (service role)
    -- or by the shop confirming a COD/UPI payment
    if not is_owner then
      new.payment_status := old.payment_status;
      new.razorpay_payment_id := old.razorpay_payment_id;
    end if;

    if old.customer_id = auth.uid() and not is_owner then
      -- customer may only cancel before the shop accepts
      if new.status <> old.status and not (new.status = 'cancelled' and old.status = 'placed') then
        raise exception 'You can only cancel before the shop accepts the order';
      end if;
      new.delivery_partner_id := old.delivery_partner_id;
    elsif is_owner then
      if new.status not in ('placed','accepted','packed','rejected','cancelled','picked_up','out_for_delivery','delivered') then
        new.status := old.status;
      end if;
    elsif public.my_role() = 'delivery' then
      -- a partner may take an unassigned packed order, or update their own
      if old.delivery_partner_id is null and new.delivery_partner_id = auth.uid()
         and old.status in ('accepted','packed') then
        null;
      elsif old.delivery_partner_id = auth.uid() then
        new.delivery_partner_id := old.delivery_partner_id;
        if new.status not in ('picked_up','out_for_delivery','delivered') and new.status <> old.status then
          new.status := old.status;
        end if;
        if new.status = 'delivered' and old.payment_method = 'cod' then
          new.payment_status := 'paid';
        end if;
      else
        raise exception 'Not your order';
      end if;
    end if;
  end if;

  if new.status <> old.status then
    new.history := old.history || jsonb_build_array(jsonb_build_object('status', new.status, 'at', now(), 'by', auth.uid()));
    if new.status = 'delivered' then new.delivered_at := now(); end if;
  end if;
  return new;
end $$;

drop trigger if exists guard_order_update on public.orders;
create trigger guard_order_update
  before update on public.orders
  for each row execute function public.guard_order_update();

create or replace function public.new_order_defaults() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_trusted() then
    new.customer_id := auth.uid();
    new.status := 'placed';
    new.payment_status := 'pending';
    new.delivery_partner_id := null;
  end if;
  new.history := jsonb_build_array(jsonb_build_object('status', 'placed', 'at', now()));
  return new;
end $$;

drop trigger if exists new_order_defaults on public.orders;
create trigger new_order_defaults
  before insert on public.orders
  for each row execute function public.new_order_defaults();

-- Server-side checkout: prices, delivery fee and promo discount are
-- computed HERE from the database, so a customer cannot edit prices in
-- the browser. The website calls: supabase.rpc('place_order', {...})
create or replace function public.place_order(
  p_shop_id uuid,
  p_items jsonb,              -- [{"product_id": "...", "qty": 2}, ...]
  p_address text,
  p_lat double precision,
  p_lng double precision,
  p_payment_method text,
  p_note text default null,
  p_promo_code text default null,
  p_allow_substitutes boolean default true
) returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  shop public.shops;
  cfg public.settings;
  promo public.promo_codes;
  line jsonb;
  prod public.products;
  lines jsonb := '[]'::jsonb;
  item_total numeric := 0;
  fee numeric := 0;
  disc numeric := 0;
  result public.orders;
begin
  if auth.uid() is null then raise exception 'Please log in first'; end if;
  select * into shop from public.shops where id = p_shop_id;
  if shop.id is null or shop.status <> 'approved' then raise exception 'Shop not available'; end if;
  if not shop.is_open then raise exception 'Shop is closed right now'; end if;
  if p_payment_method not in ('cod','upi','razorpay') then raise exception 'Invalid payment method'; end if;

  for line in select * from jsonb_array_elements(p_items) loop
    select * into prod from public.products
      where id = (line->>'product_id')::uuid and shop_id = p_shop_id;
    if prod.id is null then raise exception 'Item not found'; end if;
    if not prod.in_stock then raise exception '% is out of stock', prod.name; end if;
    if coalesce((line->>'qty')::int, 0) < 1 then raise exception 'Invalid quantity'; end if;
    lines := lines || jsonb_build_array(jsonb_build_object(
      'product_id', prod.id, 'name', prod.name, 'price', prod.price,
      'qty', (line->>'qty')::int, 'unit', prod.unit, 'emoji', prod.emoji));
    item_total := item_total + prod.price * (line->>'qty')::int;
  end loop;
  if jsonb_array_length(lines) = 0 then raise exception 'Cart is empty'; end if;
  if item_total < shop.min_order then raise exception 'Minimum order is ₹%', shop.min_order; end if;

  select * into cfg from public.settings where id = 1;
  fee := case when item_total >= cfg.free_delivery_above then 0 else cfg.delivery_fee end;

  if p_promo_code is not null and length(trim(p_promo_code)) > 0 then
    select * into promo from public.promo_codes
      where code = upper(trim(p_promo_code)) and active
        and (expires_at is null or expires_at > now())
        and (shop_id is null or shop_id = p_shop_id);
    if promo.code is null then raise exception 'Invalid or expired promo code'; end if;
    if item_total < promo.min_order then raise exception 'Promo needs minimum ₹%', promo.min_order; end if;
    disc := case when promo.discount_type = 'flat' then promo.value
                 else round(item_total * promo.value / 100, 2) end;
    if promo.max_discount is not null then disc := least(disc, promo.max_discount); end if;
    disc := least(disc, item_total);
  end if;

  insert into public.orders (customer_id, shop_id, items, item_total, delivery_fee, discount,
                             promo_code, total, payment_method, address, lat, lng, note, allow_substitutes)
  values (auth.uid(), p_shop_id, lines, item_total, fee, disc,
          promo.code, item_total + fee - disc, p_payment_method, p_address, p_lat, p_lng, p_note, p_allow_substitutes)
  returning * into result;
  return result;
end $$;

-- ---------------------------------------------------------------------
-- 9. REVIEWS (one per delivered order) — keeps shop rating up to date
-- ---------------------------------------------------------------------
create table if not exists public.reviews (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid unique not null references public.orders(id) on delete cascade,
  shop_id     uuid not null references public.shops(id) on delete cascade,
  customer_id uuid not null references public.profiles(id),
  rating      int not null check (rating between 1 and 5),
  comment     text,
  created_at  timestamptz not null default now()
);

create or replace function public.refresh_shop_rating() returns trigger
language plpgsql security definer set search_path = public as $$
declare sid uuid := coalesce(new.shop_id, old.shop_id);
begin
  perform set_config('mana.internal', 'on', true);
  update public.shops set
    rating_avg = coalesce((select round(avg(rating)::numeric, 2) from public.reviews where shop_id = sid), 0),
    rating_count = (select count(*) from public.reviews where shop_id = sid)
  where id = sid;
  perform set_config('mana.internal', 'off', true);
  return null;
end $$;

drop trigger if exists refresh_shop_rating on public.reviews;
create trigger refresh_shop_rating
  after insert or update or delete on public.reviews
  for each row execute function public.refresh_shop_rating();

-- ---------------------------------------------------------------------
-- 10. CHAT MESSAGES (customer ↔ shop ↔ delivery partner, per order)
-- ---------------------------------------------------------------------
create table if not exists public.messages (
  id         uuid primary key default gen_random_uuid(),
  order_id   uuid not null references public.orders(id) on delete cascade,
  sender_id  uuid not null default auth.uid() references public.profiles(id),
  body       text not null check (length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists messages_order_idx on public.messages(order_id);

-- ---------------------------------------------------------------------
-- 11. SUPPORT TICKETS (user problems → admin)
-- ---------------------------------------------------------------------
create table if not exists public.support_tickets (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references public.profiles(id),
  order_id    uuid references public.orders(id) on delete set null,
  subject     text not null,
  body        text not null,
  status      text not null default 'open' check (status in ('open','in_progress','resolved')),
  admin_reply text,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 12. ROW LEVEL SECURITY POLICIES
-- ---------------------------------------------------------------------
alter table public.profiles          enable row level security;
alter table public.categories        enable row level security;
alter table public.shops             enable row level security;
alter table public.products          enable row level security;
alter table public.delivery_partners enable row level security;
alter table public.settings          enable row level security;
alter table public.promo_codes       enable row level security;
alter table public.banners           enable row level security;
alter table public.orders            enable row level security;
alter table public.reviews           enable row level security;
alter table public.messages          enable row level security;
alter table public.support_tickets   enable row level security;

-- profiles: see yourself; admin sees all; people linked by an order can
-- see each other's name/phone (needed for delivery + calling).
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select using (public.can_see_profile(id));
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update
  using (id = auth.uid() or public.is_admin());

-- categories / banners / promo codes / settings: everyone reads, admin writes
drop policy if exists categories_read on public.categories;
create policy categories_read on public.categories for select using (true);
drop policy if exists categories_admin on public.categories;
create policy categories_admin on public.categories for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists banners_read on public.banners;
create policy banners_read on public.banners for select using (active or public.is_admin());
drop policy if exists banners_admin on public.banners;
create policy banners_admin on public.banners for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists promo_read on public.promo_codes;
create policy promo_read on public.promo_codes for select using (
  active or public.is_admin()
  or exists (select 1 from public.shops s where s.id = promo_codes.shop_id and s.owner_id = auth.uid()));
drop policy if exists promo_admin on public.promo_codes;
create policy promo_admin on public.promo_codes for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists promo_owner on public.promo_codes;
create policy promo_owner on public.promo_codes for all
  using (exists (select 1 from public.shops s where s.id = promo_codes.shop_id and s.owner_id = auth.uid()))
  with check (exists (select 1 from public.shops s where s.id = promo_codes.shop_id and s.owner_id = auth.uid()));

drop policy if exists settings_read on public.settings;
create policy settings_read on public.settings for select using (true);
drop policy if exists settings_admin on public.settings;
create policy settings_admin on public.settings for update using (public.is_admin());

-- shops: everyone sees approved shops; owner sees own; admin sees all
-- (helper so visitors who can't read orders can still list shops)
create or replace function public.rider_has_order_from(sid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (
    select 1 from public.orders o where o.shop_id = sid and o.delivery_partner_id = auth.uid())
$$;

drop policy if exists shops_read on public.shops;
create policy shops_read on public.shops for select using (
  status = 'approved' or owner_id = auth.uid() or public.is_admin()
  or public.rider_has_order_from(id));
drop policy if exists shops_insert on public.shops;
create policy shops_insert on public.shops for insert
  with check (public.my_role() in ('owner','admin'));
drop policy if exists shops_update on public.shops;
create policy shops_update on public.shops for update
  using (owner_id = auth.uid() or public.is_admin());
drop policy if exists shops_delete on public.shops;
create policy shops_delete on public.shops for delete using (public.is_admin());

-- products: visible if the shop is visible; owner/admin manage
drop policy if exists products_read on public.products;
create policy products_read on public.products for select using (
  exists (select 1 from public.shops s where s.id = products.shop_id
          and (s.status = 'approved' or s.owner_id = auth.uid() or public.is_admin())));
drop policy if exists products_write on public.products;
create policy products_write on public.products for all
  using (public.is_admin() or exists (select 1 from public.shops s where s.id = products.shop_id and s.owner_id = auth.uid()))
  with check (public.is_admin() or exists (select 1 from public.shops s where s.id = products.shop_id and s.owner_id = auth.uid()));

-- delivery partners
drop policy if exists partners_read on public.delivery_partners;
create policy partners_read on public.delivery_partners for select using (
  id = auth.uid() or public.is_admin()
  or exists (select 1 from public.orders o where o.delivery_partner_id = delivery_partners.id
             and public.can_see_order(o) and o.status in ('picked_up','out_for_delivery')));
drop policy if exists partners_insert on public.delivery_partners;
create policy partners_insert on public.delivery_partners for insert
  with check (public.my_role() = 'delivery' or public.is_admin());
drop policy if exists partners_update on public.delivery_partners;
create policy partners_update on public.delivery_partners for update
  using (id = auth.uid() or public.is_admin());

-- orders
drop policy if exists orders_read on public.orders;
create policy orders_read on public.orders for select using (
  public.can_see_order(orders)
  -- approved, online partners can see orders waiting for a rider
  or (orders.delivery_partner_id is null and orders.status in ('accepted','packed')
      and public.is_available_partner()));
drop policy if exists orders_insert on public.orders;
create policy orders_insert on public.orders for insert
  with check (customer_id = auth.uid());
drop policy if exists orders_update on public.orders;
create policy orders_update on public.orders for update using (
  public.can_see_order(orders)
  or (orders.delivery_partner_id is null and orders.status in ('accepted','packed')
      and public.is_available_partner()));

-- reviews: everyone reads; customer reviews their own delivered order
drop policy if exists reviews_read on public.reviews;
create policy reviews_read on public.reviews for select using (true);
drop policy if exists reviews_insert on public.reviews;
create policy reviews_insert on public.reviews for insert with check (
  customer_id = auth.uid()
  and exists (select 1 from public.orders o where o.id = reviews.order_id
              and o.customer_id = auth.uid() and o.status = 'delivered' and o.shop_id = reviews.shop_id));
drop policy if exists reviews_admin on public.reviews;
create policy reviews_admin on public.reviews for delete using (public.is_admin());

-- messages: only people on that order
drop policy if exists messages_read on public.messages;
create policy messages_read on public.messages for select using (
  exists (select 1 from public.orders o where o.id = messages.order_id and public.can_see_order(o)));
drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages for insert with check (
  sender_id = auth.uid()
  and exists (select 1 from public.orders o where o.id = messages.order_id and public.can_see_order(o)));

-- support tickets
drop policy if exists tickets_read on public.support_tickets;
create policy tickets_read on public.support_tickets for select using (user_id = auth.uid() or public.is_admin());
drop policy if exists tickets_insert on public.support_tickets;
create policy tickets_insert on public.support_tickets for insert with check (user_id = auth.uid());
drop policy if exists tickets_admin on public.support_tickets;
create policy tickets_admin on public.support_tickets for update using (public.is_admin());

-- ---------------------------------------------------------------------
-- 13. ADMIN REPORTS (one call returns dashboard numbers)
-- ---------------------------------------------------------------------
create or replace function public.admin_report(p_from timestamptz default now() - interval '30 days',
                                               p_to timestamptz default now())
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb; cfg public.settings;
begin
  if not public.is_trusted() then raise exception 'Admins only'; end if;
  select * into cfg from public.settings where id = 1;
  select jsonb_build_object(
    'orders',            count(*),
    'delivered',         count(*) filter (where status = 'delivered'),
    'cancelled',         count(*) filter (where status in ('cancelled','rejected')),
    'gmv',               coalesce(sum(total) filter (where status = 'delivered'), 0),
    'commission',        coalesce(round(sum(item_total) filter (where status = 'delivered') * cfg.commission_percent / 100, 2), 0),
    'avg_delivery_min',  coalesce(round(avg(extract(epoch from (delivered_at - created_at)) / 60)
                                  filter (where status = 'delivered')), 0),
    'online_paid',       coalesce(sum(total) filter (where payment_status = 'paid' and payment_method <> 'cod'), 0),
    'cod_collected',     coalesce(sum(total) filter (where payment_status = 'paid' and payment_method = 'cod'), 0)
  ) into r
  from public.orders where created_at between p_from and p_to;
  return r || jsonb_build_object(
    'pending_shops',   (select count(*) from public.shops where status = 'pending'),
    'kyc_to_verify',   (select count(*) from public.shops where kyc_status = 'submitted'),
    'partners_online', (select count(*) from public.delivery_partners where is_online and approved),
    'open_tickets',    (select count(*) from public.support_tickets where status <> 'resolved'));
end $$;

-- ---------------------------------------------------------------------
-- 14. STORAGE BUCKETS (product photos public, KYC documents private)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public) values ('product-images', 'product-images', true)
  on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('kyc-docs', 'kyc-docs', false)
  on conflict (id) do nothing;

-- Files are stored under a folder named after the uploader's user id,
-- e.g. product-images/<user-id>/rice.jpg
drop policy if exists product_images_read on storage.objects;
create policy product_images_read on storage.objects for select
  using (bucket_id = 'product-images');
drop policy if exists product_images_write on storage.objects;
create policy product_images_write on storage.objects for insert
  with check (bucket_id = 'product-images' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists product_images_delete on storage.objects;
create policy product_images_delete on storage.objects for delete
  using (bucket_id = 'product-images' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists kyc_read on storage.objects;
create policy kyc_read on storage.objects for select
  using (bucket_id = 'kyc-docs' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
drop policy if exists kyc_write on storage.objects;
create policy kyc_write on storage.objects for insert
  with check (bucket_id = 'kyc-docs' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------------------------------------------------------------------
-- 15. REAL-TIME (orders, live rider location, chat update instantly)
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['orders','delivery_partners','messages','shops','products'] loop
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 16. API PERMISSIONS (which roles may touch which tables / functions)
-- ---------------------------------------------------------------------
-- Remove broad default privileges that bypass row level security.
revoke truncate, trigger, references on all tables in schema public from anon, authenticated;

-- Visitors (not logged in) can only READ public catalog data.
grant select on public.categories, public.shops, public.products, public.settings,
  public.promo_codes, public.banners, public.reviews to anon;

-- Logged-in users: row level security policies decide which rows.
grant select, insert, update, delete on public.profiles, public.categories, public.shops,
  public.products, public.delivery_partners, public.settings, public.promo_codes,
  public.banners, public.orders, public.reviews, public.messages, public.support_tickets
  to authenticated;
grant usage, select on sequence public.order_seq to authenticated;

-- Server (payment webhook) uses service_role.
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Trigger functions: never callable through the API (triggers still fire).
revoke execute on function public.handle_new_user(), public.protect_profile_fields(),
  public.protect_shop_fields(), public.new_shop_defaults(), public.protect_partner_fields(),
  public.guard_order_update(), public.new_order_defaults(), public.refresh_shop_rating()
  from public, anon, authenticated;

-- App actions: logged-in users only (each checks permissions inside).
revoke execute on function public.place_order(uuid, jsonb, text, double precision, double precision, text, text, text, boolean),
  public.claim_first_admin(), public.admin_report(timestamptz, timestamptz)
  from public, anon;
grant execute on function public.place_order(uuid, jsonb, text, double precision, double precision, text, text, text, boolean),
  public.claim_first_admin(), public.admin_report(timestamptz, timestamptz)
  to authenticated;

-- Internal helper: only used by other functions, not by the API.
revoke execute on function public.is_trusted() from public, anon, authenticated;

-- Lets the login screen know whether to show "create first admin" or the
-- normal admin login. Returns only true/false, nothing else.
create or replace function public.admin_exists() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where role = 'admin')
$$;
revoke execute on function public.admin_exists() from public;
grant execute on function public.admin_exists() to anon, authenticated;

-- ---------------------------------------------------------------------
-- 17. PASSWORD RESET BY ADMIN
-- ---------------------------------------------------------------------
-- Admin resets a customer / shop owner / delivery partner password
-- (fallback when SMS OTP is not set up, or the user gets no SMS).
create or replace function public.admin_set_password(p_user_id uuid, p_password text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.is_admin() then raise exception 'Only admin can reset passwords'; end if;
  if p_password is null or length(p_password) < 6 then raise exception 'Password must be at least 6 characters'; end if;
  if exists (select 1 from public.profiles where id = p_user_id and role = 'admin') then
    raise exception 'Admin passwords cannot be reset here';
  end if;
  update auth.users
     set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')), updated_at = now()
   where id = p_user_id;
  if not found then raise exception 'User not found'; end if;
end $$;
revoke all on function public.admin_set_password(uuid, text) from public, anon;
grant execute on function public.admin_set_password(uuid, text) to authenticated;

-- Self-service "Forgot password" (SMS OTP). The browser proves the phone
-- number with a Firebase OTP; the server (/api/reset-password, service role)
-- checks that proof and then calls this. Never callable from the browser.
create or replace function public.reset_password_by_login(p_email text, p_password text)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
declare uid uuid;
begin
  if p_password is null or length(p_password) < 6 then raise exception 'Password must be at least 6 characters'; end if;
  select id into uid from auth.users where lower(email) = lower(p_email);
  if uid is null then return false; end if;
  if exists (select 1 from public.profiles where id = uid and role = 'admin') then
    raise exception 'Admin passwords cannot be reset here';
  end if;
  update auth.users
     set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')), updated_at = now()
   where id = uid;
  return true;
end $$;
revoke all on function public.reset_password_by_login(text, text) from public, anon, authenticated;
grant execute on function public.reset_password_by_login(text, text) to service_role;
-- ---------------------------------------------------------------------
-- 18. SHOP PROFILE, KYC DOCUMENTS, ADMIN CHECKLIST, PRODUCT PHOTOS
-- ---------------------------------------------------------------------
alter table public.shops add column if not exists description text;
alter table public.shops add column if not exists photo_url text;           -- public 'product-images' bucket
alter table public.shops add column if not exists kyc_docs jsonb not null default '[]'::jsonb;  -- [{type,path,name,uploaded_at}]
alter table public.shops add column if not exists admin_checklist jsonb not null default '{}'::jsonb; -- {photo:true, docs:true, phone:true, details:true}
alter table public.shops add column if not exists phone_verified boolean not null default false;

alter table public.products add column if not exists images text[] not null default '{}';
alter table public.products add column if not exists product_type text;      -- sub-category, e.g. 'Rice & Atta'

create index if not exists products_type_idx on public.products (shop_id, product_type);

-- Owners cannot tick the admin checklist or mark their own phone verified.
create or replace function public.protect_shop_fields() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_trusted() then
    new.status      := old.status;
    new.kyc_note    := old.kyc_note;
    new.rating_avg  := old.rating_avg;
    new.rating_count:= old.rating_count;
    new.is_sample   := old.is_sample;
    new.owner_id    := old.owner_id;
    new.admin_checklist := old.admin_checklist;
    new.phone_verified  := old.phone_verified;
    if new.kyc_status not in ('not_submitted','submitted') then
      new.kyc_status := old.kyc_status;
    end if;
  end if;
  return new;
end $$;

create or replace function public.new_shop_defaults() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_trusted() then
    new.status := 'pending';
    new.is_sample := false;
    new.owner_id := auth.uid();
    new.admin_checklist := '{}'::jsonb;
    new.phone_verified := false;
    if new.kyc_status not in ('not_submitted','submitted') then
      new.kyc_status := 'not_submitted';
    end if;
  end if;
  return new;
end $$;

-- Owner's buying cost is private (customers can read products, so it lives apart).
create table if not exists public.product_costs (
  product_id uuid primary key references public.products(id) on delete cascade,
  cost_price numeric(10,2) not null check (cost_price >= 0),
  updated_at timestamptz not null default now()
);
alter table public.product_costs enable row level security;
drop policy if exists product_costs_owner on public.product_costs;
create policy product_costs_owner on public.product_costs for all
  using (public.is_admin() or exists (select 1 from public.products p join public.shops s on s.id = p.shop_id
                                      where p.id = product_costs.product_id and s.owner_id = auth.uid()))
  with check (public.is_admin() or exists (select 1 from public.products p join public.shops s on s.id = p.shop_id
                                      where p.id = product_costs.product_id and s.owner_id = auth.uid()));
grant select, insert, update, delete on public.product_costs to authenticated;
revoke all on public.product_costs from anon;

alter table public.shops add column if not exists notice text;  -- owner's note to customers (offers, timings, holidays)

-- ---------------------------------------------------------------------
-- 19. RAZORPAY ROUTE PAYOUTS (online orders split to shop + rider)
-- ---------------------------------------------------------------------
-- Admin links each shop / rider to their Razorpay Route Linked Account
-- (acc_...). Kept apart from shops / delivery_partners so owners and riders
-- can never change where money goes. Only admin reads or writes it.
create table if not exists public.payout_accounts (
  party_type   text not null check (party_type in ('shop','rider')),
  party_id     uuid not null,              -- shops.id or delivery_partners.id
  account_id   text not null check (account_id ~ '^acc_[A-Za-z0-9]+$'),
  updated_at   timestamptz not null default now(),
  primary key (party_type, party_id)
);
alter table public.payout_accounts enable row level security;
drop policy if exists payout_accounts_admin on public.payout_accounts;
create policy payout_accounts_admin on public.payout_accounts for all
  using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.payout_accounts to authenticated;
revoke all on public.payout_accounts from anon;

-- One row per order per receiver. Written only by the server (service role).
-- status: processing -> sent | failed ; waiting_account when no acc_ linked yet.
create table if not exists public.payouts (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid not null references public.orders(id) on delete cascade,
  party_type    text not null check (party_type in ('shop','rider')),
  party_id      uuid not null,
  account_id    text,
  amount        numeric(10,2) not null check (amount >= 0),
  status        text not null default 'processing'
                check (status in ('processing','sent','failed','waiting_account')),
  razorpay_transfer_id text,
  error         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (order_id, party_type)
);
alter table public.payouts enable row level security;
drop policy if exists payouts_read on public.payouts;
create policy payouts_read on public.payouts for select using (
  public.is_admin()
  or (party_type = 'rider' and party_id = auth.uid())
  or (party_type = 'shop' and exists (select 1 from public.shops s where s.id = payouts.party_id and s.owner_id = auth.uid())));
grant select on public.payouts to authenticated;
revoke all on public.payouts from anon;

-- Master switch: nothing is transferred until the admin turns this on.
alter table public.settings add column if not exists route_enabled boolean not null default false;

-- ---------------------------------------------------------------------
-- 20. MORE DEPARTMENTS: pets, sports & fitness, toys & games, home & kitchen
-- ---------------------------------------------------------------------
insert into public.categories (id, name, name_te, icon, color, group_name, kind, sort) values
  ('pets',         'Pet Supplies',     'పెట్ సప్లైస్',         '🐾', '#fdf2e9', 'Retail & Fashion', 'products', 62),
  ('sports',       'Sports & Fitness', 'స్పోర్ట్స్ & ఫిట్‌నెస్', '🏏', '#e8f5e9', 'Retail & Fashion', 'products', 64),
  ('toys',         'Toys & Games',     'బొమ్మలు & గేమ్స్',      '🧸', '#fce4ec', 'Retail & Fashion', 'products', 66),
  ('home_kitchen', 'Home & Kitchen',   'హోమ్ & కిచెన్',        '🍳', '#fff8e1', 'Home & Hardware',  'products', 115)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- 21. PRIVATE SHOP KYC DETAILS
-- Anyone can list approved shops, but the owner's legal name, licence
-- numbers and KYC documents are visible only to that shop's owner and admin.
-- Apply AFTER the app version that reads shops with SHOP_PUBLIC_COLUMNS is live
-- (older app versions use select('*'), which these grants refuse).
-- ---------------------------------------------------------------------
revoke select on public.shops from anon, authenticated;
grant select (id, owner_id, name, category_id, address, icon, banner_url, lat, lng, phone, upi_id,
  is_open, closed_message, status, kyc_status, eta_minutes, min_order, delivery_radius_km,
  rating_avg, rating_count, prices_confirmed_at, is_sample, created_at, description, photo_url,
  phone_verified, notice) on public.shops to anon, authenticated;

create or replace function public.shop_private(shop_ids uuid[])
returns table (id uuid, owner_legal_name text, gst_number text, fssai_number text,
  drug_license_number text, trade_license_number text, kyc_doc_path text, kyc_note text,
  kyc_docs jsonb, admin_checklist jsonb)
language sql stable security definer set search_path = public as $$
  select s.id, s.owner_legal_name, s.gst_number, s.fssai_number, s.drug_license_number,
         s.trade_license_number, s.kyc_doc_path, s.kyc_note, s.kyc_docs, s.admin_checklist
  from public.shops s
  where s.id = any(shop_ids) and (s.owner_id = auth.uid() or public.is_admin())
$$;
revoke all on function public.shop_private(uuid[]) from public, anon;
grant execute on function public.shop_private(uuid[]) to authenticated;

-- ---------------------------------------------------------------------
-- 22. CRM (admin only): shop onboarding leads + notes / follow-ups
-- crm_leads  = shops we are talking to that are not on the app yet.
-- crm_notes  = call notes and follow-up reminders on a lead, shop or customer.
-- Only admins can see or change these.
-- ---------------------------------------------------------------------
create table if not exists public.crm_leads (
  id           uuid primary key default gen_random_uuid(),
  shop_name    text not null,
  owner_name   text,
  phone        text,
  area         text,
  category_id  text,
  stage        text not null default 'new'
               check (stage in ('new','contacted','interested','signed_up','lost')),
  follow_up_on date,
  shop_id      uuid references public.shops(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists crm_leads_stage_idx on public.crm_leads(stage);

create table if not exists public.crm_notes (
  id           uuid primary key default gen_random_uuid(),
  party_type   text not null check (party_type in ('lead','shop','customer')),
  party_id     uuid not null,
  body         text not null,
  follow_up_on date,
  done         boolean not null default false,
  created_at   timestamptz not null default now()
);
create index if not exists crm_notes_party_idx on public.crm_notes(party_type, party_id);

alter table public.crm_leads enable row level security;
alter table public.crm_notes enable row level security;
drop policy if exists crm_leads_admin on public.crm_leads;
create policy crm_leads_admin on public.crm_leads for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists crm_notes_admin on public.crm_notes;
create policy crm_notes_admin on public.crm_notes for all using (public.is_admin()) with check (public.is_admin());
revoke all on public.crm_leads, public.crm_notes from anon;
-- Logged-in users need table rights; the policies above still limit rows to admins.
grant select, insert, update, delete on public.crm_leads, public.crm_notes to authenticated;

-- ---------------------------------------------------------------------
-- 23. CASHFREE (second payment gateway, with Easy Split payouts)
-- ---------------------------------------------------------------------
-- Which gateway took the online payment. payment_method stays 'razorpay'
-- for every online order (it means "paid online").
alter table public.orders add column if not exists payment_gateway text not null default 'razorpay'
  check (payment_gateway in ('razorpay','cashfree'));
-- A shop / rider can have a Razorpay Route account, a Cashfree vendor id, or both.
alter table public.payout_accounts alter column account_id drop not null;
alter table public.payout_accounts add column if not exists cashfree_vendor_id text
  check (cashfree_vendor_id ~ '^[A-Za-z0-9_-]{3,50}$');

-- ---------------------------------------------------------------------
-- 24. DEMO SHOPS SWITCH: demo (is_sample) shops are hidden from customers
-- unless the admin turns them on in Admin -> Settings.
-- ---------------------------------------------------------------------
alter table public.settings add column if not exists show_demo_shops boolean not null default false;

-- ---------------------------------------------------------------------
-- 25. LIVE RIDER TRACKING, DELIVERY PIN, DELIVERY FEE TO MEE BAZAR
-- ---------------------------------------------------------------------
-- (a) The customer sees the rider live as soon as a rider takes the order
--     (rider riding to the shop too), not only after pickup.
drop policy if exists partners_read on public.delivery_partners;
create policy partners_read on public.delivery_partners for select using (
  id = auth.uid() or public.is_admin()
  or exists (select 1 from public.orders o where o.delivery_partner_id = delivery_partners.id
             and public.can_see_order(o) and o.status in ('accepted','packed','picked_up','out_for_delivery')));

-- (b) Delivery PIN: a 4-digit code only the customer (and admin) can read.
--     The rider must type it to finish the order, so nobody marks an order
--     "delivered" without handing it over. Kept in its own table because the
--     rider can read the whole orders row.
create table if not exists public.order_pins (
  order_id    uuid primary key references public.orders(id) on delete cascade,
  pin         text not null check (pin ~ '^[0-9]{4}$'),
  wrong_tries int not null default 0,
  created_at  timestamptz not null default now()
);
alter table public.order_pins enable row level security;
drop policy if exists order_pins_read on public.order_pins;
create policy order_pins_read on public.order_pins for select using (
  public.is_admin()
  or exists (select 1 from public.orders o where o.id = order_pins.order_id and o.customer_id = auth.uid()));
grant select on public.order_pins to authenticated;
grant select, insert, update, delete on public.order_pins to service_role;

create or replace function public.make_order_pin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.order_pins (order_id, pin)
  values (new.id, (1000 + floor(random() * 9000))::int::text)
  on conflict (order_id) do nothing;
  return new;
end $$;
drop trigger if exists make_order_pin on public.orders;
create trigger make_order_pin after insert on public.orders
  for each row execute function public.make_order_pin();

-- PINs for orders that are already on the way when this runs.
insert into public.order_pins (order_id, pin)
select id, (1000 + floor(random() * 9000))::int::text from public.orders
where status in ('placed','accepted','packed','picked_up','out_for_delivery')
on conflict (order_id) do nothing;

-- (c) Delivery fee goes to Mee Bazar, items money goes to the shop.
--     company_upi_id = Mee Bazar's own UPI ID (Admin -> Settings).
--     fee_status: none (free delivery) | online (Razorpay, already with Mee Bazar)
--       | upi_claimed (customer paid fee to Mee Bazar UPI — admin checks bank)
--       | due (COD, rider collects at the door) | cash_with_rider (rider took fee
--       in cash, must hand it to Mee Bazar) | to_shop (old flow: fee went to shop)
--       | received (admin confirmed the money reached Mee Bazar)
alter table public.settings add column if not exists company_upi_id text;
alter table public.orders add column if not exists fee_status text not null default 'none'
  check (fee_status in ('none','online','upi_claimed','due','cash_with_rider','to_shop','received'));
alter table public.orders add column if not exists fee_received_at timestamptz;
update public.orders set fee_status = case payment_method when 'razorpay' then 'online' when 'upi' then 'to_shop' else 'due' end
where fee_status = 'none' and delivery_fee > 0 and status in ('placed','accepted','packed','picked_up','out_for_delivery');

create or replace function public.new_order_defaults() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  upi text := (select company_upi_id from public.settings where id = 1);
begin
  if not public.is_trusted() then
    new.customer_id := auth.uid();
    new.status := 'placed';
    new.payment_status := 'pending';
    new.delivery_partner_id := null;
  end if;
  new.fee_status := case
    when coalesce(new.delivery_fee, 0) <= 0 then 'none'
    when new.payment_method = 'razorpay' then 'online'
    when new.payment_method = 'upi' then case when coalesce(trim(upi), '') <> '' then 'upi_claimed' else 'to_shop' end
    else 'due' end;
  new.fee_received_at := null;
  new.history := jsonb_build_array(jsonb_build_object('status', 'placed', 'at', now()));
  return new;
end $$;

create or replace function public.guard_order_update() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  is_owner boolean := exists (select 1 from public.shops s where s.id = old.shop_id and s.owner_id = auth.uid());
  pin_ok boolean := coalesce(current_setting('app.pin_ok', true), '') = old.id::text;
  needs_pin boolean := exists (select 1 from public.order_pins p where p.order_id = old.id);
  active_n int;
begin
  if public.is_trusted() then
    null; -- admin / server may change anything
  else
    -- money / item fields are frozen after placing the order
    new.items := old.items; new.item_total := old.item_total;
    new.delivery_fee := old.delivery_fee; new.discount := old.discount;
    new.total := old.total; new.customer_id := old.customer_id;
    new.shop_id := old.shop_id; new.promo_code := old.promo_code;
    new.fee_received_at := old.fee_received_at;
    -- the fee status only changes through deliver_with_pin (or admin)
    if not pin_ok then new.fee_status := old.fee_status; end if;
    if not is_owner then
      new.payment_status := old.payment_status;
      new.razorpay_payment_id := old.razorpay_payment_id;
    end if;

    if old.customer_id = auth.uid() and not is_owner then
      if new.status <> old.status and not (new.status = 'cancelled' and old.status = 'placed') then
        raise exception 'You can only cancel before the shop accepts the order';
      end if;
      new.delivery_partner_id := old.delivery_partner_id;
    elsif is_owner then
      if new.status not in ('placed','accepted','packed','rejected','cancelled','picked_up','out_for_delivery','delivered') then
        new.status := old.status;
      end if;
      -- once a Mee Bazar rider has the order, only the rider (with the PIN) finishes it
      if new.status = 'delivered' and old.status <> 'delivered' and old.delivery_partner_id is not null and needs_pin and not pin_ok then
        raise exception 'The rider finishes this order with the customer''s delivery PIN';
      end if;
    elsif public.my_role() = 'delivery' then
      if old.delivery_partner_id is null and new.delivery_partner_id = auth.uid()
         and old.status in ('accepted','packed') then
        -- Batching: a rider may carry up to 5 orders at once. Extra orders
        -- (when the rider already has one) must be from today (IST) so every
        -- pickup and delivery finishes the same day.
        select count(*) into active_n from public.orders o
         where o.delivery_partner_id = auth.uid() and o.id <> old.id
           and o.status in ('accepted','packed','picked_up','out_for_delivery');
        if active_n >= 5 then
          raise exception 'You already have 5 orders. Deliver them first.';
        end if;
        if active_n > 0 and (old.created_at at time zone 'Asia/Kolkata')::date
                            <> (now() at time zone 'Asia/Kolkata')::date then
          raise exception 'Only today''s orders can be added to your trip';
        end if;
      elsif old.delivery_partner_id = auth.uid() then
        new.delivery_partner_id := old.delivery_partner_id;
        if new.status not in ('picked_up','out_for_delivery','delivered') and new.status <> old.status then
          new.status := old.status;
        end if;
        if new.status = 'delivered' and old.status <> 'delivered' and needs_pin and not pin_ok then
          raise exception 'Ask the customer for the 4-digit delivery PIN';
        end if;
        if new.status = 'delivered' and old.payment_method = 'cod' then
          new.payment_status := 'paid';
        end if;
      else
        raise exception 'Not your order';
      end if;
    end if;
  end if;

  if new.status <> old.status then
    new.history := old.history || jsonb_build_array(jsonb_build_object('status', new.status, 'at', now(), 'by', auth.uid()));
    if new.status = 'delivered' then new.delivered_at := now(); end if;
  end if;
  return new;
end $$;

-- Rider finishes the order: checks the PIN (5 tries), records how the
-- delivery fee was paid for COD ('upi' = customer scanned Mee Bazar QR,
-- 'cash' = rider took it in cash). Returns 'ok', 'already', or 'wrong:<tries left>'.
create or replace function public.deliver_with_pin(p_order uuid, p_pin text, p_fee text default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  o public.orders;
  pr public.order_pins;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null then raise exception 'Order not found'; end if;
  if o.delivery_partner_id is distinct from auth.uid() and not public.is_admin() then raise exception 'Not your order'; end if;
  if o.status = 'delivered' then return 'already'; end if;
  if o.status not in ('picked_up','out_for_delivery') then raise exception 'Pick up the order from the shop first'; end if;
  select * into pr from public.order_pins where order_id = p_order for update;
  if pr.order_id is not null then
    if pr.wrong_tries >= 5 then raise exception 'Too many wrong PINs. Message Mee Bazar from this order to finish it.'; end if;
    if trim(coalesce(p_pin, '')) <> pr.pin then
      update public.order_pins set wrong_tries = wrong_tries + 1 where order_id = p_order;
      return 'wrong:' || (4 - pr.wrong_tries);
    end if;
  end if;
  perform set_config('app.pin_ok', p_order::text, true);
  update public.orders set status = 'delivered',
    fee_status = case when o.fee_status = 'due' and p_fee = 'upi' then 'upi_claimed'
                      when o.fee_status = 'due' and p_fee = 'cash' then 'cash_with_rider'
                      else o.fee_status end
  where id = p_order;
  perform set_config('app.pin_ok', '', true);
  return 'ok';
end $$;
revoke execute on function public.deliver_with_pin(uuid, text, text) from public, anon;
grant execute on function public.deliver_with_pin(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- 26. AREA PARTNERS (partner admin for a district / area)
-- An Area Partner is someone Mee Bazar hires or franchises an area to.
-- The main admin marks their area(s) on the map (a district/city found by
-- search, a drawn shape, or a circle) and gives a shop target. The partner
-- logs in at /area and sees ONLY their area: shops, onboarding leads,
-- orders, problems, riders. They cannot touch settings, money, payouts,
-- other areas, admins or passwords. Shop approval stays with the admin
-- unless the admin turns it on for that partner. Every partner action is
-- written to partner_activity for the admin to see.
-- A partner account = a normal customer account (same mobile + password)
-- that the admin turns into an Area Partner.
-- ---------------------------------------------------------------------
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('customer','owner','delivery','admin','area_partner'));

create table if not exists public.area_partners (
  id                uuid primary key references public.profiles(id) on delete cascade,
  target_shops      int not null default 0 check (target_shops >= 0),
  can_approve_shops boolean not null default false,
  active            boolean not null default true,
  note              text,
  created_at        timestamptz not null default now()
);

-- kind 'circle': center + radius_km. kind 'shape': rings = [[[lat,lng],...], ...]
-- (a district from the map search can be several pieces). The box
-- (min/max lat/lng) is filled in automatically and makes checks fast.
create table if not exists public.partner_areas (
  id          uuid primary key default gen_random_uuid(),
  partner_id  uuid not null references public.area_partners(id) on delete cascade,
  name        text not null,
  kind        text not null check (kind in ('circle','shape')),
  center_lat  double precision,
  center_lng  double precision,
  radius_km   double precision check (radius_km is null or (radius_km > 0 and radius_km <= 300)),
  rings       jsonb,
  min_lat     double precision,
  max_lat     double precision,
  min_lng     double precision,
  max_lng     double precision,
  created_at  timestamptz not null default now()
);
create index if not exists partner_areas_partner_idx on public.partner_areas(partner_id);

create or replace function public.partner_area_box() returns trigger
language plpgsql set search_path = public as $$
declare
  ring jsonb; pt jsonb; n int := 0;
begin
  if new.kind = 'circle' then
    if new.center_lat is null or new.center_lng is null or new.radius_km is null then
      raise exception 'A circle needs a center and a radius';
    end if;
    new.rings := null;
    new.min_lat := new.center_lat - new.radius_km / 111.0;
    new.max_lat := new.center_lat + new.radius_km / 111.0;
    new.min_lng := new.center_lng - new.radius_km / (111.0 * greatest(cos(radians(new.center_lat)), 0.01));
    new.max_lng := new.center_lng + new.radius_km / (111.0 * greatest(cos(radians(new.center_lat)), 0.01));
  else
    if jsonb_typeof(new.rings) <> 'array' then raise exception 'A shape needs its points'; end if;
    new.center_lat := null; new.center_lng := null; new.radius_km := null;
    new.min_lat := null; new.max_lat := null; new.min_lng := null; new.max_lng := null;
    for ring in select * from jsonb_array_elements(new.rings) loop
      if jsonb_array_length(ring) < 3 then raise exception 'Each shape needs at least 3 points'; end if;
      for pt in select * from jsonb_array_elements(ring) loop
        n := n + 1;
        new.min_lat := least(coalesce(new.min_lat, 90), (pt->>0)::float8);
        new.max_lat := greatest(coalesce(new.max_lat, -90), (pt->>0)::float8);
        new.min_lng := least(coalesce(new.min_lng, 180), (pt->>1)::float8);
        new.max_lng := greatest(coalesce(new.max_lng, -180), (pt->>1)::float8);
      end loop;
    end loop;
    if n < 3 then raise exception 'A shape needs at least 3 points'; end if;
    if n > 5000 then raise exception 'Shape is too detailed (max 5000 points)'; end if;
  end if;
  return new;
end $$;
drop trigger if exists partner_area_box on public.partner_areas;
create trigger partner_area_box before insert or update on public.partner_areas
  for each row execute function public.partner_area_box();

-- Is a point inside one area? (circle distance, or ray casting for shapes)
create or replace function public.point_in_area(a public.partner_areas, p_lat double precision, p_lng double precision)
returns boolean language plpgsql immutable set search_path = public as $$
declare
  ring jsonb; n int; i int; j int; inside boolean;
  yi float8; xi float8; yj float8; xj float8;
begin
  if p_lat is null or p_lng is null then return false; end if;
  if p_lat < a.min_lat or p_lat > a.max_lat or p_lng < a.min_lng or p_lng > a.max_lng then return false; end if;
  if a.kind = 'circle' then
    return 6371 * 2 * asin(sqrt(power(sin(radians(p_lat - a.center_lat) / 2), 2)
      + cos(radians(a.center_lat)) * cos(radians(p_lat)) * power(sin(radians(p_lng - a.center_lng) / 2), 2))) <= a.radius_km;
  end if;
  for ring in select * from jsonb_array_elements(coalesce(a.rings, '[]'::jsonb)) loop
    n := jsonb_array_length(ring); inside := false; j := n - 1;
    for i in 0 .. n - 1 loop
      yi := (ring->i->>0)::float8; xi := (ring->i->>1)::float8;
      yj := (ring->j->>0)::float8; xj := (ring->j->>1)::float8;
      if ((yi > p_lat) <> (yj > p_lat)) and (p_lng < (xj - xi) * (p_lat - yi) / (yj - yi) + xi) then
        inside := not inside;
      end if;
      j := i;
    end loop;
    if inside then return true; end if;
  end loop;
  return false;
end $$;

-- The logged-in user is an active Area Partner.
create or replace function public.is_area_partner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p join public.area_partners ap on ap.id = p.id
                 where p.id = auth.uid() and p.active and p.role = 'area_partner' and ap.active)
$$;
-- A point is inside the logged-in partner's area(s).
create or replace function public.partner_covers(p_lat double precision, p_lng double precision) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if p_lat is null or p_lng is null or not public.is_area_partner() then return false; end if;
  return exists (select 1 from public.partner_areas a where a.partner_id = auth.uid()
                 and p_lat between a.min_lat and a.max_lat and p_lng between a.min_lng and a.max_lng
                 and public.point_in_area(a, p_lat, p_lng));
end $$;
create or replace function public.partner_covers_shop(sid uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_area_partner() then return false; end if;
  return exists (select 1 from public.shops s where s.id = sid and public.partner_covers(s.lat, s.lng));
end $$;
-- Shop owners of area shops, and customers / riders of area orders.
create or replace function public.partner_sees_profile(pid uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_area_partner() then return false; end if;
  return exists (select 1 from public.shops s where s.owner_id = pid and public.partner_covers(s.lat, s.lng))
      or exists (select 1 from public.orders o join public.shops s on s.id = o.shop_id
                 where pid in (o.customer_id, o.delivery_partner_id) and public.partner_covers(s.lat, s.lng));
end $$;
create or replace function public.partner_sees_rider(rid uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_area_partner() then return false; end if;
  return exists (select 1 from public.orders o join public.shops s on s.id = o.shop_id
                 where o.delivery_partner_id = rid and public.partner_covers(s.lat, s.lng));
end $$;
-- Partner may look at KYC documents / approve only with the admin's switch on.
create or replace function public.partner_can_approve(sid uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return public.partner_covers_shop(sid)
     and exists (select 1 from public.area_partners where id = auth.uid() and can_approve_shops);
end $$;

-- What the partner did, for the admin.
create table if not exists public.partner_activity (
  id          uuid primary key default gen_random_uuid(),
  partner_id  uuid not null references public.area_partners(id) on delete cascade,
  action      text not null,
  shop_id     uuid references public.shops(id) on delete set null,
  lead_id     uuid,
  detail      text,
  created_at  timestamptz not null default now()
);
create index if not exists partner_activity_partner_idx on public.partner_activity(partner_id, created_at desc);

-- Leads and notes remember who added them; a partner's leads are theirs.
alter table public.crm_leads add column if not exists partner_id uuid references public.area_partners(id) on delete set null;
alter table public.crm_leads add column if not exists created_by uuid default auth.uid();
alter table public.crm_notes add column if not exists created_by uuid default auth.uid();
create index if not exists crm_leads_partner_idx on public.crm_leads(partner_id);

create or replace function public.partner_lead_defaults() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.is_area_partner() then
    if tg_op = 'INSERT' then new.partner_id := auth.uid(); new.created_by := auth.uid();
    else new.partner_id := old.partner_id; new.created_by := old.created_by; end if;
    insert into public.partner_activity (partner_id, action, lead_id, detail)
    values (auth.uid(), case when tg_op = 'INSERT' then 'lead_added' else 'lead_updated' end, new.id,
            new.shop_name || case when tg_op = 'UPDATE' and new.stage is distinct from old.stage then ' → ' || new.stage else '' end);
  end if;
  return new;
end $$;
drop trigger if exists partner_lead_defaults on public.crm_leads;
create trigger partner_lead_defaults before insert or update on public.crm_leads
  for each row execute function public.partner_lead_defaults();

create or replace function public.partner_note_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.is_area_partner() then
    new.created_by := auth.uid();
    insert into public.partner_activity (partner_id, action, shop_id, lead_id, detail)
    values (auth.uid(), 'note', case when new.party_type = 'shop' then new.party_id end,
            case when new.party_type = 'lead' then new.party_id end, left(new.body, 200));
  end if;
  return new;
end $$;
drop trigger if exists partner_note_log on public.crm_notes;
create trigger partner_note_log before insert on public.crm_notes
  for each row execute function public.partner_note_log();

-- Partner reviews a shop in their area: 'recommend' (admin approves),
-- or 'approve' / 'reject' when the admin allowed it.
create or replace function public.partner_review_shop(p_shop uuid, p_action text, p_note text default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  s public.shops;
begin
  if not public.partner_covers_shop(p_shop) then raise exception 'This shop is not in your area'; end if;
  select * into s from public.shops where id = p_shop;
  if p_action = 'recommend' then
    null;
  elsif p_action in ('approve','reject') then
    if not public.partner_can_approve(p_shop) then raise exception 'Only Mee Bazar admin can approve shops in your area'; end if;
    perform set_config('mana.internal', 'on', true);
    update public.shops set
      status = case when p_action = 'approve' then 'approved' else 'rejected' end,
      kyc_status = case when p_action = 'approve' then 'verified' else 'rejected' end,
      kyc_note = coalesce(nullif(trim(p_note), ''), kyc_note)
    where id = p_shop;
    perform set_config('mana.internal', 'off', true);
  else
    raise exception 'Unknown action';
  end if;
  insert into public.partner_activity (partner_id, action, shop_id, detail)
  values (auth.uid(), 'shop_' || p_action, p_shop, s.name || coalesce(' — ' || nullif(trim(p_note), ''), ''));
  return 'ok';
end $$;

-- Admin turns a customer account into an Area Partner (or back).
create or replace function public.admin_set_area_partner(p_user uuid, p_on boolean, p_target int default 0)
returns void language plpgsql security definer set search_path = public as $$
declare
  r text := (select role from public.profiles where id = p_user);
begin
  if not public.is_admin() then raise exception 'Only admin can do this'; end if;
  if r is null then raise exception 'User not found'; end if;
  if p_on then
    if r not in ('customer','area_partner') then
      raise exception 'Only a customer account can become an Area Partner (this one is %)', r;
    end if;
    update public.profiles set role = 'area_partner' where id = p_user;
    insert into public.area_partners (id, target_shops) values (p_user, greatest(coalesce(p_target, 0), 0))
    on conflict (id) do update set active = true, target_shops = greatest(coalesce(p_target, area_partners.target_shops), 0);
  else
    if r <> 'area_partner' then return; end if;
    update public.area_partners set active = false where id = p_user;
    update public.profiles set role = 'customer' where id = p_user;
  end if;
end $$;

-- Access rules ---------------------------------------------------------
alter table public.area_partners    enable row level security;
alter table public.partner_areas    enable row level security;
alter table public.partner_activity enable row level security;

drop policy if exists area_partners_read on public.area_partners;
create policy area_partners_read on public.area_partners for select using (id = auth.uid() or public.is_admin());
drop policy if exists area_partners_admin on public.area_partners;
create policy area_partners_admin on public.area_partners for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists partner_areas_read on public.partner_areas;
create policy partner_areas_read on public.partner_areas for select using (partner_id = auth.uid() or public.is_admin());
drop policy if exists partner_areas_admin on public.partner_areas;
create policy partner_areas_admin on public.partner_areas for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists partner_activity_read on public.partner_activity;
create policy partner_activity_read on public.partner_activity for select using (partner_id = auth.uid() or public.is_admin());

revoke all on public.area_partners, public.partner_areas, public.partner_activity from anon;
grant select on public.area_partners, public.partner_areas, public.partner_activity to authenticated;
grant insert, update, delete on public.area_partners, public.partner_areas to authenticated; -- admin only, by the policies

-- Partner sees (read only) what is in their area.
drop policy if exists shops_partner_read on public.shops;
create policy shops_partner_read on public.shops for select using (public.partner_covers(lat, lng));
drop policy if exists orders_partner_read on public.orders;
create policy orders_partner_read on public.orders for select using (public.partner_covers_shop(shop_id));
drop policy if exists profiles_partner_read on public.profiles;
create policy profiles_partner_read on public.profiles for select using (public.partner_sees_profile(id));
drop policy if exists riders_partner_read on public.delivery_partners;
create policy riders_partner_read on public.delivery_partners for select using (public.partner_sees_rider(id));
drop policy if exists tickets_partner_read on public.support_tickets;
create policy tickets_partner_read on public.support_tickets for select using (
  order_id is not null and public.is_area_partner()
  and exists (select 1 from public.orders o where o.id = support_tickets.order_id and public.partner_covers_shop(o.shop_id)));

-- Partner's own leads, and notes on their leads / area shops.
drop policy if exists crm_leads_partner on public.crm_leads;
create policy crm_leads_partner on public.crm_leads for all
  using (public.is_area_partner() and partner_id = auth.uid())
  with check (public.is_area_partner() and partner_id = auth.uid());
drop policy if exists crm_notes_partner on public.crm_notes;
create policy crm_notes_partner on public.crm_notes for all
  using (public.is_area_partner() and (
    (party_type = 'lead' and exists (select 1 from public.crm_leads l where l.id = crm_notes.party_id and l.partner_id = auth.uid()))
    or (party_type = 'shop' and public.partner_covers_shop(party_id))))
  with check (public.is_area_partner() and (
    (party_type = 'lead' and exists (select 1 from public.crm_leads l where l.id = crm_notes.party_id and l.partner_id = auth.uid()))
    or (party_type = 'shop' and public.partner_covers_shop(party_id))));

-- KYC details / documents: partner only with the approve switch on.
create or replace function public.shop_private(shop_ids uuid[])
returns table (id uuid, owner_legal_name text, gst_number text, fssai_number text,
  drug_license_number text, trade_license_number text, kyc_doc_path text, kyc_note text,
  kyc_docs jsonb, admin_checklist jsonb)
language sql stable security definer set search_path = public as $$
  select s.id, s.owner_legal_name, s.gst_number, s.fssai_number, s.drug_license_number,
         s.trade_license_number, s.kyc_doc_path, s.kyc_note, s.kyc_docs, s.admin_checklist
  from public.shops s
  where s.id = any(shop_ids) and (s.owner_id = auth.uid() or public.is_admin() or public.partner_can_approve(s.id))
$$;
drop policy if exists kyc_partner_read on storage.objects;
create policy kyc_partner_read on storage.objects for select
  using (bucket_id = 'kyc-docs' and public.is_area_partner() and exists (
    select 1 from public.shops s where s.owner_id::text = (storage.foldername(name))[1] and public.partner_can_approve(s.id)));

revoke execute on function public.partner_area_box(), public.partner_lead_defaults(), public.partner_note_log()
  from public, anon, authenticated;
revoke execute on function public.partner_review_shop(uuid, text, text), public.admin_set_area_partner(uuid, boolean, int)
  from public, anon;
grant execute on function public.partner_review_shop(uuid, text, text), public.admin_set_area_partner(uuid, boolean, int)
  to authenticated;

-- ---------------------------------------------------------------------
-- RIDER PUSH NOTIFICATIONS (new order alerts while the app is minimized)
-- Server-only tables: row security on, no policies (Vercel service role only).
-- ---------------------------------------------------------------------
create table if not exists public.push_subscriptions (
  endpoint   text primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;

create table if not exists public.push_config (
  id          int primary key default 1 check (id = 1),
  public_key  text not null,
  private_key text not null,
  created_at  timestamptz not null default now()
);
alter table public.push_config enable row level security;

-- When riders were last alerted about this order (so it is sent only once).
alter table public.orders add column if not exists rider_push_at timestamptz;
-- New Supabase projects don't expose new tables to API roles automatically: server only.
grant select, insert, update, delete on public.push_subscriptions to service_role;
grant select, insert, update, delete on public.push_config to service_role;

-- When the shop owner was alerted about this new order (sent only once).
alter table public.orders add column if not exists shop_push_at timestamptz;
