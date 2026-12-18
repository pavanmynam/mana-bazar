// Home page for visitors (meebazar.shop when not logged in, opened in a
// browser). The real content is plain HTML/CSS in website.html / website.css,
// so text and styles are easy to change. "Order now" goes to /login.
// The logo, the scrolling caption and the season look are the app's own parts, put into the
// data-slot="..." places of website.html, so the website and the app always look the same.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import html from './website.html?raw'
import { initWebsite } from './init.js'
import { Logo, isChristmas, ChristmasBanner, ChristmasFlakes, ChristmasSleigh } from '../christmas'
import { Caption } from '../caption'
import { Quiet } from '../guard'
import './website.css'

const CONTENT = { __html: html }

export default function Website() {
  const ref = useRef(null)
  const [slots, setSlots] = useState(null)
  useEffect(() => {
    const prevTitle = document.title
    document.title = 'Mee Bazar – Your local shops, delivered home | Hyderabad'
    const stop = initWebsite(ref.current)
    setSlots(Object.fromEntries([...ref.current.querySelectorAll('[data-slot]')].map((el) => [el.dataset.slot, el])))
    return () => { stop(); document.title = prevTitle }
  }, [])
  const xmas = isChristmas()
  return (
    <>
      <div className="site" ref={ref} dangerouslySetInnerHTML={CONTENT} />
      {slots && createPortal(<Logo />, slots.logo)}
      {slots && createPortal(<Caption />, slots.caption)}
      {slots && xmas && createPortal(<Quiet><ChristmasSleigh /></Quiet>, slots.hero)}
      {slots && xmas && createPortal(<Quiet><div className="ws-xmas"><ChristmasBanner /></div></Quiet>, slots.banner)}
      {xmas && <Quiet><ChristmasFlakes /></Quiet>}
    </>
  )
}
