import { useStore, logout, refresh, staffAsCustomer, setViewAs } from './store'
import Auth, { roleFromPath, ROLE_PATHS, tidyRolePath } from './pages/Auth'
import Customer from './pages/Customer'
import Owner from './pages/Owner'
import Admin from './pages/Admin'
import Delivery from './pages/Delivery'
import AreaPartner from './pages/AreaPartner'
import Sales from './pages/Sales'
import Legal, { legalSlugFromPath } from './pages/Legal'
import { InstallBanner, isStandalone } from './install'
import { Suspense, lazy, useEffect, useState } from 'react'
import { Logo } from './christmas'
import { ShareApp } from './share'
import { InstallPopup } from './installPopup'
import { Caption } from './caption'
import { CropHost } from './crop'

// The website (home page with menu, shops, contact…) is only for visitors:
// opened in a browser at meebazar.shop, not logged in, not the installed app.
const Website = lazy(() => import('./website/Website.jsx'))
function showWebsite() {
  // meebazar.shop/home always shows the website, even on a phone that is
  // logged in or has the app installed (Android opens meebazar.shop links
  // from WhatsApp inside the installed app). Share this link for the site.
  if (window.location.pathname.replace(/\/+$/, '').toLowerCase() === '/home') return true
  if (window.location.pathname !== '/' || isStandalone()) return false
  if (new URLSearchParams(window.location.search).has('source')) return false // opened from the installed app
  try {
    // A saved login on this phone -> go straight to the app.
    for (let i = 0; i < localStorage.length; i++) if (/^sb-.*-auth-token$/.test(localStorage.key(i))) return false
  } catch { /* private mode: show the website */ }
  return true
}

// Shown next to the name in the top bar, so staff know which login is open.
const STAFF_LABEL = { admin: 'Admin', owner: 'Shop Partner', delivery: 'Delivery', area_partner: 'Area Partner', sales: 'BDM' }

export default function App() {
  const legal = legalSlugFromPath(window.location.pathname)
  if (legal) return <Legal slug={legal} />
  if (showWebsite()) return <Suspense fallback={null}><Website /></Suspense>
  return <><MainApp /><InstallPopup /><CropHost /></>
}

// Start screen. On a very slow connection it offers a way out instead of waiting silently.
function Opening() {
  const [slow, setSlow] = useState(false)
  useEffect(() => { const t = setTimeout(() => setSlow(true), 10000); return () => clearTimeout(t) }, [])
  return (
    <div className="auth">
      <div className="auth-hero"><img className="logo-img-big" src="/logo.svg" alt="" /><h1>Mee Bazar</h1><p>Loading…</p></div>
      {slow && <div className="card auth-card center"><p>ఇంటర్నెట్ నెమ్మదిగా ఉంది. Slow internet, still trying…</p><button className="btn primary block" onClick={() => window.location.reload()}>Try again</button></div>}
    </div>
  )
}

function MainApp() {
  tidyRolePath()
  const { db, session, ready, loadFailed } = useStore()
  const user = db.users.find((u) => u.id === session.userId)

  // Still logged in, but no internet right now: don't look logged out.
  if (ready && session.userId && !user && loadFailed) {
    return (
      <div className="auth">
        <div className="auth-hero"><div className="logo-big">📶</div><h1>Mee Bazar</h1><p>ఇంటర్నెట్ కనెక్షన్ లేదు</p></div>
        <div className="card auth-card center">
          <h2>No internet connection</h2>
          <p>You are still logged in. Please check your internet and try again.</p>
          <button className="btn primary block" onClick={() => refresh()}>Try again</button>
        </div>
      </div>
    )
  }
  if (!ready || (session.userId && !user)) {
    return <Opening />
  }
  if (!user) return <Auth />
  // Logged in but opened another role's link (e.g. admin opening /delivery on
  // the same phone): ask instead of silently showing the other panel.
  const want = roleFromPath()
  const staff = user.role === 'sales' || user.role === 'area_partner'
  // BDM / Area Partner: their own link opens their panel, the customer link (after
  // a customer-screen login) the shopping app — same account, same mobile.
  const role = staff && want === 'customer' && staffAsCustomer(user) ? 'customer' : user.role
  if (role === 'customer' && staff) {
    return (
      <div className="app">
        <header className="topbar role-customer">
          <div className="brand">
            <Logo />
            <div><b>Mee Bazar <span className="te">మీ బజార్</span></b><small><Caption /></small></div>
          </div>
          <div className="topbar-right">
            <ShareApp />
            <button className="btn ghost sm" onClick={() => { setViewAs(null); window.location.href = ROLE_PATHS[user.role] }}>{user.role === 'sales' ? '🧑‍💼 BDM' : '🗺️ Area'}</button>
          </div>
        </header>
        <Customer user={user} />
      </div>
    )
  }
  if (want !== user.role && want !== 'customer') {
    return <WrongRole user={user} want={want} />
  }
  // Also /login (from the website's Order now) -> the clean app link after login.
  if ((want !== user.role || window.location.pathname === '/login') && window.location.pathname !== ROLE_PATHS[user.role]) {
    window.history.replaceState(null, '', ROLE_PATHS[user.role] + window.location.search)
  }

  return (
    <div className="app">
      <header className={'topbar role-' + user.role}>
        <div className="brand">
          <Logo role={user.role} />
          <div>
            <b>Mee Bazar <span className="te">{STAFF_LABEL[user.role] || 'మీ బజార్'}</span></b>
            <small><Caption /></small>
          </div>
        </div>
        <div className="topbar-right">
          <span className="hello">Hi, {user.name.split(' ')[0]}</span>
          {staff && <button className="btn ghost sm" onClick={() => { setViewAs('customer'); window.location.href = ROLE_PATHS.customer }}>🛒 Shop</button>}
          {user.role === 'customer' && <ShareApp />}
          {/* Customers log out from Profile. */}
          {user.role !== 'customer' && <button className="btn ghost sm" onClick={logout}>Logout</button>}
        </div>
      </header>
      <InstallBanner role={user.role} compact />
      {user.role === 'customer' && <Customer user={user} />}
      {user.role === 'owner' && <Owner user={user} />}
      {user.role === 'admin' && <Admin user={user} />}
      {user.role === 'delivery' && <Delivery user={user} />}
      {user.role === 'area_partner' && <AreaPartner user={user} />}
      {user.role === 'sales' && <Sales user={user} />}
    </div>
  )
}

const ROLE_NAME = { customer: 'Customer', owner: 'Shop Owner', delivery: 'Delivery Partner', admin: 'Admin', area_partner: 'Area Partner', sales: 'BDM' }
function WrongRole({ user, want }) {
  return (
    <div className="auth">
      <div className="auth-hero"><div className="logo-big">🔁</div><h1>Mee Bazar</h1></div>
      <div className="card auth-card center">
        <h2>You are logged in as {ROLE_NAME[user.role]}</h2>
        <p>This link is the <b>{ROLE_NAME[want]}</b> login. To use it, logout first and login with the {ROLE_NAME[want].toLowerCase()} account.</p>
        <button className="btn primary block" onClick={async () => { await logout(); window.location.reload() }}>Logout & open {ROLE_NAME[want]} login</button>
        <button className="btn block" style={{ marginTop: 8 }} onClick={() => { window.location.href = ROLE_PATHS[user.role] }}>Continue as {ROLE_NAME[user.role]}</button>
      </div>
    </div>
  )
}
