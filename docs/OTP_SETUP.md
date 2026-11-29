# Forgot password (SMS OTP) — Firebase setup

User password marchipothe, login screen lo **Forgot password?** → mobile number →
SMS lo 6-digit OTP → kotha password. Admin avasaram ledu.

Code + database ready. Meeru ee setup okkasari cheyyali (~20 min).
Setup ayye varaku, "Forgot password?" paata laaga WhatsApp support ki veltundi.

**Cost:** Roju first 10 SMS free. Tarvata India ki okko SMS ~$0.07 (~₹6).
Forgot password apudapudu matrame vastundi, kabatti chala takkuva kharchu.

---

## Step 1 — Firebase project create cheyyandi

1. Browser lo **https://console.firebase.google.com** open cheyyandi (mee Gmail tho login).
2. **Create a project** (leda "Add project") click cheyyandi.
3. Name: `Mee Bazar` → **Continue**.
4. "Google Analytics" adigite **OFF** chesi → **Create project** → ready ayyaka **Continue**.

## Step 2 — Phone login ON cheyyandi

1. Left side menu lo **Build → Authentication** click → **Get started**.
2. Paina **Sign-in method** tab → **Phone** click → **Enable** switch ON → **Save**.
3. Ade Phone page lo **Phone numbers for testing** open chesi, test kosam oka number add cheyyandi:
   - Phone: `+91 9999999999`  Code: `123456` → **Add** → **Save**.
   (Ee number ki real SMS raadu, dabbulu padavu — testing ki matrame.)

## Step 3 — Mee website ni allow cheyyandi

1. Authentication lo paina **Settings** tab → left lo **Authorized domains**.
2. **Add domain** click chesi, okkokkati add cheyyandi:
   - `meebazar.shop`
   - `www.meebazar.shop`
   - mee Vercel address (udaharanaki `mana-bazar.vercel.app` — Vercel lo mee project page paina kanipistundi)
   (`localhost` already untundi — Android app ki adi kavali, delete cheyyakandi.)
3. Ade Settings tab lo **SMS region policy** → **Allow** select chesi **India** matrame add → **Save**.
   (Vere deshala nunchi SMS fraud aagipotundi.)

## Step 4 — Blaze plan (card add cheyyali)

SMS pampadaniki Google card adugutundi.

1. Firebase page left kinda **Spark** (No-cost) ani untundi → **Upgrade** click.
2. **Blaze (Pay as you go)** select → billing account create chesi card details ivvandi.
3. **Budget alert** adigite `500` (₹) pettandi — anta kharchu ayithe meeku email vastundi.

## Step 5 — Keys copy cheyyandi

1. Left paina ⚙️ (gear) → **Project settings**.
2. Kinda **Your apps** lo `</>` (Web) icon click.
3. Nickname: `Mee Bazar Web` → **Register app** ("Firebase Hosting" tick cheyyakandi).
4. Code box lo `firebaseConfig` kanipistundi. Andulo ee 4 values copy chesi pettukondi:
   `apiKey`, `authDomain`, `projectId`, `appId`.

## Step 6 — Vercel lo pettandi

1. **https://vercel.com** → mee `mana-bazar` project → **Settings** → **Environment Variables**.
2. Ee 5 variables add cheyyandi (Name → Value → **Save**):

| Name | Value |
|---|---|
| `VITE_FIREBASE_API_KEY` | apiKey |
| `VITE_FIREBASE_AUTH_DOMAIN` | authDomain |
| `VITE_FIREBASE_PROJECT_ID` | projectId |
| `VITE_FIREBASE_APP_ID` | appId |
| `FIREBASE_API_KEY` | apiKey (same value malli) |

3. `SUPABASE_SERVICE_ROLE_KEY` already undo ledo chudandi (Razorpay kosam add chesi untaru).
   Lekapothe: Supabase → Project Settings → API Keys → **service_role** key copy chesi add cheyyandi.
   ⚠️ Ee key secret — evvariki pampakandi, code lo pettakandi.
4. **Deployments** tab → latest deployment pakkana **⋯** → **Redeploy**.

## Step 7 — Test cheyyandi

1. Website lo Login page → **Forgot password?**
2. Mobile: `9999999999` (Step 2 test number) → **Send OTP** → OTP: `123456`.
   (Ee test number tho account lekapothe "No account registered" ani vastundi — adi correct.)
3. Tarvata mee real number tho try cheyyandi — SMS vastundi.

Android app (Play Store) ki: website update ayithe app lo kuda pani chestundi.
