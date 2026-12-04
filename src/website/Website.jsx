// Home page for visitors (meebazar.shop when not logged in, opened in a
// browser). The real content is plain HTML/CSS in website.html / website.css,
// so text and styles are easy to change. "Order now" goes to /login.
import { useEffect, useRef } from 'react'
import html from './website.html?raw'
import { initWebsite } from './init.js'
import './website.css'

export default function Website() {
  const ref = useRef(null)
  useEffect(() => {
    const prevTitle = document.title
    document.title = 'Mee Bazar – Your local shops, delivered home | Hyderabad'
    const stop = initWebsite(ref.current)
    return () => { stop(); document.title = prevTitle }
  }, [])
  return <div className="site" ref={ref} dangerouslySetInnerHTML={{ __html: html }} />
}
