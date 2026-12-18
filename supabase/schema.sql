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
-- Last order step pushed to the customer's / shop's / rider's phone (e.g. 'accepted',
-- 'packed:r' = rider assigned), so each step is alerted only once.
alter table public.orders add column if not exists status_push_key text;

-- ---------------------------------------------------------------------
-- 27. MASTER CATALOG (Mee Bazar's own list of common items per category)
-- ---------------------------------------------------------------------
-- A new shop owner opens Products → picks items from the list for their
-- shop category (milk, groceries, footwear, bakery…), types prices and saves
-- them all at once — names, sizes, types and photos come from here.
-- Admin edits the list and uploads photos. If an item has no photo yet, the
-- first shop owner who adds one gives it to the master list (admin can change it).
create table if not exists public.master_products (
  id          uuid primary key default gen_random_uuid(),
  category_id text not null references public.categories(id) on delete cascade,
  type        text not null default '',          -- e.g. 'Rice & Atta'
  name        text not null,
  unit        text not null default '1 pc',
  mrp         numeric(10,2),                     -- suggested price (owner can change)
  emoji       text not null default '📦',
  image_url   text,
  barcode     text,
  sort        int  not null default 100,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create unique index if not exists master_products_uniq on public.master_products (category_id, lower(name), unit);
create index if not exists master_products_cat_idx on public.master_products (category_id, type);
alter table public.master_products enable row level security;

drop policy if exists master_read on public.master_products;
create policy master_read on public.master_products for select to authenticated
  using (active or public.is_admin());
drop policy if exists master_admin on public.master_products;
create policy master_admin on public.master_products for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.master_products to authenticated;
grant select, insert, update, delete on public.master_products to service_role;

-- Shop owner gives their product photo to a master item that has none yet.
create or replace function public.master_offer_photo(p_master uuid, p_url text)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if public.my_role() not in ('owner','admin') then return false; end if;
  if p_url is null or p_url !~ '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/product-images/' then return false; end if;
  update public.master_products set image_url = p_url where id = p_master and image_url is null;
  get diagnostics n = row_count;
  return n > 0;
end $$;
revoke execute on function public.master_offer_photo(uuid, text) from public, anon;
grant execute on function public.master_offer_photo(uuid, text) to authenticated;

-- Starting list: the common items of every category (safe to re-run).
insert into public.master_products (category_id, type, name, unit, mrp, emoji)
select v.c, v.t, v.n, v.u, v.p, v.e from (values
  ('grocery','Rice & Atta','Sona Masoori Rice','25 kg',1450,'🍚'),
  ('grocery','Rice & Atta','Sona Masoori Rice','10 kg',620,'🍚'),
  ('grocery','Rice & Atta','Basmati Rice','1 kg',145,'🍚'),
  ('grocery','Rice & Atta','Idli Rice','5 kg',290,'🍚'),
  ('grocery','Rice & Atta','Whole Wheat Atta','5 kg',265,'🌾'),
  ('grocery','Rice & Atta','Maida','1 kg',52,'🌾'),
  ('grocery','Rice & Atta','Bombay Rava','1 kg',58,'🌾'),
  ('grocery','Rice & Atta','Ragi Flour','1 kg',72,'🌾'),
  ('grocery','Rice & Atta','Besan (Gram Flour)','500 g',62,'🌾'),
  ('grocery','Rice & Atta','Poha (Atukulu)','500 g',42,'🍚'),
  ('grocery','Dals & Pulses','Toor Dal','1 kg',165,'🫘'),
  ('grocery','Dals & Pulses','Moong Dal','1 kg',138,'🫘'),
  ('grocery','Dals & Pulses','Urad Dal','1 kg',150,'🫘'),
  ('grocery','Dals & Pulses','Chana Dal','1 kg',98,'🫘'),
  ('grocery','Dals & Pulses','Masoor Dal','1 kg',112,'🫘'),
  ('grocery','Dals & Pulses','Kabuli Chana','1 kg',140,'🫘'),
  ('grocery','Dals & Pulses','Rajma','500 g',95,'🫘'),
  ('grocery','Dals & Pulses','Groundnuts','1 kg',155,'🥜'),
  ('grocery','Oils & Ghee','Sunflower Oil','1 L',145,'🛢️'),
  ('grocery','Oils & Ghee','Sunflower Oil','5 L',695,'🛢️'),
  ('grocery','Oils & Ghee','Groundnut Oil','1 L',190,'🛢️'),
  ('grocery','Oils & Ghee','Rice Bran Oil','1 L',135,'🛢️'),
  ('grocery','Oils & Ghee','Sesame Oil','500 ml',160,'🛢️'),
  ('grocery','Oils & Ghee','Cow Ghee','500 ml',340,'🧈'),
  ('grocery','Masalas & Spices','Red Chilli Powder','200 g',68,'🌶️'),
  ('grocery','Masalas & Spices','Turmeric Powder','200 g',48,'🟡'),
  ('grocery','Masalas & Spices','Coriander Powder','200 g',42,'🌿'),
  ('grocery','Masalas & Spices','Garam Masala','100 g',72,'🧂'),
  ('grocery','Masalas & Spices','Chicken Masala','100 g',65,'🧂'),
  ('grocery','Masalas & Spices','Mustard Seeds','100 g',22,'⚫'),
  ('grocery','Masalas & Spices','Cumin (Jeera)','100 g',58,'🌿'),
  ('grocery','Masalas & Spices','Tamarind','500 g',95,'🟤'),
  ('grocery','Sugar, Salt & Jaggery','Sugar','1 kg',48,'🧂'),
  ('grocery','Sugar, Salt & Jaggery','Iodised Salt','1 kg',28,'🧂'),
  ('grocery','Sugar, Salt & Jaggery','Jaggery (Bellam)','1 kg',75,'🟫'),
  ('grocery','Dry Fruits','Cashews','250 g',260,'🥜'),
  ('grocery','Dry Fruits','Almonds','250 g',245,'🥜'),
  ('grocery','Dry Fruits','Raisins','250 g',110,'🍇'),
  ('grocery','Snacks & Biscuits','Glucose Biscuits','800 g',90,'🍪'),
  ('grocery','Snacks & Biscuits','Cream Biscuits','300 g',60,'🍪'),
  ('grocery','Snacks & Biscuits','Potato Chips','90 g',30,'🥔'),
  ('grocery','Snacks & Biscuits','Mixture Namkeen','400 g',95,'🥨'),
  ('grocery','Tea & Coffee','Tea Powder','500 g',280,'🍵'),
  ('grocery','Tea & Coffee','Filter Coffee Powder','500 g',310,'☕'),
  ('grocery','Tea & Coffee','Instant Coffee','100 g',210,'☕'),
  ('grocery','Instant Food','Instant Noodles','4 pack',60,'🍜'),
  ('grocery','Instant Food','Vermicelli (Semiya)','900 g',85,'🍜'),
  ('grocery','Instant Food','Tomato Ketchup','1 kg',135,'🍅'),
  ('grocery','Instant Food','Mango Pickle','500 g',160,'🥭'),
  ('grocery','Cleaning','Detergent Powder','1 kg',120,'🧺'),
  ('grocery','Cleaning','Dishwash Bar','3 x 200 g',55,'🧼'),
  ('grocery','Cleaning','Floor Cleaner','1 L',185,'🧴'),
  ('grocery','Cleaning','Toilet Cleaner','500 ml',95,'🧴'),
  ('grocery','Personal Care','Bath Soap','4 x 100 g',160,'🧼'),
  ('grocery','Personal Care','Shampoo','340 ml',290,'🧴'),
  ('grocery','Personal Care','Toothpaste','150 g',105,'🪥'),
  ('grocery','Personal Care','Coconut Hair Oil','300 ml',150,'🥥'),
  ('grocery','Baby Care','Baby Diapers (M)','20 pcs',399,'👶'),
  ('supermarket','Staples','Sona Masoori Rice','10 kg',640,'🍚'),
  ('supermarket','Staples','Whole Wheat Atta','10 kg',510,'🌾'),
  ('supermarket','Staples','Toor Dal','1 kg',170,'🫘'),
  ('supermarket','Staples','Sugar','5 kg',235,'🧂'),
  ('supermarket','Staples','Sunflower Oil','1 L',149,'🛢️'),
  ('supermarket','Snacks','Potato Chips Party Pack','200 g',85,'🥔'),
  ('supermarket','Snacks','Chocolate Cookies','250 g',95,'🍪'),
  ('supermarket','Snacks','Roasted Peanuts','200 g',70,'🥜'),
  ('supermarket','Snacks','Popcorn (Microwave)','3 pack',120,'🍿'),
  ('supermarket','Snacks','Dark Chocolate Bar','100 g',140,'🍫'),
  ('supermarket','Beverages','Cola Soft Drink','2 L',95,'🥤'),
  ('supermarket','Beverages','Mango Drink','1.2 L',75,'🥭'),
  ('supermarket','Beverages','Mixed Fruit Juice','1 L',120,'🧃'),
  ('supermarket','Beverages','Packaged Water','1 L',20,'💧'),
  ('supermarket','Beverages','Energy Drink','250 ml',125,'⚡'),
  ('supermarket','Beverages','Green Tea Bags','25 bags',155,'🍵'),
  ('supermarket','Dairy','Toned Milk','1 L',60,'🥛'),
  ('supermarket','Dairy','Curd','1 kg',90,'🥣'),
  ('supermarket','Dairy','Paneer','200 g',95,'🧀'),
  ('supermarket','Dairy','Cheese Slices','10 slices',150,'🧀'),
  ('supermarket','Dairy','Butter','100 g',58,'🧈'),
  ('supermarket','Frozen','Frozen Green Peas','500 g',110,'🟢'),
  ('supermarket','Frozen','French Fries','420 g',135,'🍟'),
  ('supermarket','Frozen','Vanilla Ice Cream','700 ml',210,'🍨'),
  ('supermarket','Frozen','Veg Nuggets','400 g',190,'🍗'),
  ('supermarket','Home Care','Liquid Detergent','1 L',225,'🧺'),
  ('supermarket','Home Care','Dishwash Liquid','750 ml',160,'🧴'),
  ('supermarket','Home Care','Garbage Bags','30 pcs',99,'🗑️'),
  ('supermarket','Home Care','Mosquito Repellent Refill','45 ml',85,'🦟'),
  ('supermarket','Home Care','Room Freshener','240 ml',210,'🌸'),
  ('supermarket','Personal Care','Face Wash','100 ml',175,'🧴'),
  ('supermarket','Personal Care','Body Lotion','400 ml',360,'🧴'),
  ('supermarket','Personal Care','Hand Wash Refill','750 ml',125,'🧼'),
  ('supermarket','Personal Care','Sanitary Pads','15 pcs',199,'🌸'),
  ('supermarket','Personal Care','Shaving Foam','200 g',195,'🪒'),
  ('supermarket','Kitchen','Aluminium Foil','9 m',99,'🧻'),
  ('supermarket','Kitchen','Kitchen Towel','2 rolls',120,'🧻'),
  ('supermarket','Kitchen','Cling Wrap','30 m',140,'🧻'),
  ('fruits','Fruits','Banana (Robusta)','1 dozen',60,'🍌'),
  ('fruits','Fruits','Apple (Shimla)','1 kg',180,'🍎'),
  ('fruits','Fruits','Mango (Banganapalli)','1 kg',120,'🥭'),
  ('fruits','Fruits','Papaya','1 pc (~1 kg)',50,'🍈'),
  ('fruits','Fruits','Pomegranate','1 kg',190,'🍎'),
  ('fruits','Fruits','Orange','1 kg',110,'🍊'),
  ('fruits','Fruits','Grapes (Green)','500 g',70,'🍇'),
  ('fruits','Fruits','Watermelon','1 pc (~3 kg)',90,'🍉'),
  ('fruits','Vegetables','Tomato','1 kg',30,'🍅'),
  ('fruits','Vegetables','Onion','1 kg',40,'🧅'),
  ('fruits','Vegetables','Potato','1 kg',35,'🥔'),
  ('fruits','Vegetables','Brinjal','500 g',25,'🍆'),
  ('fruits','Vegetables','Lady''s Finger (Bendakaya)','500 g',30,'🥒'),
  ('fruits','Vegetables','Green Chilli','250 g',20,'🌶️'),
  ('fruits','Vegetables','Carrot','500 g',35,'🥕'),
  ('fruits','Vegetables','Cabbage','1 pc',30,'🥬'),
  ('fruits','Vegetables','Cauliflower','1 pc',40,'🥦'),
  ('fruits','Vegetables','Bottle Gourd (Sorakaya)','1 pc',30,'🥒'),
  ('fruits','Vegetables','Drumstick','250 g',30,'🥢'),
  ('fruits','Leafy Greens','Spinach (Palakura)','1 bunch',15,'🥬'),
  ('fruits','Leafy Greens','Gongura','1 bunch',15,'🌿'),
  ('fruits','Leafy Greens','Coriander Leaves','1 bunch',10,'🌿'),
  ('fruits','Leafy Greens','Curry Leaves','1 bunch',10,'🌿'),
  ('fruits','Leafy Greens','Mint Leaves','1 bunch',10,'🌿'),
  ('fruits','Exotic','Broccoli','500 g',90,'🥦'),
  ('fruits','Exotic','Avocado','1 pc',120,'🥑'),
  ('fruits','Herbs','Ginger','250 g',35,'🫚'),
  ('fruits','Herbs','Garlic','250 g',60,'🧄'),
  ('fruits','Herbs','Lemon','6 pcs',30,'🍋'),
  ('dairy','Milk','Full Cream Milk','500 ml',34,'🥛'),
  ('dairy','Milk','Toned Milk','500 ml',29,'🥛'),
  ('dairy','Milk','Buffalo Milk','1 L',80,'🥛'),
  ('dairy','Milk','A2 Cow Milk','1 L',90,'🥛'),
  ('dairy','Milk','Flavoured Milk','200 ml',30,'🥛'),
  ('dairy','Curd & Buttermilk','Curd','500 g',45,'🥣'),
  ('dairy','Curd & Buttermilk','Thick Curd Cup','400 g',50,'🥣'),
  ('dairy','Curd & Buttermilk','Buttermilk (Majjiga)','500 ml',20,'🥛'),
  ('dairy','Curd & Buttermilk','Lassi','200 ml',25,'🥛'),
  ('dairy','Paneer & Cheese','Fresh Paneer','200 g',95,'🧀'),
  ('dairy','Paneer & Cheese','Cheese Cubes','200 g',130,'🧀'),
  ('dairy','Paneer & Cheese','Mozzarella','200 g',155,'🧀'),
  ('dairy','Butter & Ghee','Salted Butter','100 g',58,'🧈'),
  ('dairy','Butter & Ghee','Cow Ghee','1 L',650,'🧈'),
  ('dairy','Butter & Ghee','Buffalo Ghee','500 ml',330,'🧈'),
  ('dairy','Butter & Ghee','Fresh Cream','200 ml',70,'🥛'),
  ('dairy','Eggs','Farm Eggs','6 pcs',42,'🥚'),
  ('dairy','Eggs','Farm Eggs','30 pcs',195,'🥚'),
  ('dairy','Eggs','Country Eggs (Natu Kodi)','6 pcs',78,'🥚'),
  ('bakery','Cakes','Black Forest Cake','500 g',450,'🎂'),
  ('bakery','Cakes','Butterscotch Cake','500 g',420,'🎂'),
  ('bakery','Cakes','Chocolate Truffle Cake','500 g',520,'🎂'),
  ('bakery','Cakes','Pineapple Cake','500 g',400,'🎂'),
  ('bakery','Cakes','Red Velvet Cake','500 g',560,'🎂'),
  ('bakery','Cakes','Plum Cake','400 g',220,'🍰'),
  ('bakery','Breads','Milk Bread','400 g',45,'🍞'),
  ('bakery','Breads','Brown Bread','400 g',55,'🍞'),
  ('bakery','Breads','Pav Buns','6 pcs',40,'🍞'),
  ('bakery','Breads','Burger Buns','4 pcs',45,'🍔'),
  ('bakery','Puffs & Snacks','Veg Puff','1 pc',25,'🥐'),
  ('bakery','Puffs & Snacks','Egg Puff','1 pc',30,'🥐'),
  ('bakery','Puffs & Snacks','Chicken Puff','1 pc',40,'🥐'),
  ('bakery','Puffs & Snacks','Samosa','2 pcs',30,'🥟'),
  ('bakery','Puffs & Snacks','Veg Sandwich','1 pc',60,'🥪'),
  ('bakery','Cookies','Osmania Biscuits','250 g',90,'🍪'),
  ('bakery','Cookies','Butter Cookies','250 g',110,'🍪'),
  ('bakery','Cookies','Fruit Biscuits (Karachi style)','200 g',150,'🍪'),
  ('bakery','Cookies','Rusk','300 g',70,'🍞'),
  ('bakery','Pastries','Chocolate Pastry','1 pc',60,'🍰'),
  ('bakery','Pastries','Pineapple Pastry','1 pc',50,'🍰'),
  ('bakery','Pastries','Cup Cake','1 pc',35,'🧁'),
  ('bakery','Pastries','Donut','1 pc',60,'🍩'),
  ('sweets','Sweets','Kaju Katli','250 g',300,'🍬'),
  ('sweets','Sweets','Motichoor Laddu','500 g',240,'🟠'),
  ('sweets','Sweets','Besan Laddu','500 g',220,'🟡'),
  ('sweets','Sweets','Mysore Pak','250 g',160,'🟨'),
  ('sweets','Sweets','Gulab Jamun','1 kg tin',260,'🟤'),
  ('sweets','Sweets','Jalebi','250 g',90,'🥨'),
  ('sweets','Sweets','Pootharekulu','10 pcs',250,'📜'),
  ('sweets','Sweets','Kova Kajjikayalu','250 g',180,'🥟'),
  ('sweets','Sweets','Ariselu','250 g',150,'🟤'),
  ('sweets','Bengali Sweets','Rasgulla','1 kg tin',240,'⚪'),
  ('sweets','Bengali Sweets','Rasmalai','4 pcs',160,'🍮'),
  ('sweets','Bengali Sweets','Kalakand','250 g',170,'⬜'),
  ('sweets','Dry Sweets','Soan Papdi','500 g',150,'🟨'),
  ('sweets','Dry Sweets','Dry Fruit Laddu','250 g',320,'🟤'),
  ('sweets','Dry Sweets','Chikki (Peanut)','200 g',60,'🥜'),
  ('sweets','Namkeen','Kara Boondi','250 g',70,'🟠'),
  ('sweets','Namkeen','Murukulu','250 g',80,'🌀'),
  ('sweets','Namkeen','Chegodilu','250 g',80,'⭕'),
  ('sweets','Namkeen','Chekkalu (Rice Crackers)','250 g',85,'🟡'),
  ('sweets','Namkeen','Mixture','250 g',75,'🥨'),
  ('restaurant','Biryani','Chicken Dum Biryani','1 plate',240,'🍗'),
  ('restaurant','Biryani','Mutton Biryani','1 plate',340,'🍖'),
  ('restaurant','Biryani','Veg Biryani','1 plate',180,'🍛'),
  ('restaurant','Biryani','Egg Biryani','1 plate',190,'🥚'),
  ('restaurant','Biryani','Chicken Biryani Family Pack','serves 4',720,'🍗'),
  ('restaurant','Meals','Andhra Veg Meals','1 plate',150,'🍛'),
  ('restaurant','Meals','Chicken Curry Meals','1 plate',220,'🍛'),
  ('restaurant','Meals','Curd Rice','1 plate',90,'🍚'),
  ('restaurant','Starters','Chicken 65','1 plate',220,'🍗'),
  ('restaurant','Starters','Paneer 65','1 plate',200,'🧀'),
  ('restaurant','Starters','Gobi Manchurian','1 plate',150,'🥦'),
  ('restaurant','Starters','Apollo Fish','1 plate',260,'🐟'),
  ('restaurant','Curries','Butter Chicken','1 portion',260,'🍛'),
  ('restaurant','Curries','Kadai Paneer','1 portion',220,'🧀'),
  ('restaurant','Curries','Dal Tadka','1 portion',150,'🫘'),
  ('restaurant','Breads','Butter Naan','1 pc',45,'🫓'),
  ('restaurant','Breads','Tandoori Roti','1 pc',25,'🫓'),
  ('restaurant','Breads','Rumali Roti','1 pc',30,'🫓'),
  ('restaurant','Tiffins','Idli','3 pcs',50,'⚪'),
  ('restaurant','Tiffins','Masala Dosa','1 pc',80,'🥞'),
  ('restaurant','Tiffins','Pesarattu Upma','1 pc',90,'🥞'),
  ('restaurant','Tiffins','Vada','2 pcs',50,'🍩'),
  ('restaurant','Tiffins','Poori','3 pcs',70,'🫓'),
  ('restaurant','Beverages','Irani Chai','1 cup',20,'☕'),
  ('restaurant','Beverages','Fresh Lime Soda','1 glass',60,'🍋'),
  ('restaurant','Desserts','Double Ka Meetha','1 portion',90,'🍮'),
  ('restaurant','Desserts','Qubani Ka Meetha','1 portion',110,'🍑'),
  ('medical','Pain Relief','Paracetamol 500 mg','15 tablets',20,'💊'),
  ('medical','Pain Relief','Pain Relief Gel','30 g',110,'🧴'),
  ('medical','Pain Relief','Pain Relief Spray','55 g',165,'🧴'),
  ('medical','Cold & Cough','Cough Syrup','100 ml',115,'🧪'),
  ('medical','Cold & Cough','Vapour Rub','25 ml',95,'🫙'),
  ('medical','Cold & Cough','Cough Lozenges','20 pcs',60,'🍬'),
  ('medical','Cold & Cough','Steam Inhaler Capsules','10 caps',45,'💊'),
  ('medical','Vitamins','Vitamin C Chewable','15 tablets',30,'🍊'),
  ('medical','Vitamins','Multivitamin','30 tablets',320,'💊'),
  ('medical','Vitamins','Calcium + Vitamin D3','15 tablets',120,'💊'),
  ('medical','Vitamins','ORS Powder','21 g sachet',22,'💧'),
  ('medical','First Aid','Adhesive Bandages','20 strips',50,'🩹'),
  ('medical','First Aid','Antiseptic Liquid','250 ml',130,'🧴'),
  ('medical','First Aid','Cotton Roll','100 g',60,'☁️'),
  ('medical','First Aid','Crepe Bandage','10 cm',120,'🩹'),
  ('medical','First Aid','Hand Sanitizer','200 ml',100,'🧴'),
  ('medical','Personal Care','Antiseptic Soap','3 x 75 g',120,'🧼'),
  ('medical','Personal Care','Sunscreen SPF 50','50 g',350,'🧴'),
  ('medical','Personal Care','Petroleum Jelly','100 ml',90,'🫙'),
  ('medical','Baby Care','Baby Wipes','72 pcs',180,'👶'),
  ('medical','Baby Care','Baby Powder','200 g',160,'👶'),
  ('medical','Devices','Digital Thermometer','1 pc',220,'🌡️'),
  ('medical','Devices','Face Masks (3-ply)','50 pcs',180,'😷'),
  ('medical','Devices','BP Monitor','1 pc',1650,'🩺'),
  ('medical','Devices','Glucometer Strips','50 strips',899,'🩸'),
  ('medical','Devices','Pulse Oximeter','1 pc',990,'🫀'),
  ('electronics','TV & Audio','LED TV 32 inch','1 pc',11999,'📺'),
  ('electronics','TV & Audio','Smart TV 43 inch','1 pc',23999,'📺'),
  ('electronics','TV & Audio','Bluetooth Speaker','1 pc',1499,'🔊'),
  ('electronics','TV & Audio','Soundbar','1 pc',5999,'🔊'),
  ('electronics','TV & Audio','Set-top Box','1 pc',1299,'📡'),
  ('electronics','Kitchen Appliances','Mixer Grinder 750W','1 pc',3499,'🥣'),
  ('electronics','Kitchen Appliances','Electric Kettle','1.5 L',899,'☕'),
  ('electronics','Kitchen Appliances','Induction Cooktop','1 pc',2299,'🍳'),
  ('electronics','Kitchen Appliances','Pressure Cooker','5 L',1650,'🍲'),
  ('electronics','Kitchen Appliances','Air Fryer','4 L',4999,'🍟'),
  ('electronics','Kitchen Appliances','Sandwich Maker','1 pc',1199,'🥪'),
  ('electronics','Home Appliances','Ceiling Fan','1200 mm',2399,'🌀'),
  ('electronics','Home Appliances','Table Fan','400 mm',1899,'🌀'),
  ('electronics','Home Appliances','Steam Iron','1 pc',1299,'👕'),
  ('electronics','Home Appliances','Water Purifier (RO)','1 pc',9999,'💧'),
  ('electronics','Home Appliances','Room Heater','1 pc',1799,'🔥'),
  ('electronics','Home Appliances','Washing Machine 7 kg','1 pc',17999,'🧺'),
  ('electronics','Home Appliances','Refrigerator 190 L','1 pc',15990,'🧊'),
  ('electronics','Accessories','HDMI Cable','1.5 m',299,'🔌'),
  ('electronics','Accessories','Extension Board','4 socket',549,'🔌'),
  ('electronics','Accessories','AA Batteries','4 pcs',90,'🔋'),
  ('electronics','Accessories','TV Wall Mount','1 pc',499,'🔩'),
  ('mobile','Smartphones','Budget Smartphone 4GB/64GB','1 pc',7999,'📱'),
  ('mobile','Smartphones','5G Smartphone 6GB/128GB','1 pc',13999,'📱'),
  ('mobile','Smartphones','5G Smartphone 8GB/256GB','1 pc',19999,'📱'),
  ('mobile','Smartphones','Keypad Phone (Dual SIM)','1 pc',1299,'📞'),
  ('mobile','Chargers & Cables','Fast Charger 25W','1 pc',699,'🔌'),
  ('mobile','Chargers & Cables','USB-C Cable','1 m',249,'🔌'),
  ('mobile','Chargers & Cables','Lightning Cable','1 m',399,'🔌'),
  ('mobile','Chargers & Cables','Car Charger','1 pc',399,'🚗'),
  ('mobile','Earphones','Wired Earphones','1 pc',299,'🎧'),
  ('mobile','Earphones','Wireless Earbuds','1 pc',1499,'🎧'),
  ('mobile','Earphones','Neckband','1 pc',999,'🎧'),
  ('mobile','Covers & Guards','Back Cover','1 pc',199,'📱'),
  ('mobile','Covers & Guards','Tempered Glass','1 pc',149,'🛡️'),
  ('mobile','Covers & Guards','Flip Cover','1 pc',299,'📱'),
  ('mobile','Power Banks','Power Bank 10000 mAh','1 pc',1099,'🔋'),
  ('mobile','Power Banks','Power Bank 20000 mAh','1 pc',1799,'🔋'),
  ('mobile','Accessories','Memory Card 64 GB','1 pc',499,'💾'),
  ('mobile','Accessories','Phone Stand','1 pc',199,'📐'),
  ('mobile','Accessories','Smart Watch','1 pc',1999,'⌚'),
  ('mobile','Accessories','Selfie Stick','1 pc',399,'🤳'),
  ('clothing','Men','Cotton Shirt','1 pc',699,'👔'),
  ('clothing','Men','Formal Trousers','1 pc',899,'👖'),
  ('clothing','Men','Jeans','1 pc',1199,'👖'),
  ('clothing','Men','Round Neck T-shirt','1 pc',349,'👕'),
  ('clothing','Men','Track Pants','1 pc',499,'👖'),
  ('clothing','Men','Cotton Lungi','1 pc',299,'🧣'),
  ('clothing','Women','Cotton Saree','1 pc',899,'🥻'),
  ('clothing','Women','Silk Saree','1 pc',3499,'🥻'),
  ('clothing','Women','Kurti','1 pc',599,'👗'),
  ('clothing','Women','Leggings','1 pc',299,'👖'),
  ('clothing','Women','Nighty','1 pc',399,'👗'),
  ('clothing','Women','Dupatta','1 pc',249,'🧣'),
  ('clothing','Kids','Kids T-shirt','1 pc',249,'👕'),
  ('clothing','Kids','Kids Frock','1 pc',499,'👗'),
  ('clothing','Kids','School Uniform Set','1 set',699,'🎒'),
  ('clothing','Kids','Baby Romper','1 pc',349,'👶'),
  ('clothing','Ethnic','Men''s Kurta Pyjama','1 set',1199,'🥻'),
  ('clothing','Ethnic','Dhoti (Pancha)','1 pc',399,'⬜'),
  ('clothing','Ethnic','Lehenga (Kids)','1 set',999,'👗'),
  ('clothing','Innerwear','Men''s Vest','2 pcs',249,'🎽'),
  ('clothing','Innerwear','Men''s Briefs','3 pcs',399,'🩲'),
  ('clothing','Innerwear','Socks','3 pairs',199,'🧦'),
  ('footwear','Men','Formal Shoes','1 pair',1499,'👞'),
  ('footwear','Men','Casual Sneakers','1 pair',1299,'👟'),
  ('footwear','Men','Leather Sandals','1 pair',899,'🩴'),
  ('footwear','Women','Flat Sandals','1 pair',599,'👡'),
  ('footwear','Women','Heels','1 pair',999,'👠'),
  ('footwear','Women','Bellies','1 pair',699,'🥿'),
  ('footwear','Women','Kolhapuri Chappal','1 pair',649,'🩴'),
  ('footwear','Kids','School Shoes','1 pair',699,'👟'),
  ('footwear','Kids','Kids Sandals','1 pair',399,'👡'),
  ('footwear','Kids','LED Light Shoes','1 pair',599,'👟'),
  ('footwear','Sports','Running Shoes','1 pair',1999,'👟'),
  ('footwear','Sports','Football Studs','1 pair',1499,'⚽'),
  ('footwear','Sports','Gym Shoes','1 pair',1699,'👟'),
  ('footwear','Slippers','Flip Flops','1 pair',199,'🩴'),
  ('footwear','Slippers','Bathroom Slippers','1 pair',149,'🩴'),
  ('footwear','Slippers','Ortho Slippers','1 pair',499,'🩴'),
  ('footwear','Care','Shoe Polish','40 g',60,'🖤'),
  ('footwear','Care','Shoe Socks','3 pairs',149,'🧦'),
  ('furniture','Living Room','3-Seater Sofa','1 pc',18999,'🛋️'),
  ('furniture','Living Room','Centre Table','1 pc',3499,'🪑'),
  ('furniture','Living Room','TV Unit','1 pc',5999,'📺'),
  ('furniture','Living Room','Plastic Chair','1 pc',599,'🪑'),
  ('furniture','Bedroom','Queen Bed (Wooden)','1 pc',17999,'🛏️'),
  ('furniture','Bedroom','Foam Mattress 6 inch','queen',8999,'🛏️'),
  ('furniture','Bedroom','Wardrobe 2-door','1 pc',9999,'🚪'),
  ('furniture','Bedroom','Bedside Table','1 pc',2499,'🗄️'),
  ('furniture','Bedroom','Pillow','2 pcs',599,'☁️'),
  ('furniture','Dining','4-Seater Dining Set','1 set',14999,'🍽️'),
  ('furniture','Dining','Dining Chair','1 pc',1999,'🪑'),
  ('furniture','Office','Office Chair','1 pc',3999,'🪑'),
  ('furniture','Office','Study Table','1 pc',3499,'📚'),
  ('furniture','Office','Bookshelf','1 pc',2999,'📚'),
  ('furniture','Office','Computer Table','1 pc',4499,'💻'),
  ('furniture','Storage','Plastic Cupboard','1 pc',2499,'🗄️'),
  ('furniture','Storage','Shoe Rack','1 pc',1499,'👟'),
  ('furniture','Storage','Steel Almirah','1 pc',11999,'🗄️'),
  ('furniture','Outdoor','Garden Chair Set','2 chairs + table',3999,'🪴'),
  ('furniture','Outdoor','Swing (Jhoola)','1 pc',5999,'🪢'),
  ('hardware','Hand Tools','Hammer','1 pc',249,'🔨'),
  ('hardware','Hand Tools','Screwdriver Set','6 pcs',299,'🪛'),
  ('hardware','Hand Tools','Combination Pliers','1 pc',199,'🔧'),
  ('hardware','Hand Tools','Adjustable Spanner','1 pc',349,'🔧'),
  ('hardware','Hand Tools','Measuring Tape','5 m',149,'📏'),
  ('hardware','Hand Tools','Hacksaw','1 pc',299,'🪚'),
  ('hardware','Power Tools','Drill Machine','1 pc',2499,'🔩'),
  ('hardware','Power Tools','Angle Grinder','1 pc',2799,'⚙️'),
  ('hardware','Power Tools','Drill Bit Set','13 pcs',399,'🔩'),
  ('hardware','Fasteners','Screws Assorted','200 pcs',149,'🔩'),
  ('hardware','Fasteners','Wall Plugs','100 pcs',99,'🔩'),
  ('hardware','Fasteners','Nails 2 inch','1 kg',120,'📌'),
  ('hardware','Fasteners','Door Hinges','2 pcs',149,'🚪'),
  ('hardware','Locks','Padlock','1 pc',299,'🔒'),
  ('hardware','Locks','Door Lock Set','1 pc',1299,'🔐'),
  ('hardware','Locks','Tower Bolt','1 pc',89,'🔩'),
  ('hardware','Adhesives','Fevicol','1 kg',349,'🧴'),
  ('hardware','Adhesives','Instant Glue','20 g',60,'🧴'),
  ('hardware','Adhesives','Insulation Tape','1 roll',25,'🎞️'),
  ('hardware','Safety','Safety Gloves','1 pair',99,'🧤'),
  ('hardware','Safety','Ladder (Aluminium 5 step)','1 pc',3299,'🪜'),
  ('paints','Interior','Interior Emulsion','10 L',2899,'🎨'),
  ('paints','Interior','Interior Emulsion','4 L',1250,'🎨'),
  ('paints','Interior','Distemper','10 kg',899,'🎨'),
  ('paints','Exterior','Exterior Emulsion','10 L',3999,'🏠'),
  ('paints','Exterior','Weatherproof Paint','4 L',1899,'🏠'),
  ('paints','Primer & Putty','Wall Putty','20 kg',799,'🧱'),
  ('paints','Primer & Putty','Wall Primer','10 L',1499,'🪣'),
  ('paints','Primer & Putty','Metal Primer','1 L',299,'🪣'),
  ('paints','Enamel','Synthetic Enamel','1 L',399,'🖌️'),
  ('paints','Enamel','Wood Varnish','1 L',449,'🪵'),
  ('paints','Enamel','Spray Paint','400 ml',249,'🫙'),
  ('paints','Waterproofing','Waterproofing Coat','4 L',1999,'💧'),
  ('paints','Waterproofing','Crack Filler','1 kg',249,'🧱'),
  ('paints','Tools','Paint Brush Set','3 pcs',199,'🖌️'),
  ('paints','Tools','Paint Roller','9 inch',249,'🧻'),
  ('paints','Tools','Sandpaper','10 sheets',99,'📄'),
  ('paints','Tools','Masking Tape','1 roll',60,'🎞️'),
  ('paints','Tools','Thinner','1 L',180,'🧴'),
  ('paints','Tools','Paint Tray','1 pc',149,'🪣'),
  ('paints','Services','Painter Visit (estimate)','1 visit',199,'👷'),
  ('electrical','Lighting','LED Bulb 9W','1 pc',99,'💡'),
  ('electrical','Lighting','LED Bulb 12W','1 pc',129,'💡'),
  ('electrical','Lighting','LED Tube Light 20W','1 pc',299,'💡'),
  ('electrical','Lighting','LED Panel Light','15 W',399,'🔆'),
  ('electrical','Lighting','Emergency Light','1 pc',799,'🔦'),
  ('electrical','Wires','House Wire 1.5 sq mm','90 m',1599,'🧵'),
  ('electrical','Wires','House Wire 2.5 sq mm','90 m',2499,'🧵'),
  ('electrical','Switches','Modular Switch','1 pc',49,'🔘'),
  ('electrical','Switches','Socket 6A','1 pc',79,'🔌'),
  ('electrical','Switches','Switch Board (8 module)','1 pc',249,'🔲'),
  ('electrical','Switches','MCB 32A','1 pc',249,'⚡'),
  ('electrical','Fans','Exhaust Fan','1 pc',1199,'🌀'),
  ('electrical','Fans','Fan Regulator','1 pc',249,'🎛️'),
  ('electrical','Fans','Wall Fan','1 pc',2299,'🌀'),
  ('electrical','Accessories','Extension Cord','5 m',399,'🔌'),
  ('electrical','Accessories','Plug Top 3-pin','1 pc',49,'🔌'),
  ('electrical','Accessories','Tester','1 pc',49,'🪛'),
  ('electrical','Accessories','Doorbell','1 pc',299,'🔔'),
  ('electrical','Accessories','Inverter Battery Water','5 L',120,'💧'),
  ('electrical','Services','Electrician Visit','1 visit',199,'👷'),
  ('plumbing','Taps','Bib Tap (Brass)','1 pc',499,'🚰'),
  ('plumbing','Taps','Pillar Tap','1 pc',649,'🚰'),
  ('plumbing','Taps','Kitchen Sink Tap','1 pc',899,'🚰'),
  ('plumbing','Taps','Angle Valve','1 pc',299,'🚰'),
  ('plumbing','Pipes & Fittings','PVC Pipe 1 inch','3 m',249,'🧪'),
  ('plumbing','Pipes & Fittings','CPVC Pipe 1/2 inch','3 m',299,'🧪'),
  ('plumbing','Pipes & Fittings','Elbow (PVC)','1 pc',25,'↪️'),
  ('plumbing','Pipes & Fittings','Tee (PVC)','1 pc',30,'⊤'),
  ('plumbing','Pipes & Fittings','Ball Valve','1 pc',249,'🔩'),
  ('plumbing','Pipes & Fittings','Solvent Cement','100 ml',90,'🧴'),
  ('plumbing','Bathroom','Shower Head','1 pc',599,'🚿'),
  ('plumbing','Bathroom','Health Faucet','1 pc',449,'🚿'),
  ('plumbing','Bathroom','Flush Tank','1 pc',1799,'🚽'),
  ('plumbing','Bathroom','Wash Basin','1 pc',1999,'🛁'),
  ('plumbing','Bathroom','Towel Rod','1 pc',399,'🧻'),
  ('plumbing','Accessories','Connection Pipe','18 inch',149,'🧵'),
  ('plumbing','Accessories','Teflon Tape','1 roll',20,'🎞️'),
  ('plumbing','Accessories','Waste Pipe','1 pc',199,'🧪'),
  ('plumbing','Water Tanks','Water Tank','1000 L',6499,'🛢️'),
  ('plumbing','Services','Plumber Visit','1 visit',199,'👷'),
  ('building','Cement','OPC 53 Grade Cement','50 kg bag',380,'🧱'),
  ('building','Cement','PPC Cement','50 kg bag',360,'🧱'),
  ('building','Cement','White Cement','1 kg',60,'⬜'),
  ('building','Steel','TMT Bar 8 mm','12 m rod',420,'🔩'),
  ('building','Steel','TMT Bar 10 mm','12 m rod',640,'🔩'),
  ('building','Steel','TMT Bar 12 mm','12 m rod',920,'🔩'),
  ('building','Steel','Binding Wire','1 kg',95,'🧵'),
  ('building','Bricks & Blocks','Red Bricks','1000 pcs',8500,'🧱'),
  ('building','Bricks & Blocks','Fly Ash Bricks','1000 pcs',6500,'🧱'),
  ('building','Bricks & Blocks','Solid Cement Blocks','100 pcs',3800,'⬛'),
  ('building','Sand & Aggregates','River Sand','1 tonne',1800,'⏳'),
  ('building','Sand & Aggregates','M-Sand','1 tonne',1200,'⏳'),
  ('building','Sand & Aggregates','Jelly 20 mm','1 tonne',1100,'🪨'),
  ('building','Roofing','Cement Sheet','8 ft',650,'🏠'),
  ('building','Roofing','GI Sheet','10 ft',1450,'🏠'),
  ('building','Tiles','Floor Tiles 2x2 ft','1 box (4 pcs)',540,'⬜'),
  ('building','Tiles','Wall Tiles','1 box',480,'⬜'),
  ('building','Tiles','Tile Adhesive','20 kg',450,'🧱'),
  ('building','Tools','Masonry Trowel','1 pc',149,'🛠️'),
  ('building','Tools','Wheelbarrow','1 pc',3499,'🛒'),
  ('stationery','Notebooks','Long Notebook 200 pages','1 pc',60,'📓'),
  ('stationery','Notebooks','Short Notebook','6 pcs',150,'📒'),
  ('stationery','Notebooks','Spiral Notebook A4','1 pc',120,'📔'),
  ('stationery','Notebooks','Graph Book','1 pc',45,'📈'),
  ('stationery','Pens & Pencils','Ball Pens','10 pcs',80,'🖊️'),
  ('stationery','Pens & Pencils','Gel Pens','5 pcs',100,'🖊️'),
  ('stationery','Pens & Pencils','Pencils HB','10 pcs',60,'✏️'),
  ('stationery','Pens & Pencils','Eraser & Sharpener Kit','1 set',30,'🧽'),
  ('stationery','Pens & Pencils','Highlighters','4 pcs',120,'🖍️'),
  ('stationery','Art & Craft','Crayons','24 shades',80,'🖍️'),
  ('stationery','Art & Craft','Water Colours','12 shades',90,'🎨'),
  ('stationery','Art & Craft','Colour Pencils','24 pcs',150,'🖍️'),
  ('stationery','Art & Craft','Chart Paper','5 sheets',50,'📄'),
  ('stationery','Art & Craft','Glue Stick','2 pcs',60,'🧴'),
  ('stationery','Office','A4 Paper Ream','500 sheets',320,'📄'),
  ('stationery','Office','Stapler','1 pc',120,'📎'),
  ('stationery','Office','File Folder','5 pcs',100,'📁'),
  ('stationery','Office','Calculator','1 pc',299,'🧮'),
  ('stationery','School Kits','Geometry Box','1 pc',120,'📐'),
  ('stationery','School Kits','School Bag','1 pc',699,'🎒'),
  ('stationery','School Kits','Water Bottle','750 ml',199,'🧴'),
  ('stationery','School Kits','Lunch Box','1 pc',249,'🍱'),
  ('books','Textbooks','SSC Class 10 Guide (All Subjects)','1 set',650,'📘'),
  ('books','Textbooks','Intermediate MPC Guide','1 set',850,'📗'),
  ('books','Textbooks','Class 6 Workbook Set','1 set',420,'📙'),
  ('books','Competitive Exams','TSPSC Group 2 Guide','1 book',495,'📕'),
  ('books','Competitive Exams','RRB NTPC Practice Book','1 book',399,'📕'),
  ('books','Competitive Exams','Bank PO Quant Book','1 book',450,'📕'),
  ('books','Competitive Exams','EAMCET Previous Papers','1 book',375,'📕'),
  ('books','Competitive Exams','General Knowledge 2026','1 book',199,'📕'),
  ('books','Novels','English Classic Novel','1 book',299,'📖'),
  ('books','Novels','Bestselling Thriller','1 book',399,'📖'),
  ('books','Novels','Self-Help Book','1 book',349,'📖'),
  ('books','Children','Picture Story Book','1 book',150,'📚'),
  ('books','Children','Colouring Book','1 book',80,'🖍️'),
  ('books','Children','Rhymes Book (Telugu & English)','1 book',120,'📚'),
  ('books','Children','Activity Book','1 book',160,'📚'),
  ('books','Telugu Books','Telugu Novel','1 book',250,'📗'),
  ('books','Telugu Books','Telugu Dictionary','1 book',299,'📗'),
  ('books','Telugu Books','Telugu Kathalu (Stories)','1 book',180,'📗'),
  ('books','Telugu Books','Bhagavad Gita (Telugu)','1 book',220,'📙'),
  ('books','Telugu Books','Telugu Calendar & Panchangam','1 pc',90,'📅'),
  ('laundry','Wash & Fold','Wash & Fold','per kg',60,'🧺'),
  ('laundry','Wash & Fold','Wash & Fold (Express 6 hrs)','per kg',90,'⚡'),
  ('laundry','Wash & Iron','Wash & Iron','per kg',90,'👕'),
  ('laundry','Ironing','Ironing (Shirt / Pant)','per piece',12,'♨️'),
  ('laundry','Ironing','Ironing (Saree)','per piece',30,'♨️'),
  ('laundry','Dry Clean','Dry Clean Shirt','per piece',90,'👔'),
  ('laundry','Dry Clean','Dry Clean Suit (2 pc)','per set',350,'🤵'),
  ('laundry','Dry Clean','Dry Clean Silk Saree','per piece',250,'🥻'),
  ('laundry','Dry Clean','Dry Clean Blazer','per piece',250,'🧥'),
  ('laundry','Home Linen','Blanket Wash','per piece',200,'🛏️'),
  ('laundry','Home Linen','Bedsheet Wash','per piece',60,'🛏️'),
  ('laundry','Home Linen','Curtain Wash','per kg',120,'🪟'),
  ('laundry','Home Linen','Sofa Cover Wash','per piece',150,'🛋️'),
  ('laundry','Shoes','Shoe Cleaning','per pair',250,'👟'),
  ('laundry','Shoes','Leather Bag Cleaning','per piece',400,'👜'),
  ('laundry','Special','Stain Removal','per piece',50,'✨'),
  ('laundry','Special','Saree Rolling (Polish)','per piece',150,'🥻'),
  ('laundry','Special','Pickup & Drop','1 trip',30,'🛵'),
  ('salon','Hair','Men''s Haircut','1 service',150,'💇‍♂️'),
  ('salon','Hair','Kids Haircut','1 service',120,'👦'),
  ('salon','Hair','Beard Trim & Styling','1 service',80,'🧔'),
  ('salon','Hair','Women''s Haircut','1 service',350,'💇‍♀️'),
  ('salon','Hair','Hair Colour (Global)','1 service',1200,'🎨'),
  ('salon','Hair','Hair Spa','1 service',800,'💆'),
  ('salon','Hair','Head Massage (Oil)','1 service',200,'💆'),
  ('salon','Skin','Facial (Fruit)','1 service',600,'🍓'),
  ('salon','Skin','Cleanup','1 service',400,'✨'),
  ('salon','Skin','De-tan Pack','1 service',500,'🌞'),
  ('salon','Grooming','Eyebrow Threading','1 service',50,'✂️'),
  ('salon','Grooming','Full Arms Waxing','1 service',300,'🪒'),
  ('salon','Grooming','Manicure','1 service',400,'💅'),
  ('salon','Grooming','Pedicure','1 service',500,'🦶'),
  ('salon','Bridal','Bridal Makeup','1 service',8000,'👰'),
  ('salon','Bridal','Saree Draping','1 service',500,'🥻'),
  ('salon','Bridal','Mehendi (both hands)','1 service',1000,'🌿'),
  ('salon','Home Service','Salon at Home Visit','1 visit',199,'🏠'),
  ('clinic','Consultation','General Physician Consultation','1 visit',300,'🩺'),
  ('clinic','Consultation','Child Specialist Consultation','1 visit',500,'👶'),
  ('clinic','Consultation','Gynaecologist Consultation','1 visit',600,'🩺'),
  ('clinic','Consultation','Dermatologist Consultation','1 visit',600,'🩺'),
  ('clinic','Consultation','Dental Check-up','1 visit',300,'🦷'),
  ('clinic','Consultation','Eye Check-up','1 visit',300,'👁️'),
  ('clinic','Consultation','Video Consultation','1 session',250,'📹'),
  ('clinic','Procedures','Dressing','1 service',150,'🩹'),
  ('clinic','Procedures','Injection Charges','1 service',50,'💉'),
  ('clinic','Procedures','Nebulization','1 session',150,'🌫️'),
  ('clinic','Procedures','BP & Sugar Check','1 service',80,'🩸'),
  ('clinic','Procedures','ECG','1 test',300,'❤️'),
  ('clinic','Dental','Teeth Cleaning','1 session',900,'🦷'),
  ('clinic','Dental','Tooth Filling','1 tooth',1200,'🦷'),
  ('clinic','Physiotherapy','Physiotherapy Session','1 session',500,'🏃'),
  ('clinic','Physiotherapy','Home Physiotherapy','1 visit',800,'🏠'),
  ('clinic','Vaccination','Flu Vaccine','1 dose',1800,'💉'),
  ('clinic','Vaccination','Tetanus Injection','1 dose',150,'💉'),
  ('diagnostics','Blood Tests','Complete Blood Count (CBP)','1 test',250,'🩸'),
  ('diagnostics','Blood Tests','Blood Sugar (Fasting)','1 test',80,'🩸'),
  ('diagnostics','Blood Tests','HbA1c','1 test',450,'🩸'),
  ('diagnostics','Blood Tests','Lipid Profile','1 test',500,'🩸'),
  ('diagnostics','Blood Tests','Thyroid Profile (T3 T4 TSH)','1 test',450,'🩸'),
  ('diagnostics','Blood Tests','Liver Function Test','1 test',550,'🩸'),
  ('diagnostics','Blood Tests','Kidney Function Test','1 test',550,'🩸'),
  ('diagnostics','Blood Tests','Vitamin D','1 test',1200,'🩸'),
  ('diagnostics','Blood Tests','Vitamin B12','1 test',900,'🩸'),
  ('diagnostics','Blood Tests','Dengue NS1 Antigen','1 test',600,'🦟'),
  ('diagnostics','Blood Tests','Malaria Test','1 test',300,'🦟'),
  ('diagnostics','Blood Tests','Typhoid (Widal)','1 test',250,'🩸'),
  ('diagnostics','Urine Tests','Urine Routine','1 test',150,'🧪'),
  ('diagnostics','Scans','X-Ray Chest','1 scan',400,'🩻'),
  ('diagnostics','Scans','Ultrasound Abdomen','1 scan',1200,'🖥️'),
  ('diagnostics','Scans','ECG','1 test',300,'❤️'),
  ('diagnostics','Packages','Full Body Check-up','1 package',1999,'📋'),
  ('diagnostics','Packages','Diabetes Package','1 package',999,'📋'),
  ('diagnostics','Packages','Senior Citizen Package','1 package',2499,'📋'),
  ('diagnostics','Home Service','Home Sample Collection','1 visit',100,'🏠')
) as v(c, t, n, u, p, e)
where exists (select 1 from public.categories c where c.id = v.c)
on conflict do nothing;

-- ---------------------------------------------------------------------
-- 28. SALES TEAM (salesman onboards shops for the owner, in the shop)
-- A salesman = a normal customer account that the admin turns into 'sales'
-- (login at /sales). In the shop the salesman creates the owner's login and
-- shop (server: /api/agent?task=onboard-shop), adds the items (catalog
-- starter pack, fast barcode scan, shelf video) and sets prices. The owner
-- types their own password. For 7 days the salesman can still fix that
-- shop's items; after that only the owner (and admin) can.
-- ---------------------------------------------------------------------
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('customer','owner','delivery','admin','area_partner','sales'));

create table if not exists public.sales_staff (
  id           uuid primary key references public.profiles(id) on delete cascade,
  target_shops int not null default 0 check (target_shops >= 0),
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);
alter table public.sales_staff enable row level security;
drop policy if exists sales_staff_read on public.sales_staff;
create policy sales_staff_read on public.sales_staff for select using (id = auth.uid() or public.is_admin());
drop policy if exists sales_staff_admin on public.sales_staff;
create policy sales_staff_admin on public.sales_staff for all using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.sales_staff to authenticated;
grant select, insert, update, delete on public.sales_staff to service_role;

alter table public.shops add column if not exists onboarded_by uuid references public.profiles(id) on delete set null;
create index if not exists shops_onboarded_by_idx on public.shops (onboarded_by) where onboarded_by is not null;

-- Nobody but admin / server changes who onboarded a shop.
create or replace function public.protect_shop_onboarder() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_trusted() then
    if tg_op = 'INSERT' then new.onboarded_by := null;
    else new.onboarded_by := old.onboarded_by; end if;
  end if;
  return new;
end $$;
drop trigger if exists protect_shop_onboarder on public.shops;
create trigger protect_shop_onboarder before insert or update on public.shops
  for each row execute function public.protect_shop_onboarder();
revoke execute on function public.protect_shop_onboarder() from public, anon, authenticated;

-- An active salesman may still edit a shop they onboarded in the last 7 days.
create or replace function public.sales_can_edit(sid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and public.my_role() = 'sales'
     and exists (select 1 from public.sales_staff t where t.id = auth.uid() and t.active)
     and exists (select 1 from public.shops s where s.id = sid and s.onboarded_by = auth.uid()
                 and s.created_at > now() - interval '7 days')
$$;
revoke execute on function public.sales_can_edit(uuid) from public, anon;
grant execute on function public.sales_can_edit(uuid) to authenticated;

drop policy if exists shops_sales_read on public.shops;
create policy shops_sales_read on public.shops for select using (onboarded_by = auth.uid());
drop policy if exists shops_sales_update on public.shops;
create policy shops_sales_update on public.shops for update using (public.sales_can_edit(id));
-- Products policies are only for logged-in users, and the shop lookup runs as
-- security definer: customers can't read shops.onboarded_by, and anon can't run
-- sales_can_edit, so a plain subquery here broke product loading for everyone.
create or replace function public.shop_onboarded_by_me(p_shop uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
     and exists (select 1 from public.shops s where s.id = p_shop and s.onboarded_by = auth.uid())
$$;
revoke all on function public.shop_onboarded_by_me(uuid) from public, anon;
grant execute on function public.shop_onboarded_by_me(uuid) to authenticated;
drop policy if exists products_sales_read on public.products;
create policy products_sales_read on public.products for select to authenticated
  using (public.shop_onboarded_by_me(shop_id));
drop policy if exists products_sales_write on public.products;
create policy products_sales_write on public.products for all to authenticated
  using (public.sales_can_edit(shop_id)) with check (public.sales_can_edit(shop_id));

-- Admin: turn a customer account into a salesman (or back).
create or replace function public.admin_set_sales(p_user uuid, p_on boolean, p_target int default 0)
returns void language plpgsql security definer set search_path = public as $$
declare
  r text := (select role from public.profiles where id = p_user);
begin
  if not public.is_admin() then raise exception 'Only admin can do this'; end if;
  if r is null then raise exception 'User not found'; end if;
  if p_on then
    if r not in ('customer','sales') then
      raise exception 'Only a customer account can become a salesman (this one is %)', r;
    end if;
    update public.profiles set role = 'sales' where id = p_user;
    insert into public.sales_staff (id, target_shops) values (p_user, greatest(coalesce(p_target, 0), 0))
    on conflict (id) do update set active = true, target_shops = greatest(coalesce(p_target, sales_staff.target_shops), 0);
  else
    if r <> 'sales' then return; end if;
    update public.sales_staff set active = false where id = p_user;
    update public.profiles set role = 'customer' where id = p_user;
  end if;
end $$;
revoke execute on function public.admin_set_sales(uuid, boolean, int) from public, anon;
grant execute on function public.admin_set_sales(uuid, boolean, int) to authenticated;

-- Barcode memory: a barcode one shop saved fills the next shop's scan.
create unique index if not exists master_products_barcode_uniq on public.master_products (barcode)
  where barcode is not null and barcode <> '';

create or replace function public.master_offer_photo(p_master uuid, p_url text)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if public.my_role() not in ('owner','admin','sales') then return false; end if;
  if p_url is null or p_url !~ '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/product-images/' then return false; end if;
  update public.master_products set image_url = p_url where id = p_master and image_url is null;
  get diagnostics n = row_count;
  return n > 0;
end $$;

create or replace function public.master_learn(p_category text, p_name text, p_unit text, p_mrp numeric,
  p_barcode text, p_image text default null, p_emoji text default null, p_type text default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if public.my_role() not in ('owner','admin','sales') then return false; end if;
  if p_barcode is null or p_barcode !~ '^\d{8,14}$' or coalesce(trim(p_name), '') = '' then return false; end if;
  if not exists (select 1 from public.categories where id = p_category) then return false; end if;
  if p_image is not null and p_image !~ '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/product-images/' then p_image := null; end if;
  insert into public.master_products (category_id, type, name, unit, mrp, emoji, image_url, barcode)
  values (p_category, left(coalesce(trim(p_type), ''), 60), left(trim(p_name), 120), left(coalesce(nullif(trim(p_unit), ''), '1 pc'), 40),
          case when p_mrp > 0 and p_mrp < 1000000 then p_mrp end, coalesce(nullif(p_emoji, ''), '📦'), p_image, p_barcode)
  on conflict do nothing;
  get diagnostics n = row_count;
  return n > 0;
end $$;
revoke execute on function public.master_learn(text, text, text, numeric, text, text, text, text) from public, anon;
grant execute on function public.master_learn(text, text, text, numeric, text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- 29. PRESCRIPTIONS (medicines marked Rx are sold only against a prescription)
-- The shop owner marks a medicine "Needs prescription". If the cart has one,
-- the customer must attach a prescription photo / PDF; the order cannot be
-- placed without it (checked here, not only in the app). Only the customer,
-- the shop owner of that order and admin can open the file. A medical shop
-- cannot be approved without a drug licence number.
-- ---------------------------------------------------------------------
alter table public.products add column if not exists rx_required boolean not null default false;
alter table public.orders add column if not exists prescription_path text;   -- file in private 'prescriptions' bucket
alter table public.orders add column if not exists reject_reason text;       -- shown to the customer

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('prescriptions', 'prescriptions', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Files live under <customer-id>/...; the customer uploads only into their own folder.
drop policy if exists rx_write on storage.objects;
create policy rx_write on storage.objects for insert
  with check (bucket_id = 'prescriptions' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists rx_read on storage.objects;
create policy rx_read on storage.objects for select
  using (bucket_id = 'prescriptions' and (
    (storage.foldername(name))[1] = auth.uid()::text
    or public.is_admin()
    or exists (select 1 from public.orders o join public.shops s on s.id = o.shop_id
               where o.prescription_path = storage.objects.name and s.owner_id = auth.uid())));

-- Every new order (through place_order or a direct insert): Rx items need a
-- prescription that this customer uploaded. Once placed, it cannot be swapped.
create or replace function public.check_order_prescription() returns trigger
language plpgsql security definer set search_path = public as $$
declare rx text;
begin
  if tg_op = 'UPDATE' then
    if not public.is_trusted() then new.prescription_path := old.prescription_path; end if;
    return new;
  end if;
  select string_agg(p.name, ', ') into rx
    from jsonb_array_elements(new.items) i
    join public.products p on p.id = (i->>'product_id')::uuid
   where p.rx_required;
  if rx is null then return new; end if;
  if new.prescription_path is null
     or not exists (select 1 from storage.objects f
                    where f.bucket_id = 'prescriptions' and f.name = new.prescription_path
                      and (storage.foldername(f.name))[1] =
                          (case when public.is_trusted() then new.customer_id else auth.uid() end)::text) then
    raise exception 'Please attach a prescription for: %', rx;
  end if;
  return new;
end $$;
drop trigger if exists check_order_prescription on public.orders;
create trigger check_order_prescription
  before insert or update of prescription_path on public.orders
  for each row execute function public.check_order_prescription();
revoke execute on function public.check_order_prescription() from public, anon, authenticated;

-- A medical shop needs a drug licence number before it is approved (demo shops excepted).
create or replace function public.require_drug_licence() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.category_id = 'medical' and new.status = 'approved' and not coalesce(new.is_sample, false)
     and (tg_op = 'INSERT' or old.status is distinct from 'approved')
     and coalesce(trim(new.drug_license_number), '') = '' then
    raise exception 'Add the drug licence number before approving a medical shop';
  end if;
  return new;
end $$;
drop trigger if exists require_drug_licence on public.shops;
create trigger require_drug_licence
  before insert or update of status on public.shops
  for each row execute function public.require_drug_licence();
revoke execute on function public.require_drug_licence() from public, anon, authenticated;

-- place_order with the prescription file (replaces the version in section 8).
drop function if exists public.place_order(uuid, jsonb, text, double precision, double precision, text, text, text, boolean);
create or replace function public.place_order(
  p_shop_id uuid,
  p_items jsonb,              -- [{"product_id": "...", "qty": 2}, ...]
  p_address text,
  p_lat double precision,
  p_lng double precision,
  p_payment_method text,
  p_note text default null,
  p_promo_code text default null,
  p_allow_substitutes boolean default true,
  p_prescription_path text default null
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
      'qty', (line->>'qty')::int, 'unit', prod.unit, 'emoji', prod.emoji, 'rx', prod.rx_required));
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
                             promo_code, total, payment_method, address, lat, lng, note, allow_substitutes,
                             prescription_path)
  values (auth.uid(), p_shop_id, lines, item_total, fee, disc,
          promo.code, item_total + fee - disc, p_payment_method, p_address, p_lat, p_lng, p_note, p_allow_substitutes,
          nullif(trim(p_prescription_path), ''))
  returning * into result;
  return result;
end $$;
revoke execute on function public.place_order(uuid, jsonb, text, double precision, double precision, text, text, text, boolean, text) from public, anon;
grant execute on function public.place_order(uuid, jsonb, text, double precision, double precision, text, text, text, boolean, text) to authenticated;

-- Salesman: order counts for the shops they onboarded (they cannot read orders themselves).
-- "today" uses the India day. Cancelled / rejected orders are not counted.
create or replace function public.sales_shop_orders()
returns table (shop_id uuid, today int, today_delivered int, total int, delivered int)
language sql stable security definer set search_path = public as $$
  select o.shop_id,
    count(*) filter (where o.created_at >= (date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata')
                     and o.status not in ('cancelled','rejected'))::int,
    count(*) filter (where o.created_at >= (date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata')
                     and o.status = 'delivered')::int,
    count(*) filter (where o.status not in ('cancelled','rejected'))::int,
    count(*) filter (where o.status = 'delivered')::int
  from public.orders o
  join public.shops s on s.id = o.shop_id
  where auth.uid() is not null and s.onboarded_by = auth.uid()
  group by o.shop_id
$$;
revoke all on function public.sales_shop_orders() from public, anon;
grant execute on function public.sales_shop_orders() to authenticated;

-- Who onboarded which shop: admin sees all, a salesman only their own shops.
-- shops.onboarded_by itself stays unreadable for anon / authenticated (the app
-- must not put it in SHOP_PUBLIC_COLUMNS: selecting it fails the whole read).
create or replace function public.shop_onboarders(shop_ids uuid[])
returns table (id uuid, onboarded_by uuid)
language sql stable security definer set search_path = public as $$
  select s.id, s.onboarded_by from public.shops s
  where s.id = any(shop_ids) and s.onboarded_by is not null
    and auth.uid() is not null and (public.is_admin() or s.onboarded_by = auth.uid())
$$;
revoke all on function public.shop_onboarders(uuid[]) from public, anon;
grant execute on function public.shop_onboarders(uuid[]) to authenticated;

-- Big catalog (thousands of packed items imported from Open Food / Beauty / Products Facts).
-- curated = the hand-made common list a shop sees first; imported items are found by search only,
-- so phones never download the whole catalog.
create extension if not exists pg_trgm with schema extensions;
alter table public.master_products add column if not exists curated boolean not null default true;
alter table public.master_products add column if not exists source text;   -- null = Mee Bazar, 'off' / 'obf' / 'opf'
create index if not exists master_products_name_trgm on public.master_products using gin (lower(name) extensions.gin_trgm_ops);
create index if not exists master_products_curated_idx on public.master_products (category_id) where curated;

-- Search the catalog: every typed word must start a word of the name ("ric" → Rice, not Turmeric).
-- Name starting with the first word, then items with photo, then the curated list come first.
create or replace function public.master_search(p_cats text[], p_q text, p_limit int default 30)
returns setof public.master_products language plpgsql stable security invoker set search_path = public, extensions as $$
declare
  words text[] := array(select w from unnest(regexp_split_to_array(lower(regexp_replace(coalesce(p_q, ''), '[^a-zA-Z0-9 ]+', ' ', 'g')), '\s+')) w where w <> '');
  longest text;
begin
  if coalesce(array_length(words, 1), 0) = 0 then return; end if;
  select w into longest from unnest(words) w order by length(w) desc limit 1;
  return query
    select m.* from public.master_products m
    where m.active
      and (p_cats is null or m.category_id = any(p_cats))
      and lower(m.name) like '%' || longest || '%'
      and not exists (select 1 from unnest(words) w where lower(m.name) !~ ('(^|[^a-z0-9])' || w))
    order by (lower(m.name) like words[1] || '%') desc, (m.image_url is not null) desc, m.curated desc, length(m.name), m.name
    limit least(greatest(coalesce(p_limit, 30), 1), 100);
end $$;
revoke execute on function public.master_search(text[], text, int) from public, anon;
grant execute on function public.master_search(text[], text, int) to authenticated;

-- BDM uploads the shop's KYC documents in the shop (into the owner's private folder),
-- for 7 days after onboarding, like the rest of the shop. They can open what they uploaded.
drop policy if exists kyc_sales_write on storage.objects;
create policy kyc_sales_write on storage.objects for insert to authenticated with check (
  bucket_id = 'kyc-docs' and exists (
    select 1 from public.shops s
    where s.owner_id::text = (storage.foldername(objects.name))[1] and public.sales_can_edit(s.id)));
drop policy if exists kyc_sales_read on storage.objects;
create policy kyc_sales_read on storage.objects for select to authenticated using (
  bucket_id = 'kyc-docs' and exists (
    select 1 from public.shops s
    where s.owner_id::text = (storage.foldername(objects.name))[1] and public.shop_onboarded_by_me(s.id)));
-- Fix: the area-partner check compared the shop's name instead of the file's folder.
drop policy if exists kyc_partner_read on storage.objects;
create policy kyc_partner_read on storage.objects for select to authenticated using (
  bucket_id = 'kyc-docs' and public.is_area_partner() and exists (
    select 1 from public.shops s
    where s.owner_id::text = (storage.foldername(objects.name))[1] and public.partner_can_approve(s.id)));

-- Admin "Forgot password" by SMS OTP: only these admin mobile numbers.
-- Called only by /api/reset-password with the service role after the OTP is checked.
-- 'missing' = no admin login for this number yet (the API creates it, then calls again).
create table if not exists public.admin_phones (phone text primary key check (phone ~ '^\d{10}$'));
alter table public.admin_phones enable row level security;
insert into public.admin_phones (phone) values ('9666183665'), ('8247366321') on conflict do nothing;
create or replace function public.admin_otp_reset(p_phone text, p_password text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare uid uuid;
begin
  if p_password is null or length(p_password) < 6 then raise exception 'Password must be at least 6 characters'; end if;
  if not exists (select 1 from public.admin_phones where phone = p_phone) then return 'not_allowed'; end if;
  select id into uid from auth.users where lower(email) = lower(p_phone || '.admin@users.manabazar.app');
  if uid is null then return 'missing'; end if;
  perform set_config('mana.internal', 'on', true);
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')), updated_at = now() where id = uid;
  update public.profiles set role = 'admin', active = true, phone = p_phone, name = coalesce(nullif(name, ''), 'Admin') where id = uid;
  return 'ok';
end $$;
revoke all on function public.admin_otp_reset(text, text) from public, anon, authenticated;
grant execute on function public.admin_otp_reset(text, text) to service_role;

-- BDM editing: 30 days after onboarding, and again whenever admin unlocks the
-- shop (shops.bdm_edit_until, set only by admin). Covers shop details, location,
-- items, KYC documents and (through /api/agent) the owner's password.
alter table public.shops add column if not exists bdm_edit_until timestamptz;
create or replace function public.sales_can_edit(sid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and public.my_role() = 'sales'
     and exists (select 1 from public.sales_staff t where t.id = auth.uid() and t.active)
     and exists (select 1 from public.shops s where s.id = sid and s.onboarded_by = auth.uid()
                 and (s.created_at > now() - interval '30 days' or s.bdm_edit_until > now()))
$$;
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
    new.bdm_edit_until  := old.bdm_edit_until;
    if new.kyc_status not in ('not_submitted','submitted') then
      new.kyc_status := old.kyc_status;
    end if;
  end if;
  return new;
end $$;
-- Rider identity: a live selfie + driving licence + ID proof before approval.
-- Files are private in kyc-docs (rider's own folder; rider + admin can open them).
alter table public.delivery_partners add column if not exists selfie_path text;
alter table public.delivery_partners add column if not exists kyc_docs jsonb not null default '[]'::jsonb;

-- ---------------------------------------------------------------------
-- PICKUP PIN + SHOP SELF-DELIVERY
-- (a) Pickup PIN: the shop owner tells the rider a 4-digit code at handover;
--     the rider can mark "picked up" only with it.
alter table public.order_pins add column if not exists pickup_pin text;
alter table public.order_pins add column if not exists pickup_wrong int not null default 0;
update public.order_pins p set pickup_pin = (1000 + floor(random() * 9000))::int::text
 where p.pickup_pin is null and exists (select 1 from public.orders o where o.id = p.order_id and o.status in ('placed','accepted','packed'));
create or replace function public.make_order_pin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.order_pins (order_id, pin, pickup_pin)
  values (new.id, (1000 + floor(random() * 9000))::int::text, (1000 + floor(random() * 9000))::int::text)
  on conflict (order_id) do nothing;
  return new;
end $$;

-- (b) Self-delivery: per order, or the whole day for a shop.
alter table public.orders add column if not exists self_delivery boolean not null default false;
alter table public.shops add column if not exists self_delivery_until timestamptz;
create or replace function public.shop_self_delivers(sid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.shops s where s.id = sid and s.self_delivery_until > now())
$$;

-- shop owner (or admin) reads the pickup PIN of their order
create or replace function public.pickup_pin_for(p_order uuid) returns text
language sql stable security definer set search_path = public as $$
  select p.pickup_pin from public.order_pins p join public.orders o on o.id = p.order_id
   where p.order_id = p_order
     and (public.is_admin() or exists (select 1 from public.shops s where s.id = o.shop_id and s.owner_id = auth.uid()))
$$;
revoke execute on function public.pickup_pin_for(uuid) from public, anon;
grant execute on function public.pickup_pin_for(uuid) to authenticated;

-- rider marks picked up with the shop's PIN
create or replace function public.pickup_with_pin(p_order uuid, p_pin text) returns text
language plpgsql security definer set search_path = public as $$
declare o public.orders; pr public.order_pins;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null then raise exception 'Order not found'; end if;
  if o.delivery_partner_id is distinct from auth.uid() and not public.is_admin() then raise exception 'Not your order'; end if;
  if o.status in ('picked_up','out_for_delivery','delivered') then return 'already'; end if;
  if o.status not in ('accepted','packed') then raise exception 'This order cannot be picked up now'; end if;
  select * into pr from public.order_pins where order_id = p_order for update;
  if pr.pickup_pin is not null then
    if pr.pickup_wrong >= 5 then raise exception 'Too many wrong PINs. Ask the shop to call Mee Bazar.'; end if;
    if trim(coalesce(p_pin, '')) <> pr.pickup_pin then
      update public.order_pins set pickup_wrong = pickup_wrong + 1 where order_id = p_order;
      return 'wrong:' || (4 - pr.pickup_wrong);
    end if;
  end if;
  perform set_config('app.pickup_ok', p_order::text, true);
  update public.orders set status = 'picked_up' where id = p_order;
  perform set_config('app.pickup_ok', '', true);
  return 'ok';
end $$;
revoke execute on function public.pickup_with_pin(uuid, text) from public, anon;
grant execute on function public.pickup_with_pin(uuid, text) to authenticated;

-- deliver with the customer PIN: the rider, or the shop owner on a self-delivery
-- (no rider). The shop keeps the delivery fee it delivered itself.
create or replace function public.deliver_with_pin(p_order uuid, p_pin text, p_fee text default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  o public.orders;
  pr public.order_pins;
  by_shop boolean;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null then raise exception 'Order not found'; end if;
  by_shop := o.delivery_partner_id is null and exists (select 1 from public.shops s where s.id = o.shop_id and s.owner_id = auth.uid());
  if o.delivery_partner_id is distinct from auth.uid() and not by_shop and not public.is_admin() then raise exception 'Not your order'; end if;
  if o.status = 'delivered' then return 'already'; end if;
  if o.status not in ('picked_up','out_for_delivery') then raise exception 'Start the delivery first'; end if;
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
    fee_status = case when by_shop and o.fee_status = 'due' then 'to_shop'
                      when o.fee_status = 'due' and p_fee = 'upi' then 'upi_claimed'
                      when o.fee_status = 'due' and p_fee = 'cash' then 'cash_with_rider'
                      else o.fee_status end
  where id = p_order;
  perform set_config('app.pin_ok', '', true);
  return 'ok';
end $$;

-- new orders of a shop that delivers itself today skip the riders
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
    new.self_delivery := false;
  end if;
  if public.shop_self_delivers(new.shop_id) then new.self_delivery := true; end if;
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
  pickup_ok boolean := coalesce(current_setting('app.pickup_ok', true), '') = old.id::text;
  needs_pin boolean := exists (select 1 from public.order_pins p where p.order_id = old.id);
  needs_pickup boolean := exists (select 1 from public.order_pins p where p.order_id = old.id and p.pickup_pin is not null);
  active_n int;
begin
  if public.is_trusted() then
    null; -- admin / server may change anything
  else
    new.items := old.items; new.item_total := old.item_total;
    new.delivery_fee := old.delivery_fee; new.discount := old.discount;
    new.total := old.total; new.customer_id := old.customer_id;
    new.shop_id := old.shop_id; new.promo_code := old.promo_code;
    new.fee_received_at := old.fee_received_at;
    if not pin_ok then new.fee_status := old.fee_status; end if;
    if not is_owner then
      new.payment_status := old.payment_status;
      new.razorpay_payment_id := old.razorpay_payment_id;
      new.self_delivery := old.self_delivery;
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
      -- a shop can take over delivery only while no rider has the order
      if new.self_delivery and not old.self_delivery and old.delivery_partner_id is not null then
        new.self_delivery := false;
      end if;
      if new.status = 'delivered' and old.status <> 'delivered' and needs_pin and not pin_ok then
        raise exception 'Finish the delivery with the customer''s 4-digit PIN';
      end if;
    elsif public.my_role() = 'delivery' then
      if old.delivery_partner_id is null and new.delivery_partner_id = auth.uid()
         and old.status in ('accepted','packed') then
        if old.self_delivery or public.shop_self_delivers(old.shop_id) then
          raise exception 'The shop is delivering this order itself';
        end if;
        -- Batching: max 5 orders at once; extra orders must be from today (IST).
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
        if new.status = 'picked_up' and old.status in ('accepted','packed') and needs_pickup and not pickup_ok then
          raise exception 'Ask the shop for the 4-digit pickup PIN';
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

-- riders don't see orders the shop delivers itself
drop policy if exists orders_read on public.orders;
create policy orders_read on public.orders for select using (
  public.can_see_order(orders.*) or (delivery_partner_id is null and status in ('accepted','packed') and not self_delivery
    and not public.shop_self_delivers(shop_id) and public.is_available_partner()));
drop policy if exists orders_update on public.orders;
create policy orders_update on public.orders for update using (
  public.can_see_order(orders.*) or (delivery_partner_id is null and status in ('accepted','packed') and not self_delivery
    and not public.shop_self_delivers(shop_id) and public.is_available_partner()));

-- Pickup PIN (shop -> rider) removed: riders mark "picked up" with one tap again.
-- (pickup_pin stays empty, so guard_order_update no longer asks for it.)
create or replace function public.make_order_pin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.order_pins (order_id, pin)
  values (new.id, (1000 + floor(random() * 9000))::int::text)
  on conflict (order_id) do nothing;
  return new;
end $$;
update public.order_pins set pickup_pin = null where pickup_pin is not null;
-- Rider can't continue (bike problem, shop closed, customer not reachable…):
-- before pickup the order goes back to other riders; after pickup it is cancelled with the reason.
create or replace function public.rider_drop_order(p_order uuid, p_reason text)
returns text language plpgsql security definer set search_path = public as $$
declare o public.orders; why text := left(coalesce(nullif(trim(p_reason), ''), 'Technical problem'), 200);
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null then raise exception 'Order not found'; end if;
  if o.delivery_partner_id is distinct from auth.uid() then raise exception 'Not your order'; end if;
  perform set_config('mana.internal', 'on', true);
  if o.status in ('accepted','packed') then
    update public.orders set delivery_partner_id = null, rider_push_at = null,
      history = history || jsonb_build_array(jsonb_build_object('status', 'rider_left', 'at', now(), 'by', auth.uid(), 'reason', why))
    where id = p_order;
    perform set_config('mana.internal', '', true);
    return 'released';
  elsif o.status in ('picked_up','out_for_delivery') then
    update public.orders set status = 'cancelled', reject_reason = 'Cancelled by delivery partner: ' || why where id = p_order;
    perform set_config('mana.internal', '', true);
    return 'cancelled';
  end if;
  perform set_config('mana.internal', '', true);
  raise exception 'This order is already finished';
end $$;
revoke execute on function public.rider_drop_order(uuid, text) from public, anon;
grant execute on function public.rider_drop_order(uuid, text) to authenticated;

-- The app reads these with the other public shop columns.
grant select (bdm_edit_until, self_delivery_until) on public.shops to anon, authenticated;

-- ---------------------------------------------------------------------
-- ONE PHONE, MANY APPS + SHOP LOGIN ON MAX 3 PHONES (Dec 2026)
-- ---------------------------------------------------------------------
-- One phone can be customer + rider + shop owner: one push registration per (phone, login).
alter table public.push_subscriptions drop constraint if exists push_subscriptions_pkey;
alter table public.push_subscriptions add primary key (endpoint, user_id);

-- Shop owner login shared with workers: at most 3 phones at once (checked by the app at login).
-- A login counts as "active" if the app used it in the last 14 days.
create or replace function public.my_other_sessions() returns int
language sql stable security definer set search_path = public, auth as $$
  select count(*)::int from auth.sessions s
  where s.user_id = auth.uid()
    and s.id::text is distinct from (auth.jwt() ->> 'session_id')
    and (s.not_after is null or s.not_after > now())
    and coalesce(s.refreshed_at, s.updated_at, s.created_at) > now() - interval '14 days';
$$;
-- Owner settings: "log out every other phone" (e.g. a worker left).
create or replace function public.logout_other_sessions() returns int
language plpgsql security definer set search_path = public, auth as $$
declare n int;
begin
  if auth.uid() is null or (auth.jwt() ->> 'session_id') is null then raise exception 'Please log in again'; end if;
  delete from auth.sessions s where s.user_id = auth.uid() and s.id::text <> (auth.jwt() ->> 'session_id');
  get diagnostics n = row_count;
  return n;
end $$;
-- 4th phone logging in: log out only the least recently used other phone(s), keeping 2 others.
create or replace function public.make_room_for_this_phone(p_keep int default 2) returns int
language plpgsql security definer set search_path = public, auth as $$
declare n int;
begin
  if auth.uid() is null or (auth.jwt() ->> 'session_id') is null then raise exception 'Please log in again'; end if;
  delete from auth.sessions s where s.id in (
    select x.id from auth.sessions x
    where x.user_id = auth.uid() and x.id::text <> (auth.jwt() ->> 'session_id')
    order by coalesce(x.refreshed_at, x.updated_at, x.created_at) desc
    offset greatest(p_keep, 0));
  get diagnostics n = row_count;
  return n;
end $$;
-- Is this phone's login still valid? (false after it was logged out from another phone)
create or replace function public.my_session_alive() returns boolean
language sql stable security definer set search_path = public, auth as $$
  select (auth.jwt() ->> 'session_id') is null
      or exists (select 1 from auth.sessions s where s.id::text = (auth.jwt() ->> 'session_id'));
$$;
revoke execute on function public.my_other_sessions(), public.logout_other_sessions(), public.my_session_alive(), public.make_room_for_this_phone(int) from public, anon;
grant execute on function public.my_other_sessions(), public.logout_other_sessions(), public.my_session_alive(), public.make_room_for_this_phone(int) to authenticated;

-- ---------------------------------------------------------------------
-- SPEED: profiles visibility worked out once per request (was 3.5 s per load)
-- ---------------------------------------------------------------------
create or replace function public.visible_profile_ids() returns setof uuid
language sql stable security definer set search_path = public as $f$
  select auth.uid()
  union
  select x.pid from public.orders o
    left join public.shops s on s.id = o.shop_id
    cross join lateral (values (o.customer_id), (o.delivery_partner_id), (s.owner_id)) x(pid)
  where x.pid is not null
    and (o.customer_id = auth.uid() or o.delivery_partner_id = auth.uid() or s.owner_id = auth.uid())
$f$;
revoke execute on function public.visible_profile_ids() from public, anon;
grant execute on function public.visible_profile_ids() to authenticated;
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select
  using ((select public.is_admin()) or id in (select public.visible_profile_ids()));
drop policy if exists profiles_partner_read on public.profiles;
create policy profiles_partner_read on public.profiles for select
  using ((select public.is_area_partner()) and public.partner_sees_profile(id));

-- ---------------------------------------------------------------------
-- RIDER PAY BY DISTANCE (Dec 2026): ₹ per km shop -> customer, with a minimum.
-- The customer's delivery fee is unchanged; only the rider's earning is per km.
-- ---------------------------------------------------------------------
alter table public.settings add column if not exists rider_pay_per_km numeric(10,2) not null default 10;
alter table public.settings add column if not exists rider_pay_min    numeric(10,2) not null default 10;
alter table public.orders add column if not exists rider_km  numeric(6,2);
alter table public.orders add column if not exists rider_pay numeric(10,2);
create or replace function public.km_between(a_lat double precision, a_lng double precision, b_lat double precision, b_lng double precision)
returns numeric language sql immutable as $$
  select case when a_lat is null or a_lng is null or b_lat is null or b_lng is null then null else
    round((12742 * asin(sqrt(
      power(sin(radians(b_lat - a_lat) / 2), 2) +
      cos(radians(a_lat)) * cos(radians(b_lat)) * power(sin(radians(b_lng - a_lng) / 2), 2))))::numeric, 2) end
$$;
create or replace function public.rider_pay_for(p_shop uuid, p_lat double precision, p_lng double precision, out km numeric, out pay numeric)
language plpgsql stable security definer set search_path = public as $$
declare s public.shops; cfg public.settings;
begin
  select * into s from public.shops where id = p_shop;
  select * into cfg from public.settings where id = 1;
  km := public.km_between(s.lat, s.lng, p_lat, p_lng);
  pay := greatest(coalesce(cfg.rider_pay_min, 10), round(coalesce(km, 0) * coalesce(cfg.rider_pay_per_km, 10)));
end $$;
create or replace function public.set_rider_pay() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if tg_op = 'INSERT' or new.lat is distinct from old.lat or new.lng is distinct from old.lng then
    if tg_op = 'UPDATE' and not public.is_trusted() then
      new.rider_km := old.rider_km; new.rider_pay := old.rider_pay; return new;
    end if;
    select * into r from public.rider_pay_for(new.shop_id, new.lat, new.lng);
    new.rider_km := r.km; new.rider_pay := r.pay;
  elsif not public.is_trusted() then
    new.rider_km := old.rider_km; new.rider_pay := old.rider_pay;
  end if;
  return new;
end $$;
drop trigger if exists set_rider_pay on public.orders;
create trigger set_rider_pay before insert or update on public.orders
  for each row execute function public.set_rider_pay();

-- Rider pay v2 (Dec 2026): base ₹25 for the first 2 km, then ₹8 per extra km.
alter table public.settings add column if not exists rider_base_km numeric(5,2) not null default 2;
alter table public.settings alter column rider_pay_min set default 25;
alter table public.settings alter column rider_pay_per_km set default 8;
create or replace function public.rider_pay_for(p_shop uuid, p_lat double precision, p_lng double precision, out km numeric, out pay numeric)
language plpgsql stable security definer set search_path = public as $$
declare s public.shops; cfg public.settings;
begin
  select * into s from public.shops where id = p_shop;
  select * into cfg from public.settings where id = 1;
  km := public.km_between(s.lat, s.lng, p_lat, p_lng);
  pay := round(coalesce(cfg.rider_pay_min, 25)
               + greatest(coalesce(km, 0) - coalesce(cfg.rider_base_km, 2), 0) * coalesce(cfg.rider_pay_per_km, 8));
end $$;

-- ---------------------------------------------------------------------
-- PAY ON DELIVERY, 2 PAYMENTS + RIDER PAY HOLD + MAX DISTANCE (Dec 2026)
-- items -> shop's UPI (shop taps Received), delivery fee -> Mee Bazar UPI.
-- Rider pay held rider_hold_days, then admin pays and marks it.
-- ---------------------------------------------------------------------
alter table public.orders add column if not exists items_pay text
  check (items_pay is null or items_pay in ('upi_claimed','cash','confirmed','not_received'));
alter table public.orders add column if not exists items_pay_at timestamptz;
alter table public.orders add column if not exists items_push_at timestamptz;
alter table public.orders add column if not exists rider_paid_at timestamptz;
alter table public.orders add column if not exists rider_payout_ref text;
alter table public.delivery_partners add column if not exists upi_id text;
alter table public.settings add column if not exists max_delivery_km numeric(6,2) not null default 8;
alter table public.settings add column if not exists rider_hold_days int not null default 3;

create or replace function public.guard_payment_fields() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_trusted() then
    new.items_pay := old.items_pay; new.items_pay_at := old.items_pay_at; new.items_push_at := old.items_push_at;
    new.rider_paid_at := old.rider_paid_at; new.rider_payout_ref := old.rider_payout_ref;
  end if;
  return new;
end $$;
drop trigger if exists guard_payment_fields on public.orders;
create trigger guard_payment_fields before update on public.orders for each row execute function public.guard_payment_fields();

create or replace function public.check_delivery_distance() returns trigger
language plpgsql security definer set search_path = public as $$
declare lim numeric;
begin
  select max_delivery_km into lim from public.settings where id = 1;
  if coalesce(lim, 0) > 0 and new.rider_km is not null and new.rider_km > lim then
    raise exception 'ఈ షాప్ మీ అడ్రస్ నుండి % km దూరం. % km లోపు షాప్‌ల నుండి మాత్రమే ఆర్డర్ చేయొచ్చు.', round(new.rider_km, 1), trim_scale(lim);
  end if;
  return new;
end $$;
drop trigger if exists t_check_delivery_distance on public.orders;
create trigger t_check_delivery_distance before insert on public.orders for each row execute function public.check_delivery_distance();

create or replace function public.set_items_payment(p_order uuid, p_via text) returns text
language plpgsql security definer set search_path = public as $$
declare o public.orders; is_shop boolean;
begin
  if p_via not in ('upi_claimed','cash') then raise exception 'bad value'; end if;
  select * into o from public.orders where id = p_order for update;
  if o.id is null then raise exception 'Order not found'; end if;
  is_shop := exists (select 1 from public.shops s where s.id = o.shop_id and s.owner_id = auth.uid());
  if not (o.delivery_partner_id = auth.uid() or is_shop or public.is_admin() or (o.customer_id = auth.uid() and p_via = 'upi_claimed')) then
    raise exception 'Not your order';
  end if;
  if o.payment_method <> 'cod' then return 'not_cod'; end if;
  if o.items_pay = 'confirmed' then return 'already'; end if;
  perform set_config('mana.internal', 'on', true);
  update public.orders set items_pay = p_via, items_pay_at = now(),
    payment_status = case when p_via = 'cash' and o.status = 'delivered' then 'paid' else payment_status end
  where id = p_order;
  perform set_config('mana.internal', '', true);
  return 'ok';
end $$;
create or replace function public.shop_confirm_items(p_order uuid, p_ok boolean) returns text
language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null then raise exception 'Order not found'; end if;
  if not exists (select 1 from public.shops s where s.id = o.shop_id and s.owner_id = auth.uid()) and not public.is_admin() then
    raise exception 'Not your order';
  end if;
  perform set_config('mana.internal', 'on', true);
  update public.orders set items_pay = case when p_ok then 'confirmed' else 'not_received' end, items_pay_at = now(),
    payment_status = case when p_ok then 'paid' else payment_status end
  where id = p_order;
  perform set_config('mana.internal', '', true);
  return 'ok';
end $$;
create or replace function public.customer_paid_fee(p_order uuid) returns text
language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null or o.customer_id is distinct from auth.uid() then raise exception 'Not your order'; end if;
  if o.fee_status <> 'due' then return 'already'; end if;
  perform set_config('mana.internal', 'on', true);
  update public.orders set fee_status = 'upi_claimed' where id = p_order;
  perform set_config('mana.internal', '', true);
  return 'ok';
end $$;
create or replace function public.admin_mark_rider_paid(p_orders uuid[], p_ref text default null) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_admin() then raise exception 'Admin only'; end if;
  perform set_config('mana.internal', 'on', true);
  update public.orders set rider_paid_at = now(), rider_payout_ref = nullif(trim(p_ref), '')
   where id = any(p_orders) and status = 'delivered' and delivery_partner_id is not null and rider_paid_at is null;
  get diagnostics n = row_count;
  perform set_config('mana.internal', '', true);
  return n;
end $$;
revoke execute on function public.set_items_payment(uuid,text), public.shop_confirm_items(uuid,boolean),
  public.customer_paid_fee(uuid), public.admin_mark_rider_paid(uuid[],text) from public, anon;
grant execute on function public.set_items_payment(uuid,text), public.shop_confirm_items(uuid,boolean),
  public.customer_paid_fee(uuid), public.admin_mark_rider_paid(uuid[],text) to authenticated;

-- ---------------------------------------------------------------------
-- SHOP TIMINGS: on / off and open / close time for each day, and a break.
-- { days: [sun..sat: ["07:00","21:00"] or null], breakFrom, breakTo }
-- null = only the owner's ON/OFF switch counts. Same rules as src/hours.js.
-- ---------------------------------------------------------------------
alter table public.shops add column if not exists hours jsonb;
create or replace function public.shop_hours_valid(h jsonb) returns boolean
language plpgsql immutable set search_path = public as $$
declare d jsonb; re text := '^([01][0-9]|2[0-3]):[0-5][0-9]$';
begin
  if h is null then return true; end if;
  if jsonb_typeof(h) <> 'object' or jsonb_typeof(h->'days') is distinct from 'array' then return false; end if;
  if jsonb_array_length(h->'days') <> 7 then return false; end if;
  for d in select * from jsonb_array_elements(h->'days') loop
    if jsonb_typeof(d) = 'null' then continue; end if;
    if jsonb_typeof(d) <> 'array' or coalesce(d->>0, '') !~ re or coalesce(d->>1, '') !~ re then return false; end if;
  end loop;
  return coalesce(h->>'breakFrom', '00:00') ~ re and coalesce(h->>'breakTo', '00:00') ~ re;
end $$;
alter table public.shops drop constraint if exists shops_hours_check;
alter table public.shops add constraint shops_hours_check check (public.shop_hours_valid(hours));

create or replace function public.shop_hours_open(h jsonb, at timestamptz default now()) returns boolean
language plpgsql stable set search_path = public as $$
declare
  l timestamp := at at time zone 'Asia/Kolkata';
  t text := to_char(l, 'HH24:MI');
  d int := extract(dow from l)::int;
  a jsonb := h->'days'->d;              -- today
  b jsonb := h->'days'->((d + 6) % 7);  -- yesterday (a shift past midnight)
  bf text := h->>'breakFrom';
  bt text := h->>'breakTo';
  ok boolean;
begin
  if h is null or h->'days' is null then return true; end if;
  ok := coalesce(case when a->>0 = a->>1 then true
                      when a->>0 < a->>1 then t >= a->>0 and t < a->>1
                      else t >= a->>0 end, false)
     or coalesce(b->>0 > b->>1 and t < b->>1, false);
  if not ok then return false; end if;
  if bf < bt and t >= bf and t < bt then return false; end if;
  if bf > bt and (t >= bf or t < bt) then return false; end if;
  return true;
end $$;

-- No new orders outside the timings (place_order already checks the switch).
create or replace function public.check_shop_hours() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.shop_hours_open((select hours from public.shops where id = new.shop_id)) then
    raise exception 'ఈ షాప్ ఇప్పుడు మూసి ఉంది. షాప్ టైమింగ్స్‌లో ఆర్డర్ చేయండి. (Shop is closed right now)';
  end if;
  return new;
end $$;
drop trigger if exists t_check_shop_hours on public.orders;
create trigger t_check_shop_hours before insert on public.orders for each row execute function public.check_shop_hours();

grant select (hours) on public.shops to anon, authenticated;

-- ---------------------------------------------------------------------
-- SHOP PAYMENT QR: the text inside the shop's own UPI QR sticker (scanned or
-- uploaded by the owner, BDM or admin). Run BEFORE the app version that reads it.
-- ---------------------------------------------------------------------
alter table public.shops add column if not exists upi_qr text;
alter table public.shops drop constraint if exists shops_upi_qr_ok;
alter table public.shops add constraint shops_upi_qr_ok check (upi_qr is null or (length(upi_qr) <= 1000 and upi_qr ~* '^(upi://pay|000201)'));
grant select (upi_qr), update (upi_qr), insert (upi_qr) on public.shops to authenticated;
grant select (upi_qr) on public.shops to anon;

-- ---------------------------------------------------------------------
-- DELIVERY FEE BY DISTANCE: settings.delivery_fee covers the first
-- delivery_base_km; each km after that adds delivery_per_km. Free delivery
-- (free_delivery_above) only inside delivery_base_km. Same straight-line km
-- as rider pay. cartTotals in src/store.js shows the same number.
-- Run BEFORE the app version that sends p_shown_fee.
-- ---------------------------------------------------------------------
alter table public.settings add column if not exists delivery_base_km numeric(5,2) not null default 2;
alter table public.settings add column if not exists delivery_per_km numeric(10,2) not null default 8;

create or replace function public.delivery_fee_for(p_shop uuid, p_item_total numeric, p_lat double precision, p_lng double precision)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare s public.shops; cfg public.settings; extra numeric;
begin
  select * into s from public.shops where id = p_shop;
  select * into cfg from public.settings where id = 1;
  -- unknown location counts as inside the base distance (as rider pay does)
  extra := greatest(coalesce(public.km_between(s.lat, s.lng, p_lat, p_lng), 0) - cfg.delivery_base_km, 0);
  if extra = 0 and p_item_total >= cfg.free_delivery_above then return 0; end if;
  return case when extra = 0 then cfg.delivery_fee else round(cfg.delivery_fee + extra * cfg.delivery_per_km) end;
end $$;
revoke execute on function public.delivery_fee_for(uuid, numeric, double precision, double precision) from public, anon, authenticated;

drop function if exists public.place_order(uuid, jsonb, text, double precision, double precision, text, text, text, boolean, text);
create or replace function public.place_order(
  p_shop_id uuid,
  p_items jsonb,              -- [{"product_id": "...", "qty": 2}, ...]
  p_address text,
  p_lat double precision,
  p_lng double precision,
  p_payment_method text,
  p_note text default null,
  p_promo_code text default null,
  p_allow_substitutes boolean default true,
  p_prescription_path text default null,
  p_shown_fee numeric default null   -- delivery fee the customer saw in the cart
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
      'qty', (line->>'qty')::int, 'unit', prod.unit, 'emoji', prod.emoji, 'rx', prod.rx_required));
    item_total := item_total + prod.price * (line->>'qty')::int;
  end loop;
  if jsonb_array_length(lines) = 0 then raise exception 'Cart is empty'; end if;
  if item_total < shop.min_order then raise exception 'Minimum order is ₹%', shop.min_order; end if;

  select * into cfg from public.settings where id = 1;
  if p_shown_fee is null then
    -- Old app versions show only the flat fee, so they are charged what they show.
    fee := case when item_total >= cfg.free_delivery_above then 0 else cfg.delivery_fee end;
  else
    fee := public.delivery_fee_for(p_shop_id, item_total, p_lat, p_lng);
    if fee <> p_shown_fee then
      raise exception 'Delivery fee for this address is ₹%. Please check the new total and order again.', fee;
    end if;
  end if;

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
                             promo_code, total, payment_method, address, lat, lng, note, allow_substitutes,
                             prescription_path)
  values (auth.uid(), p_shop_id, lines, item_total, fee, disc,
          promo.code, item_total + fee - disc, p_payment_method, p_address, p_lat, p_lng, p_note, p_allow_substitutes,
          nullif(trim(p_prescription_path), ''))
  returning * into result;
  return result;
end $$;
revoke execute on function public.place_order(uuid, jsonb, text, double precision, double precision, text, text, text, boolean, text, numeric) from public, anon;
grant execute on function public.place_order(uuid, jsonb, text, double precision, double precision, text, text, text, boolean, text, numeric) to authenticated;
notify pgrst, 'reload schema';

-- ---------------------------------------------------------------------
-- SAVED ADDRESSES: a customer keeps up to 4 (Home, Work, Other), each with its
-- own map point. Only the customer can read them; shops and riders see just the
-- address on the order. Run BEFORE the app version that uses them.
-- ---------------------------------------------------------------------
create table if not exists public.customer_addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  kind text not null default 'home' check (kind in ('home','work','other')),
  name text check (length(name) <= 40),
  address text not null check (length(trim(address)) between 5 and 400),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  place text check (length(place) <= 160),
  receiver_name text check (length(receiver_name) <= 60),
  receiver_phone text check (receiver_phone ~ '^[6-9][0-9]{9}$'),
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists customer_addresses_user on public.customer_addresses (user_id);
alter table public.customer_addresses enable row level security;
revoke all on public.customer_addresses from anon, authenticated;
grant select, insert, update, delete on public.customer_addresses to authenticated;
drop policy if exists customer_addresses_own on public.customer_addresses;
create policy customer_addresses_own on public.customer_addresses for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create or replace function public.customer_address_rules() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtext('addr' || new.user_id::text));
    if (select count(*) from public.customer_addresses where user_id = new.user_id) >= 4 then
      raise exception 'You can save up to 4 addresses. Delete one first.';
    end if;
    if not exists (select 1 from public.customer_addresses where user_id = new.user_id) then new.is_default := true; end if;
  else
    new.user_id := old.user_id;
  end if;
  if new.is_default then
    update public.customer_addresses set is_default = false where user_id = new.user_id and id <> new.id and is_default;
  end if;
  return new;
end $$;
drop trigger if exists customer_address_rules on public.customer_addresses;
create trigger customer_address_rules before insert or update on public.customer_addresses
  for each row execute function public.customer_address_rules();
notify pgrst, 'reload schema';

-- ---------------------------------------------------------------------
-- APP ERROR LOG: phones report crashes, freezes and failed loads (no names,
-- numbers or addresses). Read by the admin and the daily health check.
-- ---------------------------------------------------------------------
create table if not exists public.app_errors (
  id bigint generated always as identity primary key, at timestamptz not null default now(),
  kind text not null, message text not null, page text, role text, version text, device text
);
create index if not exists app_errors_at on public.app_errors (at desc);
alter table public.app_errors enable row level security;
revoke all on public.app_errors from anon, authenticated;
grant select on public.app_errors to authenticated;
drop policy if exists app_errors_admin on public.app_errors;
create policy app_errors_admin on public.app_errors for select to authenticated using ((select public.is_admin()));
create or replace function public.log_app_error(p_kind text, p_message text, p_page text default null, p_role text default null, p_version text default null, p_device text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_kind not in ('crash','error','freeze','load') then return; end if;
  if (select count(*) from public.app_errors where at > now() - interval '1 minute') >= 60 then return; end if;
  insert into public.app_errors (kind, message, page, role, version, device)
  values (p_kind, left(regexp_replace(coalesce(p_message, ''), '[0-9]{7,}', '#', 'g'), 600), left(split_part(coalesce(p_page, ''), '?', 1), 60), left(p_role, 20), left(p_version, 12), left(p_device, 160));
  if random() < 0.02 then delete from public.app_errors where at < now() - interval '30 days'; end if;
end $$;
revoke execute on function public.log_app_error(text, text, text, text, text, text) from public;
grant execute on function public.log_app_error(text, text, text, text, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- SHOP WALLET: Mee Bazar's commission is never taken out of the customer's
-- payment (that goes straight to the shop). Each delivered order writes one
-- line in wallet_entries. settings.wallet_enabled = false: the commission is only
-- written down (state 'free'), no shop owes anything. true: it is taken from
-- the shop's balance, which may go below zero (= due). A shop stops getting
-- orders only when the due reaches wallet_due_limit, or wallet_due_days pass
-- with Rs 100 or more due. Run BEFORE the app version that reads it.
-- ---------------------------------------------------------------------
alter table public.settings add column if not exists wallet_enabled boolean not null default false;
alter table public.settings add column if not exists wallet_free_days int not null default 30 check (wallet_free_days between 0 and 365);
alter table public.settings add column if not exists wallet_due_limit numeric(10,2) not null default 1000 check (wallet_due_limit >= 0);
alter table public.settings add column if not exists wallet_due_days int not null default 14 check (wallet_due_days between 0 and 365);
-- From this time the shop gets no new orders (may be in the future). null = no limit.
alter table public.shops add column if not exists orders_pause_at timestamptz;
grant select (orders_pause_at) on public.shops to anon, authenticated;

create table if not exists public.shop_wallets (
  shop_id uuid primary key references public.shops(id) on delete cascade,
  commission_percent numeric(5,2) check (commission_percent between 0 and 50), -- null = settings.commission_percent
  asked_percent numeric(5,2) check (asked_percent between 0 and 50),           -- what the owner told the BDM
  asked_by uuid references public.profiles(id) on delete set null,
  asked_at timestamptz,
  balance numeric(12,2) not null default 0,
  due_since timestamptz -- since when Rs 100 or more is due (a payment restarts it)
);
create table if not exists public.wallet_entries (
  id bigint generated always as identity primary key,
  shop_id uuid not null references public.shops(id) on delete cascade,
  kind text not null check (kind in ('commission','recharge','adjust')),
  amount numeric(12,2) not null default 0,     -- change to the balance
  order_id uuid unique references public.orders(id) on delete set null,
  base numeric(12,2), percent numeric(5,2), commission numeric(12,2),
  state text check (state in ('free','charged','online')), -- online = already kept from an online payment
  note text check (length(note) <= 200),
  created_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists wallet_entries_shop on public.wallet_entries (shop_id, created_at desc);
create table if not exists public.wallet_recharges (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  amount numeric(10,2) not null check (amount between 10 and 50000),
  ref text check (length(ref) <= 60),
  status text not null default 'pending' check (status in ('pending','confirmed','rejected')),
  created_by uuid, created_at timestamptz not null default now(), decided_at timestamptz
);
create index if not exists wallet_recharges_shop on public.wallet_recharges (shop_id, created_at desc);

alter table public.shop_wallets enable row level security;
alter table public.wallet_entries enable row level security;
alter table public.wallet_recharges enable row level security;
revoke all on public.shop_wallets, public.wallet_entries, public.wallet_recharges from anon, authenticated;
grant select on public.shop_wallets, public.wallet_entries, public.wallet_recharges to authenticated; -- written only by the functions below
create or replace function public.owns_shop(sid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.shops s where s.id = sid and s.owner_id = auth.uid())
$$;
revoke execute on function public.owns_shop(uuid) from public, anon;
grant execute on function public.owns_shop(uuid) to authenticated;
drop policy if exists shop_wallets_read on public.shop_wallets;
create policy shop_wallets_read on public.shop_wallets for select to authenticated using ((select public.is_admin()) or public.owns_shop(shop_id));
drop policy if exists wallet_entries_read on public.wallet_entries;
create policy wallet_entries_read on public.wallet_entries for select to authenticated using ((select public.is_admin()) or public.owns_shop(shop_id));
drop policy if exists wallet_recharges_read on public.wallet_recharges;
create policy wallet_recharges_read on public.wallet_recharges for select to authenticated using ((select public.is_admin()) or public.owns_shop(shop_id));

-- Only the wallet functions may change when a shop is paused (not the owner, not the app).
create or replace function public.protect_shop_pause() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('mana.wallet', true), '') <> 'on' then
    new.orders_pause_at := case when tg_op = 'INSERT' then null else old.orders_pause_at end;
  end if;
  return new;
end $$;
drop trigger if exists protect_shop_pause on public.shops;
create trigger protect_shop_pause before insert or update on public.shops for each row execute function public.protect_shop_pause();

-- Balance = sum of the lines. Also works out from when the shop is paused.
create or replace function public.wallet_recompute(p_shop uuid, p_paid boolean default false) returns numeric
language plpgsql security definer set search_path = public as $$
declare cfg public.settings; w public.shop_wallets; bal numeric; since timestamptz; was timestamptz; pause timestamptz;
begin
  insert into public.shop_wallets (shop_id) values (p_shop) on conflict do nothing;
  select * into w from public.shop_wallets where shop_id = p_shop for update;
  select * into cfg from public.settings where id = 1;
  select coalesce(sum(amount), 0) into bal from public.wallet_entries where shop_id = p_shop;
  since := case when bal > -100 then null when p_paid then now() else coalesce(w.due_since, now()) end;
  update public.shop_wallets set balance = bal, due_since = since where shop_id = p_shop;
  select orders_pause_at into was from public.shops where id = p_shop;
  if cfg.wallet_enabled then
    if cfg.wallet_due_limit > 0 and bal <= -cfg.wallet_due_limit then pause := least(coalesce(was, now()), now());
    elsif cfg.wallet_due_days > 0 and since is not null then pause := since + make_interval(days => cfg.wallet_due_days);
    end if;
  end if;
  if pause is distinct from was then
    perform set_config('mana.wallet', 'on', true);
    update public.shops set orders_pause_at = pause where id = p_shop;
    perform set_config('mana.wallet', '', true);
  end if;
  return bal;
end $$;
revoke execute on function public.wallet_recompute(uuid, boolean) from public, anon, authenticated;

create or replace function public.wallet_settings_changed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not old.wallet_enabled and new.wallet_enabled then -- the days start counting when it is switched on
    update public.shop_wallets set due_since = now() where due_since is not null;
  end if;
  perform public.wallet_recompute(shop_id) from public.shop_wallets;
  return null;
end $$;
drop trigger if exists wallet_settings_changed on public.settings;
create trigger wallet_settings_changed after update of wallet_enabled, wallet_due_limit, wallet_due_days on public.settings
  for each row when (old.wallet_enabled is distinct from new.wallet_enabled or old.wallet_due_limit is distinct from new.wallet_due_limit or old.wallet_due_days is distinct from new.wallet_due_days)
  execute function public.wallet_settings_changed();

-- One commission line per delivered order.
create or replace function public.wallet_order_line(o public.orders, p_at timestamptz default now()) returns void
language plpgsql security definer set search_path = public as $$
declare cfg public.settings; pct numeric; com numeric; st text; opened timestamptz;
begin
  perform public.wallet_recompute(o.shop_id); -- makes the wallet row and locks it
  select * into cfg from public.settings where id = 1;
  select coalesce(w.commission_percent, cfg.commission_percent) into pct from public.shop_wallets w where w.shop_id = o.shop_id;
  select created_at into opened from public.shops where id = o.shop_id;
  com := round(o.item_total * pct / 100, 2);
  st := case when o.payment_method = 'razorpay' and o.payment_status = 'paid' then 'online'
             when cfg.wallet_enabled and opened + make_interval(days => cfg.wallet_free_days) <= now() then 'charged'
             else 'free' end;
  insert into public.wallet_entries (shop_id, kind, amount, order_id, base, percent, commission, state, created_at)
  values (o.shop_id, 'commission', case when st = 'charged' then -com else 0 end, o.id, o.item_total, pct, com, st, p_at)
  on conflict (order_id) do nothing;
  perform public.wallet_recompute(o.shop_id);
end $$;
revoke execute on function public.wallet_order_line(public.orders, timestamptz) from public, anon, authenticated;

create or replace function public.wallet_on_delivery() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'delivered' and old.status <> 'delivered' then
    perform public.wallet_order_line(new);
  elsif old.status = 'delivered' and new.status <> 'delivered' then -- admin undid the delivery
    delete from public.wallet_entries where order_id = new.id;
    perform public.wallet_recompute(new.shop_id);
  end if;
  return null;
exception when others then -- a wallet problem must never stop a delivery
  insert into public.app_errors (kind, message, page) values ('error', left('wallet: ' || new.code || ' ' || sqlerrm, 600), 'wallet');
  return null;
end $$;
drop trigger if exists wallet_on_delivery on public.orders;
create trigger wallet_on_delivery after update of status on public.orders
  for each row when (old.status is distinct from new.status) execute function public.wallet_on_delivery();

create or replace function public.check_shop_paused() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.shops where id = new.shop_id and orders_pause_at <= now()) then
    raise exception 'ఈ షాప్ ఇప్పుడు ఆర్డర్లు తీసుకోవడం లేదు. (Shop is closed right now)';
  end if;
  return new;
end $$;
drop trigger if exists t_check_shop_paused on public.orders;
create trigger t_check_shop_paused before insert on public.orders for each row execute function public.check_shop_paused();

-- Owner: "I paid Mee Bazar's UPI". The balance changes only when admin confirms it.
create or replace function public.wallet_request_recharge(p_shop uuid, p_amount numeric, p_ref text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare r uuid;
begin
  if not public.owns_shop(p_shop) then raise exception 'Not your shop'; end if;
  if p_amount is null or p_amount < 10 or p_amount > 50000 then raise exception 'Amount ₹10 nunchi ₹50,000 varaku undali'; end if;
  perform public.wallet_recompute(p_shop); -- locks this wallet, so two taps wait for each other
  if (select count(*) from public.wallet_recharges where shop_id = p_shop and status = 'pending') >= 3 then
    raise exception 'Inka 3 recharges check avutunnayi. Avi confirm ayyaka malli cheyandi.';
  end if;
  insert into public.wallet_recharges (shop_id, amount, ref, created_by)
  values (p_shop, round(p_amount, 2), nullif(left(trim(p_ref), 60), ''), auth.uid()) returning id into r;
  return r;
end $$;
create or replace function public.admin_wallet_decide(p_id uuid, p_ok boolean) returns text
language plpgsql security definer set search_path = public as $$
declare r public.wallet_recharges;
begin
  if not public.is_admin() then raise exception 'Admin only'; end if;
  update public.wallet_recharges set status = case when p_ok then 'confirmed' else 'rejected' end, decided_at = now()
   where id = p_id and status = 'pending' returning * into r;
  if r.id is null then return 'already'; end if;
  if p_ok then
    insert into public.wallet_entries (shop_id, kind, amount, note, created_by)
    values (r.shop_id, 'recharge', r.amount, r.ref, auth.uid());
    perform public.wallet_recompute(r.shop_id, true);
  end if;
  return 'ok';
end $$;
-- Admin: money received by hand (+) or a correction (+ / -).
create or replace function public.admin_wallet_add(p_shop uuid, p_amount numeric, p_note text default null) returns numeric
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admin only'; end if;
  if coalesce(p_amount, 0) = 0 or abs(p_amount) > 50000 then raise exception 'Enter an amount up to ₹50,000'; end if;
  insert into public.wallet_entries (shop_id, kind, amount, note, created_by)
  values (p_shop, 'adjust', round(p_amount, 2), nullif(left(trim(p_note), 200), ''), auth.uid());
  return public.wallet_recompute(p_shop, p_amount > 0);
end $$;
-- Admin: this shop's own commission %. null = the common % from Settings. New orders only.
create or replace function public.admin_set_commission(p_shop uuid, p_percent numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admin only'; end if;
  if p_percent < 0 or p_percent > 50 then raise exception 'Commission 0 to 50%%'; end if;
  insert into public.shop_wallets (shop_id, commission_percent) values (p_shop, p_percent)
  on conflict (shop_id) do update set commission_percent = excluded.commission_percent, asked_percent = null, asked_by = null, asked_at = null;
end $$;
-- BDM: note the % the owner agreed to (p_percent null = only read). Admin decides.
create or replace function public.sales_commission(p_shop uuid, p_percent numeric default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare w public.shop_wallets;
begin
  if not public.sales_can_edit(p_shop) then raise exception 'Not your shop'; end if;
  if p_percent is not null then
    if p_percent < 0 or p_percent > 50 then raise exception 'Commission 0 to 50%%'; end if;
    insert into public.shop_wallets (shop_id, asked_percent, asked_by, asked_at) values (p_shop, p_percent, auth.uid(), now())
    on conflict (shop_id) do update set asked_percent = excluded.asked_percent, asked_by = excluded.asked_by, asked_at = excluded.asked_at;
  end if;
  select * into w from public.shop_wallets where shop_id = p_shop;
  return jsonb_build_object('percent', coalesce(w.commission_percent, (select commission_percent from public.settings where id = 1)), 'asked', w.asked_percent);
end $$;
revoke execute on function public.wallet_request_recharge(uuid,numeric,text), public.admin_wallet_decide(uuid,boolean),
  public.admin_wallet_add(uuid,numeric,text), public.admin_set_commission(uuid,numeric), public.sales_commission(uuid,numeric) from public, anon;
grant execute on function public.wallet_request_recharge(uuid,numeric,text), public.admin_wallet_decide(uuid,boolean),
  public.admin_wallet_add(uuid,numeric,text), public.admin_set_commission(uuid,numeric), public.sales_commission(uuid,numeric) to authenticated;
revoke execute on function public.protect_shop_pause(), public.wallet_settings_changed(), public.wallet_on_delivery(), public.check_shop_paused() from public, anon, authenticated;

-- Orders delivered before the wallet existed: written down, never charged.
do $$ declare o public.orders; begin
  for o in select x.* from public.orders x where x.status = 'delivered' and not exists (select 1 from public.wallet_entries e where e.order_id = x.id) loop
    if (select wallet_enabled from public.settings where id = 1) then exit; end if;
    perform public.wallet_order_line(o, coalesce(o.delivered_at, o.created_at));
  end loop;
end $$;
notify pgrst, 'reload schema';

-- ---------------------------------------------------------------------
-- COMMISSION IS AGREED SHOP BY SHOP: a shop whose % nobody has set yet is never charged
-- (settings.commission_percent is then only an estimate for admin).
-- settings.wallet_bdm_sets = true: the BDM sets the agreed % directly; false: admin confirms it.
-- RECEIVED BY HAND: an owner may send an order's commission while nothing is taken from the
-- wallet. Admin marks that line 'received' with the amount that came; the owner sees "Clear".
-- ---------------------------------------------------------------------
alter table public.settings add column if not exists wallet_bdm_sets boolean not null default false;
alter table public.wallet_entries drop constraint if exists wallet_entries_state_check;
alter table public.wallet_entries add constraint wallet_entries_state_check check (state in ('free','charged','online','received'));
create or replace function public.admin_commission_received(p_entry bigint, p_ok boolean default true, p_amount numeric default null) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admin only'; end if;
  if p_amount <= 0 or p_amount > 50000 then raise exception 'Enter an amount up to ₹50,000'; end if;
  update public.wallet_entries
     set state = case when p_ok then 'received' else 'free' end,
         commission = case when p_ok then coalesce(round(p_amount, 2), commission) else round(base * percent / 100, 2) end,
         note = case when p_ok then to_char(now() at time zone 'Asia/Kolkata', 'DD Mon') end
   where id = p_entry and kind = 'commission' and state = case when p_ok then 'free' else 'received' end;
  return case when found then 'ok' else 'already' end;
end $$;
revoke execute on function public.admin_commission_received(bigint, boolean, numeric) from public, anon;
grant execute on function public.admin_commission_received(bigint, boolean, numeric) to authenticated;
create or replace function public.wallet_order_line(o public.orders, p_at timestamptz default now()) returns void
language plpgsql security definer set search_path = public as $$
declare cfg public.settings; pct numeric; agreed boolean; com numeric; st text; opened timestamptz;
begin
  perform public.wallet_recompute(o.shop_id); -- makes the wallet row and locks it
  select * into cfg from public.settings where id = 1;
  select coalesce(w.commission_percent, cfg.commission_percent), w.commission_percent is not null into pct, agreed from public.shop_wallets w where w.shop_id = o.shop_id;
  select created_at into opened from public.shops where id = o.shop_id;
  com := round(o.item_total * pct / 100, 2);
  st := case when o.payment_method = 'razorpay' and o.payment_status = 'paid' then 'online'
             when cfg.wallet_enabled and agreed and opened + make_interval(days => cfg.wallet_free_days) <= now() then 'charged'
             else 'free' end;
  insert into public.wallet_entries (shop_id, kind, amount, order_id, base, percent, commission, state, created_at)
  values (o.shop_id, 'commission', case when st = 'charged' then -com else 0 end, o.id, o.item_total, pct, com, st, p_at)
  on conflict (order_id) do nothing;
  perform public.wallet_recompute(o.shop_id);
end $$;
create or replace function public.sales_commission(p_shop uuid, p_percent numeric default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare w public.shop_wallets; direct boolean := (select wallet_bdm_sets from public.settings where id = 1);
begin
  if not public.sales_can_edit(p_shop) then raise exception 'Not your shop'; end if;
  if p_percent is not null then
    if p_percent < 0 or p_percent > 50 then raise exception 'Commission 0 to 50%%'; end if;
    insert into public.shop_wallets (shop_id, asked_percent, asked_by, asked_at) values (p_shop, p_percent, auth.uid(), now())
    on conflict (shop_id) do update set asked_percent = excluded.asked_percent, asked_by = excluded.asked_by, asked_at = excluded.asked_at;
    if direct then update public.shop_wallets set commission_percent = p_percent, asked_percent = null where shop_id = p_shop; end if;
  end if;
  select * into w from public.shop_wallets where shop_id = p_shop;
  return jsonb_build_object('percent', w.commission_percent, 'asked', w.asked_percent, 'direct', direct);
end $$;
notify pgrst, 'reload schema';

-- ---------------------------------------------------------------------
-- STAFF PHOTOS FEED THE MASTER CATALOG: a photo taken in one shop is used by every next shop.
-- 1. Any shop product saved with our own photo fills the same-named master item that has none
--    (loose goods only: elsewhere one brand's pack must not stand for every brand).
-- 2. From the catalog picker, staff (BDM / admin) may replace an internet (Wikimedia) photo by a real one.
-- 3. Items the catalog does not have wait for admin: admin_photo_suggestions().
-- ---------------------------------------------------------------------
create or replace function public.is_own_photo(u text) returns boolean language sql immutable set search_path = public as $$
  select coalesce(u ~ '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/product-images/', false)
$$;
create or replace function public.product_photo_to_master() returns trigger
language plpgsql security definer set search_path = public as $$
declare u text := coalesce(new.images[1], new.image_url); cat text;
begin
  if not public.is_own_photo(u) or coalesce(new.barcode, '') <> '' then return null; end if;
  select category_id into cat from public.shops where id = new.shop_id and not coalesce(is_sample, false);
  if cat is null or cat not in ('fruits','meat','nursery','aquarium','sweets','bakery') then return null; end if;
  update public.master_products set image_url = u
   where category_id = cat and lower(name) = lower(btrim(new.name)) and image_url is null and barcode is null;
  return null;
exception when others then return null; -- a photo must never stop a product from being saved
end $$;
drop trigger if exists product_photo_to_master on public.products;
create trigger product_photo_to_master after insert or update of images, image_url, name on public.products
  for each row execute function public.product_photo_to_master();

drop function if exists public.master_offer_photo(uuid, text);
create or replace function public.master_offer_photo(p_master uuid, p_url text, p_real boolean default false)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if public.my_role() not in ('owner','admin','sales') or not public.is_own_photo(p_url) then return false; end if;
  update public.master_products set image_url = p_url
   where id = p_master and (image_url is null
     or (p_real and public.my_role() in ('admin','sales') and image_url ~ '^https://[a-z]+\.wikimedia\.org/'));
  get diagnostics n = row_count;
  return n > 0;
end $$;
revoke execute on function public.master_offer_photo(uuid, text, boolean) from public, anon;
grant execute on function public.master_offer_photo(uuid, text, boolean) to authenticated;

create table if not exists public.master_skips (
  category_id text not null references public.categories(id) on delete cascade, name_key text not null,
  created_at timestamptz not null default now(), primary key (category_id, name_key)
);
alter table public.master_skips enable row level security;
revoke all on public.master_skips from anon, authenticated;
grant select, insert, delete on public.master_skips to authenticated;
drop policy if exists master_skips_admin on public.master_skips;
create policy master_skips_admin on public.master_skips for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create or replace function public.admin_photo_suggestions()
returns table (category_id text, name text, unit text, price numeric, emoji text, type text, image text, shop text)
language sql stable security definer set search_path = public as $$
  select distinct on (s.category_id, lower(btrim(p.name))) s.category_id, btrim(p.name), p.unit, p.price, p.emoji, p.product_type, coalesce(p.images[1], p.image_url), s.name
  from public.products p join public.shops s on s.id = p.shop_id
  where (select public.is_admin()) and s.status = 'approved' and not coalesce(s.is_sample, false)
    and public.is_own_photo(coalesce(p.images[1], p.image_url)) and coalesce(p.barcode, '') = ''
    and not exists (select 1 from public.master_products m where m.category_id = s.category_id and lower(m.name) = lower(btrim(p.name)))
    and not exists (select 1 from public.master_skips k where k.category_id = s.category_id and k.name_key = lower(btrim(p.name)))
  order by s.category_id, lower(btrim(p.name)), p.updated_at desc
  limit 300
$$;
revoke execute on function public.admin_photo_suggestions(), public.product_photo_to_master() from public, anon;
grant execute on function public.admin_photo_suggestions() to authenticated;
revoke execute on function public.product_photo_to_master() from authenticated;

-- Photos taken before this existed.
with own as (
  select distinct on (s.category_id, lower(btrim(p.name))) s.category_id, lower(btrim(p.name)) k, coalesce(p.images[1], p.image_url) u
  from public.products p join public.shops s on s.id = p.shop_id
  where public.is_own_photo(coalesce(p.images[1], p.image_url)) and coalesce(p.barcode, '') = '' and not coalesce(s.is_sample, false)
    and s.category_id in ('fruits','meat','nursery','aquarium','sweets','bakery')
  order by 1, 2, p.updated_at desc
)
update public.master_products m set image_url = own.u from own
 where m.category_id = own.category_id and lower(m.name) = own.k and m.image_url is null and m.barcode is null;
notify pgrst, 'reload schema';
