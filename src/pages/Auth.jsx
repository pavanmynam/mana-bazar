import { useEffect, useState } from 'react'
import { CATEGORIES, login, registerCustomer, registerOwner, registerDelivery, createFirstAdmin, useStore, resetPasswordWithOtp, continueLoginHere, cancelPendingLogin, OWNER_MAX_PHONES } from '../store'
import { otpEnabled, prepareOtp, sendOtp, verifyOtp } from '../otp'
import { LegalLinks, BUSINESS } from './Legal'
import { InstallBanner, installRequested } from '../install'
import { Caption } from '../caption'
import { ROLE_LOGO } from '../christmas'

const ROLES = [
  { id: 'customer', label: 'Customer', icon: '🧑' },
  { id: 'owner', label: 'Shop Owner', icon: '🏪' },
  { id: 'delivery', label: 'Delivery Partner', icon: '🛵' },
  { id: 'admin', label: 'Admin', icon: '🛡️' },
  { id: 'area_partner', label: 'Area Partner', icon: '🗺️' },
  { id: 'sales', label: 'BDM', icon: '🧑‍💼' },
]

// Each kind of user has their own link (like Swiggy / Swiggy Partner / Swiggy Delivery):
//   /app       customers (/login too; / is the website)   /partner   shop owners
//   /delivery  riders         /admin     admin (not linked anywhere)
//   /area      Area Partners (partner admin for a district / area)
//   /bdm       Mee Bazar BDMs (salesmen; old link /sales still works) – onboard shops in person
export const ROLE_PATHS = { customer: '/app', owner: '/partner', delivery: '/delivery', admin: '/admin', area_partner: '/area', sales: '/bdm' }
export function roleFromPath(path = window.location.pathname) {
  // Forgive stray characters pasted or typed after the link,
  // e.g. "/admin**" or "/admin." still opens the admin login.
  let decoded = path
  try { decoded = decodeURIComponent(path) } catch { /* keep raw path */ }
  const p = decoded.toLowerCase().replace(/[^a-z]+$/, '')
  if (p === '/partner' || p === '/shop') return 'owner'
  if (p === '/delivery' || p === '/rider') return 'delivery'
  if (p === '/admin') return 'admin'
  if (p === '/area' || p === '/area-partner') return 'area_partner'
  if (p === '/bdm' || p === '/sales' || p === '/salesman') return 'sales'
  return 'customer'
}
// Show the clean link in the address bar: /admin** -> /admin,
// /shop -> /partner, /rider -> /delivery. One link per login type.
export function tidyRolePath() {
  const role = roleFromPath()
  const clean = ROLE_PATHS[role]
  if (role !== 'customer' && window.location.pathname !== clean) {
    window.history.replaceState(null, '', clean + window.location.search + window.location.hash)
  }
}
const HERO = {
  customer: ['🛍️', 'Mee Bazar'],
  owner: ['🏪', 'Mee Bazar Partner'],
  delivery: ['🛵', 'Mee Bazar Delivery'],
  admin: ['🛡️', 'Mee Bazar Admin'],
  area_partner: ['🗺️', 'Mee Bazar Area Partner'],
  sales: ['🧑‍💼', 'Mee Bazar BDM'],
}

export default function Auth() {
  const { adminExists } = useStore()
  const [busy, setBusy] = useState(false)
  const role = roleFromPath()
  const [mode, setMode] = useState('login')
  const [f, setF] = useState({ phone: '', password: '', password2: '', name: '', address: '', shopName: '', category: 'grocery', vehicleType: 'bike', vehicleNumber: '', license: '' })
  const [showPw, setShowPw] = useState(false)
  const [err, setErr] = useState('')
  const [phoneLimit, setPhoneLimit] = useState(0) // shop login already open on 3 phones
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const r = ROLES.find((x) => x.id === role)
  const adminSetup = role === 'admin' && !adminExists

  async function submit(e) {
    e.preventDefault()
    if (busy) return
    setErr('')
    setBusy(true)
    let msg
    try {
      if (adminSetup) msg = await createFirstAdmin({ username: f.phone, password: f.password })
      else if (mode === 'login') msg = await login(f.phone.trim(), f.password, role)
      else if (!f.name || !f.phone || !f.password) msg = 'Please fill all fields'
      else if (!/^[6-9]\d{9}$/.test(f.phone.trim())) msg = 'Enter a valid 10-digit mobile number'
      else if (f.password.length < 6) msg = 'Password must be at least 6 characters'
      else if (f.password !== f.password2) msg = 'Passwords do not match — please type the same password twice'
      else if (role === 'customer') msg = await registerCustomer(f)
      else if (role === 'delivery') msg = await registerDelivery(f)
      else if (!f.shopName || !f.address) msg = 'Please fill shop name and address'
      else msg = await registerOwner(f)
    } catch (ex) {
      msg = ex?.message || 'Network problem, please try again'
    }
    setBusy(false)
    if (msg && typeof msg === 'object' && msg.phoneLimit) return setPhoneLimit(msg.phoneLimit)
    if (msg) setErr(msg)
  }
  async function useHere() {
    setBusy(true)
    const m = await continueLoginHere()
    setBusy(false)
    if (m) { setPhoneLimit(0); setErr(m) }
  }
  async function notNow() {
    await cancelPendingLogin()
    setPhoneLimit(0)
  }

  if (phoneLimit) {
    return (
      <div className="auth">
        <div className={'auth-hero role-' + role}><div className="logo-big">📱</div><h1>{HERO[role][1]}</h1></div>
        <div className="card auth-card">
          <h2>ఇప్పటికే {OWNER_MAX_PHONES} ఫోన్లలో లాగిన్ ఉంది</h2>
          <p>ఒక షాప్ లాగిన్ ఒకేసారి <b>{OWNER_MAX_PHONES} ఫోన్లలో</b> మాత్రమే వాడొచ్చు (ఓనర్ + వర్కర్స్).</p>
          <p className="muted">ఈ ఫోన్‌లో లాగిన్ అవ్వాలంటే, చాలా రోజులుగా వాడని ఒక ఫోన్ ఆటోమేటిక్‌గా logout అవుతుంది.</p>
          <button className="btn primary block" disabled={busy} onClick={useHere}>{busy ? 'Please wait…' : '✅ పాత ఫోన్ logout చేసి, ఇక్కడ లాగిన్ అవ్వు'}</button>
          <button className="btn ghost block" disabled={busy} onClick={notNow} style={{ marginTop: 8 }}>వద్దు</button>
        </div>
      </div>
    )
  }

  if (mode === 'forgot') {
    return (
      <div className="auth">
        <div className={'auth-hero role-' + role}>
          <div className="logo-big">🔑</div>
          <h1>{HERO[role][1]}</h1>
          <p>పాస్‌వర్డ్ మర్చిపోయారా? OTP తో కొత్తది పెట్టుకోండి</p>
        </div>
        <ForgotPassword role={role} initialPhone={f.phone.trim()} onDone={(phone, next) => { setF({ ...f, phone, password: '' }); setMode(next || 'login'); setErr('') }} />
        <LegalLinks />
      </div>
    )
  }

  return (
    <div className="auth">
      <div className={'auth-hero role-' + role}>
        {role === 'customer' || ROLE_LOGO[role] ? <img className="logo-img-big" src={ROLE_LOGO[role] || '/logo.svg'} alt="" /> : <div className="logo-big">{HERO[role][0]}</div>}
        <h1>{HERO[role][1]}</h1>
        <p><Caption /></p>
        {role === 'customer' && <div className="hero-cats">{CATEGORIES.map((c) => <span key={c.id} title={c.name}>{c.icon}</span>)}</div>}
      </div>

      {installRequested && <InstallBanner role={role} />}
      <form className="card auth-card" onSubmit={submit}>
        <h2>
          {adminSetup ? 'Create Admin Account'
            : mode === 'login' ? (role === 'customer' ? 'Login' : `${r.label} Login`)
              : role === 'owner' ? 'Register your Shop' : role === 'delivery' ? 'Join Mee Bazar Delivery' : 'Create Account'}
        </h2>
        {adminSetup && (
          <p className="muted" style={{ marginTop: -4 }}>
            No admin account exists yet. Choose your own username and password — this becomes the only admin login.
          </p>
        )}

        {mode === 'register' && !adminSetup && (
          <label>Your Name<input value={f.name} onChange={set('name')} placeholder="Full name" /></label>
        )}
        <label>{role === 'admin' ? 'Username' : 'Mobile Number'}
          <input value={f.phone} onChange={set('phone')} placeholder={role === 'admin' ? 'choose a username' : '10-digit mobile'} inputMode={role === 'admin' ? 'text' : 'numeric'} />
        </label>
        <label>Password
          <span className="pw-row">
            <input type={showPw ? 'text' : 'password'} value={f.password} onChange={set('password')} placeholder={adminSetup || mode === 'register' ? 'min 6 characters' : 'Password'}
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'} />
            <button type="button" className="pw-eye" onClick={() => setShowPw(!showPw)} aria-label={showPw ? 'Hide password' : 'Show password'}>{showPw ? '🙈' : '👁️'}</button>
          </span>
        </label>
        {mode === 'register' && !adminSetup && (
          <>
            <label>Confirm Password<input type={showPw ? 'text' : 'password'} value={f.password2} onChange={set('password2')} placeholder="type the same password again" autoComplete="new-password" /></label>
            <small className="muted">🔐 Remember this password — you will use your mobile number + this password to login. Forgot it later? Tap "Forgot password?" on the login screen.</small>
          </>
        )}

        {mode === 'register' && role === 'owner' && (
          <>
            <label>Shop Name<input value={f.shopName} onChange={set('shopName')} placeholder="e.g. Sri Sai Kirana" /></label>
            <label>Shop Type
              <select value={f.category} onChange={set('category')}>
                {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
              </select>
            </label>
          </>
        )}
        {mode === 'register' && role === 'delivery' && (
          <>
            <label>Vehicle
              <select value={f.vehicleType} onChange={set('vehicleType')}>
                <option value="bike">🏍️ Bike / Scooter</option><option value="cycle">🚲 Cycle</option>
                <option value="ev">🛵 Electric scooter</option><option value="auto">🛺 Auto</option>
              </select>
            </label>
            <label>Vehicle number<input value={f.vehicleNumber} onChange={set('vehicleNumber')} placeholder="TS 08 AB 1234" /></label>
            <label>Driving licence number<input value={f.license} onChange={set('license')} placeholder="optional for cycle" /></label>
          </>
        )}
        {mode === 'register' && (
          <label>{role === 'owner' ? 'Shop Address' : role === 'delivery' ? 'Your Area / Address' : 'Delivery Address'}
            <textarea rows={2} value={f.address} onChange={set('address')} placeholder="Door no, street, area, city" />
          </label>
        )}

        {err && <div className="error">{err}</div>}
        <button className="btn primary block" disabled={busy}>
          {busy ? 'Please wait…' : adminSetup ? 'Create Admin Account' : mode === 'login' ? 'Login' : 'Register'}
        </button>

        {mode === 'login' && role === 'admin' && !adminSetup && otpEnabled && (
          <p className="switch" style={{ marginTop: 4 }}>
            <a onClick={() => { setMode('forgot'); setErr('') }}>Forgot password? (admin mobile OTP)</a>
            <small className="muted" style={{ display: 'block' }}>Mee Bazar admin numbers only. After reset, login with your mobile number as Username.</small>
          </p>
        )}
        {mode === 'login' && role !== 'admin' && (
          <p className="switch" style={{ marginTop: 4 }}>
            {otpEnabled ? (
              <a onClick={() => { setMode('forgot'); setErr('') }}>Forgot password?</a>
            ) : (
              <>
                <a href={supportLink(role, f.phone)} target="_blank" rel="noreferrer">Forgot password?</a>
                <small className="muted" style={{ display: 'block' }}>We'll reset it on WhatsApp and send you a new password.</small>
              </>
            )}
          </p>
        )}
        {role === 'sales' && (
          <p className="muted" style={{ fontSize: 13, textAlign: 'center' }}>
            Login with your Mee Bazar customer mobile number and password. New BDM? Create a customer account at meebazar.shop and ask Mee Bazar admin to make it a BDM.
          </p>
        )}
        {role === 'area_partner' && (
          <p className="muted" style={{ fontSize: 13, textAlign: 'center' }}>
            Login with your Mee Bazar customer mobile number and password. New partner? Create a customer account at meebazar.shop and ask Mee Bazar admin to make it an Area Partner.
          </p>
        )}
        {role !== 'admin' && role !== 'area_partner' && role !== 'sales' && (
          <p className="switch">
            {mode === 'login' ? 'New here? ' : 'Already registered? '}
            <a onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setErr('') }}>
              {mode === 'login' ? (role === 'owner' ? 'Register your shop' : role === 'delivery' ? 'Join as rider' : 'Create account') : 'Login'}
            </a>
          </p>
        )}
        {mode === 'register' && (
          <p className="muted" style={{ fontSize: 12, textAlign: 'center' }}>
            By registering you agree to our <a href="/terms">Terms</a> and <a href="/privacy">Privacy Policy</a>.
          </p>
        )}
      </form>
      {!installRequested && <InstallBanner role={role} />}
      {role === 'customer' && (
        <>
          <a className="partner-cta" href="/partner">🏪 Own a shop? <b>Sell on Mee Bazar →</b></a>
          <a className="partner-cta" href="/delivery">🛵 Have a bike? <b>Join as delivery rider →</b></a>
        </>
      )}
      {role !== 'customer' && <a className="partner-cta" href="/app">← Back to Mee Bazar shopping</a>}
      <LegalLinks />
    </div>
  )
}

function supportLink(role, phone) {
  const kind = role === 'owner' ? 'Shop owner' : role === 'delivery' ? 'Delivery partner' : role === 'area_partner' ? 'Area partner' : role === 'sales' ? 'BDM' : 'Customer'
  const text = `Hi Mee Bazar, I forgot my password. Please reset it.\nAccount type: ${kind}\nRegistered mobile: ${phone || ''}`
  return `https://wa.me/${BUSINESS.phoneRaw}?text=${encodeURIComponent(text)}`
}

// Forgot password: mobile number -> SMS OTP -> new password. No admin needed.
function ForgotPassword({ role, initialPhone, onDone }) {
  const [step, setStep] = useState('phone') // phone -> otp -> done
  const [phone, setPhone] = useState(/^[6-9]\d{9}$/.test(initialPhone) ? initialPhone : '')
  const [otp, setOtp] = useState('')
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [conf, setConf] = useState(null)
  const [token, setToken] = useState(null) // OTP proof, reused if only the password step fails
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [wait, setWait] = useState(0) // seconds until "Resend OTP"
  const [result, setResult] = useState(null) // { reset, missing } from the server

  useEffect(prepareOtp, [])
  useEffect(() => {
    if (wait <= 0) return
    const t = setTimeout(() => setWait(wait - 1), 1000)
    return () => clearTimeout(t)
  }, [wait])

  async function send(e) {
    e?.preventDefault()
    if (busy) return
    const p = phone.trim()
    if (!/^[6-9]\d{9}$/.test(p)) return setErr('Enter a valid 10-digit mobile number')
    setErr(''); setBusy(true)
    try {
      setConf(await sendOtp(p, 'otp-recaptcha'))
      setToken(null)
      setStep('otp'); setOtp(''); setWait(30)
    } catch (ex) { setErr(ex.message) }
    setBusy(false)
  }

  async function reset(e) {
    e.preventDefault()
    if (busy) return
    if (!/^\d{6}$/.test(otp.trim())) return setErr('Enter the 6-digit OTP from the SMS')
    if (pw.length < 6) return setErr('Password must be at least 6 characters')
    if (pw !== pw2) return setErr('Passwords do not match — please type the same password twice')
    setErr(''); setBusy(true)
    try {
      const idToken = token || await verifyOtp(conf, otp.trim())
      setToken(idToken)
      const res = await resetPasswordWithOtp({ idToken, role, password: pw })
      if (res.error) setErr(res.error)
      else { setResult(res); setStep('done') }
    } catch (ex) { setErr(ex.message) }
    setBusy(false)
  }

  if (step === 'done' && result?.missing) {
    // The number has no login of the type asked for, but has other logins: those got the new password.
    const LOGIN = { customer: { name: 'Customer', te: 'కస్టమర్', icon: '🛒' }, owner: { name: 'Shop owner', te: 'షాప్ ఓనర్', icon: '🏪' }, delivery: { name: 'Rider', te: 'రైడర్', icon: '🛵' } }
    const asked = LOGIN[result.missing === 'customer' ? 'customer' : result.missing]?.name || 'this'
    return (
      <div className="card auth-card center">
        <h2>✅ Password changed</h2>
        <p>This number <b>{phone}</b> has no <b>{asked}</b> account.<br />
          The new password is set for your {result.reset.map((x) => LOGIN[x]?.name).join(' & ')} login. Login there:</p>
        <p className="muted te" style={{ marginTop: -4 }}>ఈ నంబర్‌కి {LOGIN[result.missing]?.te} అకౌంట్ లేదు. మీ {result.reset.map((x) => LOGIN[x]?.te).join(', ')} లాగిన్‌కి కొత్త పాస్‌వర్డ్ సెట్ అయింది.</p>
        {result.reset.map((x) => (
          <a key={x} className="btn primary block" style={{ marginBottom: 8 }} href={ROLE_PATHS[x]}>{LOGIN[x]?.icon} Go to {LOGIN[x]?.name} Login</a>
        ))}
        {result.missing === 'customer' && (
          <button className="btn ghost block" onClick={() => onDone(phone, 'register')}>🛒 Create a Customer account with this number</button>
        )}
      </div>
    )
  }
  if (step === 'done') {
    return (
      <div className="card auth-card center">
        <h2>✅ Password changed</h2>
        <p>Now login with your mobile number <b>{phone}</b> and the new password.</p>
        <button className="btn primary block" onClick={() => onDone(phone)}>Go to Login</button>
      </div>
    )
  }

  return (
    <form className="card auth-card" onSubmit={step === 'phone' ? send : reset}>
      <h2>Forgot password</h2>
      {step === 'phone' ? (
        <>
          <p className="muted" style={{ marginTop: -4 }}>{role === 'admin' ? 'Enter your Mee Bazar admin mobile number. Only admin numbers get the OTP.' : 'Enter your registered mobile number. We will send a 6-digit OTP by SMS. The new password works for all your Mee Bazar logins with this number (customer, shop, rider, BDM).'}</p>
          <label>Mobile Number
            <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10-digit mobile" inputMode="numeric" autoComplete="tel" />
          </label>
        </>
      ) : (
        <>
          <p className="muted" style={{ marginTop: -4 }}>OTP sent to <b>+91 {phone}</b>. <a onClick={() => { setStep('phone'); setErr('') }}>Change number</a></p>
          <label>OTP
            <input value={otp} onChange={(e) => setOtp(e.target.value)} placeholder="6-digit OTP" inputMode="numeric" autoComplete="one-time-code" maxLength={6} />
          </label>
          <label>New Password
            <span className="pw-row">
              <input type={showPw ? 'text' : 'password'} value={pw} onChange={(e) => setPw(e.target.value)} placeholder="min 6 characters" autoComplete="new-password" />
              <button type="button" className="pw-eye" onClick={() => setShowPw(!showPw)} aria-label={showPw ? 'Hide password' : 'Show password'}>{showPw ? '🙈' : '👁️'}</button>
            </span>
          </label>
          <label>Confirm New Password
            <input type={showPw ? 'text' : 'password'} value={pw2} onChange={(e) => setPw2(e.target.value)} placeholder="type the same password again" autoComplete="new-password" />
          </label>
        </>
      )}

      {err && <div className="error">{err}</div>}
      <button className="btn primary block" disabled={busy}>
        {busy ? 'Please wait…' : step === 'phone' ? 'Send OTP' : 'Reset Password'}
      </button>
      {step === 'otp' && (
        <p className="switch" style={{ marginTop: 4 }}>
          {wait > 0 ? <span className="muted">Resend OTP in {wait}s</span> : <a onClick={() => send()}>{busy ? 'Sending…' : 'Resend OTP'}</a>}
          {wait <= 0 && <small className="muted te" style={{ display: 'block' }}>SMS రాలేదా? నంబర్ సరిగ్గా ఉందో, ఫోన్‌లో సిగ్నల్ ఉందో చూసి Resend OTP నొక్కండి.</small>}
        </p>
      )}
      <div id="otp-recaptcha" />
      <p className="switch">
        <a onClick={() => onDone(phone)}>← Back to Login</a>
      </p>
      <p className="muted" style={{ fontSize: 12, textAlign: 'center' }}>
        No SMS? <a href={supportLink(role, phone)} target="_blank" rel="noreferrer">Contact support on WhatsApp</a>
      </p>
    </form>
  )
}
