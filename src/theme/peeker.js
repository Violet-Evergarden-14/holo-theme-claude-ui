// Holo peeking over the composer. Ported from dsh-theme-horo (MIT) with the
// selectors retargeted at this shell's DOM.
import PEEK_SRC from '../assets/holo/peek.png'

export function createPeeker() {
  const reduced =
    typeof matchMedia === 'function' &&
    matchMedia('(prefers-reduced-motion: reduce)').matches

  const root = document.createElement('div')
  root.id = 'horo-peek'
  root.setAttribute('role', 'presentation')

  const pic = document.createElement('img')
  pic.src = PEEK_SRC
  pic.alt = ''
  pic.draggable = false
  root.appendChild(pic)

  const thread = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  thread.id = 'horo-thread'
  const threadPath = document.createElementNS(
    'http://www.w3.org/2000/svg',
    'path',
  )
  thread.appendChild(threadPath)
  document.body.appendChild(thread)

  const fx = document.createElement('div')
  fx.id = 'horo-peek-fx'
  document.body.appendChild(fx)

  const SLEEP = 0.28
  const REST = 0.55
  const OPEN = 0.8
  const FULL = 0.74
  const SINK = 6

  const clock = () => performance.now()

  let artH = 0
  let card = null
  let cardRect = null
  let geo = { left: 0, width: 0, edge: 0, top: 0, herLeft: 0 }
  let hovering = false
  let hoverSince = 0
  let appleDone = false
  let lastMove = clock()
  let lastRead = 0
  let nodUntil = 0
  let flinchUntil = 0
  let raf = 0
  let disposed = false
  let lastGeometry = ''

  let reveal = REST
  let leanX = 0
  let leanY = 0
  let tilt = 0
  let shift = 0
  let alpha = 1
  let threadOn = false

  const findComposer = () => document.querySelector('[data-horo-composer]')

  const findTextbox = () => {
    const composer = findComposer()
    return composer ? composer.querySelector('[role="textbox"]') : null
  }

  const place = () => {
    const box = findComposer()
    if (box !== card) card = box
    if (card === null) {
      root.style.display = 'none'
      return
    }
    const rect = card.getBoundingClientRect()
    // The composer itself has a max width; on wide windows its width stops
    // changing when the tool panel opens, while its left edge keeps moving.
    // 120px is enough for the perch to stay inside the chat column.
    if (rect.width < 120) {
      root.style.display = 'none'
      return
    }
    cardRect = rect
    const width = Math.min(224, Math.max(164, rect.width * 0.22))
    artH = width * (560 / 575)
    geo = {
      left: rect.left,
      top: rect.top,
      width,
      edge: rect.top,
      herLeft: rect.left + rect.width * 0.72 - width / 2,
    }
    root.style.display = 'block'
    root.style.width = `${width.toFixed(1)}px`
    root.style.left = `${(rect.left + rect.width * 0.72 - width / 2).toFixed(1)}px`
    root.style.bottom = `${(window.innerHeight - rect.top - SINK).toFixed(1)}px`
    root.style.clipPath = `inset(0 0 ${SINK}px 0)`
  }

  const paint = () => {
    if (artH <= 0) return
    const height = Math.max(1, artH * reveal + SINK)
    root.style.height = `${height.toFixed(1)}px`
    root.style.transform = `translateX(${shift.toFixed(1)}px)`
    root.style.opacity = alpha.toFixed(2)

    const nodding = clock() < nodUntil
    const flinching = clock() < flinchUntil
    const nodOffset = nodding ? 6 : 0
    const squash = flinching ? 0.9 : 1
    pic.style.transform =
      `translate(calc(-50% + ${leanX.toFixed(2)}px), ${(leanY + nodOffset).toFixed(2)}px) ` +
      `rotate(${tilt.toFixed(2)}deg) scale(1, ${squash})`
  }

  const drawThread = () => {
    if (!threadOn || cardRect === null || artH <= 0) {
      thread.classList.remove('is-on')
      return
    }
    const rect = root.getBoundingClientRect()
    if (rect.width <= 0) {
      thread.classList.remove('is-on')
      return
    }
    const sx = rect.left + rect.width * 0.34
    const sy = rect.top + rect.height * 0.62
    const ex = cardRect.left + cardRect.width * 0.7
    const ey = cardRect.top + 7
    const cx = (sx + ex) / 2 - 14
    const cy = (sy + ey) / 2 + 16
    threadPath.setAttribute(
      'd',
      `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`,
    )
    thread.classList.add('is-on')
  }

  const burst = () => {
    const x = geo.left + geo.width * 0.5
    const y = window.innerHeight - Number.parseFloat(root.style.bottom || '0')
    for (let i = 0; i < 6; i += 1) {
      const grain = document.createElement('div')
      grain.className = 'horo-grain'
      grain.style.left = `${(x + (Math.random() - 0.5) * 34).toFixed(0)}px`
      grain.style.top = `${(y - 6).toFixed(0)}px`
      grain.style.setProperty('--gx', `${((Math.random() - 0.5) * 28).toFixed(0)}px`)
      grain.style.setProperty('--gr', `${((Math.random() - 0.5) * 140).toFixed(0)}deg`)
      grain.style.animationDelay = `${(Math.random() * 0.16).toFixed(2)}s`
      fx.appendChild(grain)
      window.setTimeout(() => grain.remove(), 1700)
    }
  }

  const dropApple = () => {
    if (appleDone || artH <= 0) return
    appleDone = true
    const top =
      window.innerHeight -
      Number.parseFloat(root.style.bottom || '0') -
      artH * reveal
    const apple = document.createElement('div')
    apple.className = 'horo-apple'
    apple.style.left = `${(geo.left + geo.width * 0.62).toFixed(0)}px`
    apple.style.top = `${(top + 10).toFixed(0)}px`
    fx.appendChild(apple)
    window.setTimeout(() => {
      apple.remove()
      appleDone = false
      hoverSince = clock()
    }, 3600)
  }

  const read = () => {
    const t = clock()
    const textbox = findTextbox()
    let text = ''
    if (textbox !== null) {
      text =
        textbox.value !== undefined
          ? String(textbox.value)
          : textbox.innerText || textbox.textContent || ''
      text = text.trim()
    }
    const focused =
      textbox !== null &&
      document.activeElement !== null &&
      (document.activeElement === textbox || textbox.contains(document.activeElement))
    const busy =
      document.querySelector(
        '[role="dialog"], [aria-modal="true"], [role="menu"], [role="listbox"]',
      ) !== null
    const stopButton = document.querySelector('button[aria-label*="停止"]')
    const streaming =
      stopButton !== null && stopButton.getBoundingClientRect().width > 0
    const idle = (t - lastMove) / 1000
    const hour = new Date().getHours()
    const night = hour >= 23 || hour < 5
    const dozeAfter = night ? 75 : 170

    let target = REST
    let tx = 0
    let ty = 0
    let tt = 0
    let ta = 1
    let tshift = 0

    if (text.length > 420) {
      target = 0.1
      ta = 0.55
      tt = 1.8
    } else if (idle > dozeAfter) {
      target = SLEEP
      ty = 2
    } else if (focused && text.length > 0) {
      target = FULL
      tx = -2.5
      ty = -1.5
      tt = -0.9
    } else if (focused) {
      target = REST
      tx = -0.6
    } else if (streaming) {
      target = OPEN
      tx = -4
      tt = -1.4
    } else if (hovering) {
      target = OPEN
    }

    if (!hovering && !focused && geo.width > 0) {
      const px = lastPointer.x
      const py = lastPointer.y
      const cx = geo.left + geo.width / 2
      const cy = geo.edge - (artH * reveal) / 2
      const near = Math.hypot(px - cx, py - cy) < 96
      if (near) {
        ty += 5
        tt += 1
      }
    }

    if (busy) {
      tshift = Math.round(geo.width * 0.55)
      ta = Math.min(ta, 0.35)
    }

    st.target = target
    st.tx = tx
    st.ty = ty
    st.tt = tt
    st.ta = ta
    st.tshift = tshift

    st.mood =
      text.length > 420
        ? 'bored'
        : idle > dozeAfter
          ? 'doze'
          : focused && text.length > 0
            ? 'typing'
            : streaming
              ? 'watch'
              : hovering
                ? 'hover'
                : 'rest'

    threadOn = !busy && focused && text.length > 0
    if (hovering && !appleDone && t - hoverSince > 5000) dropApple()
  }

  const st = { target: REST, tx: 0, ty: 0, tt: 0, ta: 1, tshift: 0, mood: 'rest' }
  const lastPointer = { x: -999, y: -999 }

  const loop = () => {
    if (disposed) return
    // The composer can move independently of its own ResizeObserver (the
    // workspace width transition, a capped composer width, etc.). Follow its
    // actual rectangle every frame so Holo never drifts away from the card.
    const box = findComposer()
    if (box) {
      const rect = box.getBoundingClientRect()
      const signature = `${rect.left}|${rect.top}|${rect.width}|${rect.height}|${window.innerHeight}`
      if (signature !== lastGeometry) {
        lastGeometry = signature
        place()
      }
    }
    const t = clock()
    if (t - lastRead > 110) {
      lastRead = t
      read()
    }
    const k = reduced ? 1 : 0.14

    let leanFromPointerX = 0
    let leanFromPointerY = 0
    let leanFromPointerTilt = 0
    if (geo.width > 0 && lastPointer.x > -900) {
      const centreX = geo.herLeft + geo.width / 2
      const centreY = geo.edge - (artH * reveal) / 2
      const dx = lastPointer.x - centreX
      const dy = lastPointer.y - centreY
      const scale = st.mood === 'doze' || st.mood === 'bored' ? 0.2 : 1
      leanFromPointerX = Math.max(-10, Math.min(10, dx * 0.035)) * scale
      leanFromPointerY = Math.max(-3, Math.min(3, dy * 0.014)) * scale
      leanFromPointerTilt = Math.max(-2.2, Math.min(2.2, dx * 0.006)) * scale
    }

    const clampTo = (value, limit) => Math.max(-limit, Math.min(limit, value))

    reveal += (st.target - reveal) * k
    leanX += (clampTo(st.tx + leanFromPointerX, 9) - leanX) * (reduced ? 1 : 0.2)
    leanY += (clampTo(st.ty + leanFromPointerY, 4) - leanY) * (reduced ? 1 : 0.2)
    tilt += (clampTo(st.tt + leanFromPointerTilt, 2.4) - tilt) * (reduced ? 1 : 0.2)
    shift += (st.tshift - shift) * (reduced ? 1 : 0.2)
    alpha += (st.ta - alpha) * (reduced ? 1 : 0.2)
    paint()
    drawThread()
    raf = requestAnimationFrame(loop)
  }

  const onEnter = () => {
    hovering = true
    hoverSince = clock()
  }
  const onLeave = () => {
    hovering = false
    hoverSince = 0
    appleDone = false
  }
  const onClick = () => {
    flinchUntil = clock() + 150
    burst()
  }
  const onPointerMove = (event) => {
    lastPointer.x = event.clientX
    lastPointer.y = event.clientY
    lastMove = clock()
  }
  const onKey = (event) => {
    lastMove = clock()
    if (event.key !== 'Enter') return
    const target = event.target
    if (
      target instanceof Element &&
      target.closest('[data-horo-composer]') !== null
    ) {
      nodUntil = clock() + 340
    }
  }
  const onClickDoc = (event) => {
    const target = event.target
    if (
      target instanceof Element &&
      target.closest('button[aria-label*="发送"]') !== null
    ) {
      nodUntil = clock() + 340
    }
  }

  let observedComposer = null
  let observedMain = null
  let composerObserver = null
  const watchComposer = () => {
    const box = findComposer()
    const main = document.querySelector('.app-main')
    if (
      (!box || box === observedComposer) &&
      (!main || main === observedMain)
    ) {
      return
    }
    observedComposer = box
    observedMain = main
    composerObserver?.disconnect()
    composerObserver = new ResizeObserver(() => place())
    if (box) composerObserver.observe(box)
    // The chat column (not just the capped-width composer) changes width
    // while the tool panel animates open/closed.
    if (main) composerObserver.observe(main)
  }

  place()
  watchComposer()
  const timer = window.setInterval(() => {
    watchComposer()
    place()
  }, 900)
  window.addEventListener('resize', place)
  window.addEventListener('scroll', place, true)
  document.addEventListener('pointermove', onPointerMove, true)
  document.addEventListener('keydown', onKey, true)
  document.addEventListener('click', onClickDoc, true)
  root.addEventListener('pointerenter', onEnter)
  root.addEventListener('pointerleave', onLeave)
  root.addEventListener('click', onClick)
  raf = requestAnimationFrame(loop)

  return {
    root,
    place,
    dispose() {
      disposed = true
      cancelAnimationFrame(raf)
      composerObserver?.disconnect()
      window.clearInterval(timer)
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
      document.removeEventListener('pointermove', onPointerMove, true)
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('click', onClickDoc, true)
      root.removeEventListener('pointerenter', onEnter)
      root.removeEventListener('pointerleave', onLeave)
      root.removeEventListener('click', onClick)
      thread.remove()
      fx.remove()
      root.remove()
    },
  }
}
