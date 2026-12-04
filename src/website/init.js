// Behaviour for the Mee Bazar website (website.html): 3D icons, the 3D shop
// street, card tilt, scroll animations, rotating headline words, menu.
// initWebsite(root) runs after the HTML is on the page and returns a cleanup.
export function initWebsite(root) {
  const timers = []
    // 3D icons: Microsoft Fluent Emoji 3D (MIT licence).
    const icon = (name) => {
      const file = name.toLowerCase().replace(/ /g, '_') + '_3d.png'
      return `https://cdn.jsdelivr.net/gh/microsoft/fluentui-emoji@main/assets/${encodeURIComponent(name)}/3D/${file}`
    }

    // Category tiles
    const CATS = [
      ['Shopping cart', 'Grocery', 'కిరాణా', '#fff3c4', '#ffe08a', '#e6b800'],
      ['Leafy green', 'Vegetables', 'కూరగాయలు', '#dcf7e3', '#a8e8bb', '#3aa361'],
      ['Glass of milk', 'Milk & Dairy', 'పాలు', '#e6f2ff', '#bcdcff', '#4b8fd6'],
      ['Pill', 'Medical', 'మందులు', '#ffe3e8', '#ffc0cb', '#d9506b'],
      ['Bread', 'Bakery', 'బేకరీ', '#fff0df', '#ffd3a3', '#d98a2b'],
      ['Red apple', 'Fruits', 'పండ్లు', '#ffe6e0', '#ffbfae', '#d9533a'],
      ['Poultry leg', 'Meat & Fish', 'మాంసం', '#fde8d9', '#f7c8a5', '#c0703a'],
      ['T-shirt', 'Clothes', 'బట్టలు', '#e3f0ff', '#b7d4ff', '#3d7be0'],
      ['Mobile phone', 'Mobiles', 'మొబైల్స్', '#ece9ff', '#cdc5ff', '#6a5ae0'],
      ['Paw prints', 'Pet supplies', 'పెట్స్', '#f3e9e1', '#e2cbb8', '#9a6b48'],
      ['Pencil', 'Stationery', 'స్టేషనరీ', '#fff7d6', '#ffe99a', '#d6b100'],
      ['Lotion bottle', 'Home care', 'ఇంటి సామాను', '#e1f7f6', '#aee8e4', '#2aa39a'],
    ]
    root.querySelector('#cats').innerHTML = CATS.map(([i, en, te, c1, c2, c3], k) =>
      `<div class="cat tilt reveal" style="--c1:${c1};--c2:${c2};--c3:${c3};--d:${-(k % 6) * .5}s;--rd:${(k % 6) * .06}s"><img class="i3d" data-i="${i}" alt="" /><b>${en}</b><small>${te}</small></div>`).join('')

    const AREAS = ['Bandlaguda', 'Nagole', 'Hayathnagar', 'Meerpet', 'Badangpet']
    root.querySelector('#areas').innerHTML = AREAS.map((a) => `<span><img class="i3d" data-i="Round pushpin" alt="" />${a}</span>`).join('') +
      '<span class="soon">Pedda Amberpet – soon</span><span class="soon">Abdullapurmet – soon</span>'

    // 3D shop street in the hero
    const GY = 70, stage = root.querySelector('#stage')
    const shops = [
      { x:-168, w:66, h:92, d:44, wall:'#4A39A3', roof:'#2C1F6E', a:['#FFC93C','#fff'], sign:'Mee Bazar', logo:true },
      { x:-96, w:52, h:66, d:40, wall:'#2f9e5b', a:['#e53935','#fff'], sign:'Kirana', i:'Shopping cart' },
      { x:-38, w:52, h:72, d:40, wall:'#1e88a8', a:['#fff','#43c6e8'], sign:'Medical', i:'Pill' },
      { x:20, w:52, h:62, d:40, wall:'#c2477a', a:['#ffd1e1','#fff'], sign:'Bakery', i:'Bread' },
      { x:78, w:52, h:58, d:40, wall:'#e07b1f', a:['#6BD49A','#fff'], sign:'Fresh', i:'Leafy green' },
    ]
    const box = ({ x, w, h, d, z = 0, wall, roof = '#55606e', inner = '' }) =>
      `<div class="box" style="left:${x}px;top:${GY - h}px;width:${w}px;height:${h}px;transform:translateZ(${z}px)">
        <div class="face front" style="width:${w}px;height:${h}px;transform:translateZ(${d}px);background:${wall}">${inner}</div>
        <div class="face top" style="width:${w}px;height:${d}px;background:${roof}"></div>
        <div class="face side" style="width:${d}px;height:${h}px;background:${wall}"></div>
        <div class="face side" style="left:${w}px;width:${d}px;height:${h}px;background:${wall}"></div></div>`
    stage.innerHTML = `<div class="ground"><div class="pave"></div><div class="road"><i></i></div></div>` +
      shops.map((s) => box({ ...s, inner: `<div class="awn" style="background:repeating-linear-gradient(90deg,${s.a[0]} 0 8px,${s.a[1]} 8px 16px)"></div><div class="sign">${s.sign}</div><div class="win">${s.logo ? '<img class="logo" src="/logo.png" alt="">' : `<img class="i3d" data-i="${s.i}" alt="">`}</div>` })).join('') +
      box({ x:140, w:34, h:44, d:34, z:8, wall:'#f4e3c3', roof:'#b5523b', inner:'<div class="door"></div>' }) +
      `<img class="i3d tree" data-i="Evergreen tree" style="left:-190px;top:${GY - 34}px;transform:translateZ(150px)" alt="">` +
      `<div class="rider"><img class="i3d" data-i="Motor scooter" alt=""><img class="i3d pk" data-i="Package" alt=""></div>`

    // Moving strip of 3D icons
    const STRIP = [['Shopping cart','Grocery'],['Tomato','Tomatoes'],['Glass of milk','Milk'],['Egg','Eggs'],['Bread','Bread'],['Pill','Medicines'],['Banana','Bananas'],['Carrot','Carrots'],['Shortcake','Cakes'],['Candy','Sweets'],['Cooking','Ready to cook'],['Sari','Sarees'],['Teddy bear','Toys'],['Cricket game','Sports'],['Light bulb','Electricals'],['Hammer and wrench','Hardware']]
    const pills = STRIP.map(([i, t]) => `<span class="pill"><img class="i3d" data-i="${i}" alt="" />${t}</span>`).join('')
    root.querySelector('#track').innerHTML = pills + pills

    // Load every 3D icon
    root.querySelectorAll('img[data-i]').forEach((img) => { img.src = icon(img.dataset.i); img.loading = 'lazy' })

    // Street tilts with the mouse / finger
    const scene = root.querySelector('#scene')
    scene.addEventListener('pointermove', (e) => {
      const r = scene.getBoundingClientRect(), px = (e.clientX - r.left) / r.width - .5, py = (e.clientY - r.top) / r.height - .5
      stage.style.transform = `rotateX(${-24 - py * 18}deg) rotateY(${-16 + px * 36}deg)`
    })
    scene.addEventListener('pointerleave', () => { stage.style.transform = '' })

    // Cards tilt in 3D under the mouse / finger
    root.querySelectorAll('.tilt').forEach((el) => {
      el.addEventListener('pointermove', (e) => {
        const r = el.getBoundingClientRect(), px = (e.clientX - r.left) / r.width - .5, py = (e.clientY - r.top) / r.height - .5
        el.style.transform = `perspective(700px) rotateX(${-py * 16}deg) rotateY(${px * 16}deg) translateY(-4px)`
      })
      el.addEventListener('pointerleave', () => { el.style.transform = '' })
    })

    // Sections slide in while scrolling
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target) } }), { threshold: .15 })
    root.querySelectorAll('.reveal').forEach((el) => io.observe(el))
    // Intro logo, then fade out
    timers.push(setTimeout(() => root.querySelector('#intro').classList.add('gone'), 700))

    // Rotating shop words in the headline
    const WORDS = ['kirana', 'medical shop', 'bakery', 'vegetable shop', 'sweet shop', 'pet shop']
    let wi = 0
    const rotTimer = setInterval(() => {
      wi = (wi + 1) % WORDS.length
      const old = root.querySelector('#rot'), n = old.cloneNode()
      n.textContent = WORDS[wi]; old.replaceWith(n)
    }, 2200)

    // Floating hero icons follow the mouse a little (parallax)
    const hero = root.querySelector('#home')
    hero.addEventListener('pointermove', (e) => {
      const px = e.clientX / innerWidth - .5, py = e.clientY / innerHeight - .5
      hero.querySelectorAll('.float').forEach((f) => { const d = +f.dataset.depth || 20; f.style.translate = `${-px * d}px ${-py * d}px` })
    })

    // Header shadow, active menu link, back-to-top button
    const header = root.querySelector('header'), toTop = root.querySelector('#toTop')
    const onScroll = () => { header.classList.toggle('scrolled', scrollY > 10); toTop.classList.toggle('show', scrollY > 700) }
    addEventListener('scroll', onScroll, { passive: true })
    toTop.onclick = () => scrollTo({ top: 0, behavior: 'smooth' })
    const links = [...root.querySelectorAll('.menu a[href^="#"]')]
    const spy = new IntersectionObserver((es) => es.forEach((e) => {
      if (e.isIntersecting) links.forEach((a) => a.classList.toggle('active', a.getAttribute('href') === '#' + e.target.id))
    }), { rootMargin: '-45% 0px -50% 0px' })
    root.querySelectorAll('#home, section[id]').forEach((sec) => spy.observe(sec))

  // Install guide: Android / iPhone tabs, copy-link buttons
  const tabs = [...root.querySelectorAll('.tabs button')]
  const showGuide = (b) => {
    tabs.forEach((x) => x.classList.toggle('on', x === b))
    root.querySelectorAll('[data-guide]').forEach((g) => g.classList.toggle('on', g.dataset.guide === b.dataset.tab))
    root.querySelectorAll('[data-guide-note]').forEach((g) => { g.style.display = g.dataset.guideNote === b.dataset.tab ? '' : 'none' })
    root.querySelectorAll('[data-guide].on .reveal').forEach((el) => el.classList.add('in'))
  }
  tabs.forEach((b) => b.addEventListener('click', () => showGuide(b)))
  const isIPhone = !/android/i.test(navigator.userAgent) && (/iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
  if (isIPhone) showGuide(root.querySelector('.tabs [data-tab="iphone"]'))
  root.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(b.dataset.copy)
      b.textContent = 'Copied ✓'
      timers.push(setTimeout(() => { b.textContent = 'Copy' }, 1500))
    } catch { window.prompt('Copy this link', b.dataset.copy) }
  }))

  // Phone menu (☰)
  const menu = root.querySelector('.menu')
  root.querySelector('.burger').addEventListener('click', () => menu.classList.toggle('open'))
  menu.addEventListener('click', (e) => { if (e.target.closest('a')) menu.classList.remove('open') })

  return () => {
    timers.forEach(clearTimeout)
    clearInterval(rotTimer)
    removeEventListener('scroll', onScroll)
    io.disconnect()
    spy.disconnect()
  }
}
