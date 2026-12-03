// Steam-style hover card for the account row. Ported from dsh-theme-horo (MIT).
import AVATAR_SRC from '../assets/holo/avatar.jpg'
import INTRO_SRC from '../assets/holo/intro.jpg'

export function createProfileCard() {
  const reduced =
    typeof matchMedia === 'function' &&
    matchMedia('(prefers-reduced-motion: reduce)').matches

  const root = document.createElement('div')
  root.id = 'horo-profile-card'
  root.setAttribute('aria-hidden', 'true')
  Object.assign(root.style, {
    position: 'fixed',
    left: '10px',
    bottom: '74px',
    width: '272px',
    zIndex: '2147482998',
    borderRadius: '16px',
    overflow: 'hidden',
    pointerEvents: 'none',
    background: 'linear-gradient(180deg, #221A12 0%, #1B1510 100%)',
    boxShadow:
      '0 0 0 .5px rgba(243,227,199,.18), 0 22px 50px rgba(0,0,0,.6)',
    opacity: '0',
    transform: 'translateY(8px)',
    transition: reduced ? 'none' : 'opacity .18s ease, transform .18s ease',
  })

  const banner = document.createElement('div')
  Object.assign(banner.style, {
    position: 'relative',
    height: '153px',
    overflow: 'hidden',
    background: 'radial-gradient(120% 90% at 40% 20%, #3A2A19 0%, #20180F 70%)',
  })

  const portrait = document.createElement('img')
  portrait.src = INTRO_SRC
  portrait.alt = ''
  portrait.draggable = false
  Object.assign(portrait.style, {
    position: 'absolute',
    inset: '0',
    width: '100%',
    height: '100%',
    objectFit: 'cover',
    objectPosition: '86% 28%',
    transform: 'scale(1.7)',
    transformOrigin: '86% 28%',
    filter: 'saturate(.92) sepia(.08) brightness(.96) contrast(1.02)',
  })
  banner.appendChild(portrait)

  const shade = document.createElement('div')
  Object.assign(shade.style, {
    position: 'absolute',
    inset: '0',
    background:
      'radial-gradient(120% 100% at 50% 30%, rgba(22,16,10,0) 38%, rgba(22,16,10,.5) 100%), linear-gradient(180deg, rgba(22,16,10,.1) 0%, rgba(34,26,18,.5) 72%, #1B1510 100%)',
  })
  banner.appendChild(shade)

  const avatar = document.createElement('img')
  avatar.src = AVATAR_SRC
  avatar.alt = ''
  Object.assign(avatar.style, {
    position: 'absolute',
    left: '14px',
    top: '115px',
    width: '62px',
    height: '62px',
    borderRadius: '50%',
    objectFit: 'cover',
    zIndex: '2',
    boxShadow:
      '0 0 0 2.5px #1B1510, 0 0 0 3.5px rgba(243,227,199,.28), 0 10px 24px rgba(0,0,0,.5)',
  })

  const body = document.createElement('div')
  body.style.cssText = 'padding:28px 14px 12px'
  const name = document.createElement('div')
  name.textContent = '赫萝的苹果'
  name.style.cssText =
    'font:600 13.5px/1.35 var(--dsw-font-family, "Microsoft YaHei", sans-serif);color:#F1E5D0'
  const sub = document.createElement('div')
  sub.textContent = 'Holo · Claude Code'
  sub.style.cssText =
    'margin-top:2px;font:400 11px/1.4 var(--dsw-font-family, "Microsoft YaHei", sans-serif);color:#A38F70'
  body.appendChild(name)
  body.appendChild(sub)

  root.appendChild(banner)
  root.appendChild(body)
  root.appendChild(avatar)

  let visible = false
  return {
    enter(label) {
      if (label) name.textContent = label
      if (visible) return
      visible = true
      root.style.opacity = '1'
      root.style.transform = 'translateY(0)'
    },
    leave() {
      if (!visible) return
      visible = false
      root.style.opacity = '0'
      root.style.transform = 'translateY(8px)'
    },
    dispose() {
      root.remove()
    },
    root,
  }
}
