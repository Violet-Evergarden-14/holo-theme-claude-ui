// The living plate behind the sidebar. Ported from dsh-theme-horo (MIT).
import SCENE_SRC from '../assets/holo/scene.webm'

export function createScene() {
  const root = document.createElement('div')
  root.id = 'horo-scene-layer'
  root.setAttribute('aria-hidden', 'true')

  const picture = document.createElement('video')
  picture.className = 'horo-scene-img'
  picture.src = SCENE_SRC
  picture.muted = true
  picture.loop = true
  picture.playsInline = true
  picture.preload = 'auto'
  picture.autoplay = true

  const scrim = document.createElement('div')
  scrim.className = 'horo-scene-scrim'

  const field = document.createElement('div')
  field.className = 'horo-field'

  const veil = document.createElement('div')
  veil.className = 'horo-scene-veil'

  root.appendChild(picture)
  root.appendChild(scrim)
  root.appendChild(field)
  root.appendChild(veil)

  const sync = () => {
    if (document.hidden) picture.pause()
    else picture.play().catch(() => {})
  }
  document.addEventListener('visibilitychange', sync)
  sync()

  const cleared = []
  const clearPanels = (side) => {
    if (side === null) return
    const rect = side.getBoundingClientRect()
    if (rect.width < 40) return
    for (const el of side.querySelectorAll('*')) {
      const box = el.getBoundingClientRect()
      if (box.width < rect.width * 0.85 || box.height < rect.height * 0.5) {
        continue
      }
      const bg = getComputedStyle(el).backgroundColor
      if (bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent') continue
      el.style.setProperty('background-color', 'transparent', 'important')
      cleared.push(el)
    }
  }

  const fit = () => {
    const side =
      document.querySelector('[data-horo-sidebar]') ||
      document.querySelector('[class*="sidebarCol"]')
    const width = side === null ? 268 : side.getBoundingClientRect().width
    root.style.width = `${Math.max(0, Math.round(width))}px`
    root.style.display = width < 40 ? 'none' : 'block'
    clearPanels(side)
  }
  fit()
  const timer = window.setInterval(fit, 800)
  window.addEventListener('resize', fit)

  return {
    root,
    dispose() {
      window.clearInterval(timer)
      window.removeEventListener('resize', fit)
      document.removeEventListener('visibilitychange', sync)
      for (const el of cleared) el.style.removeProperty('background-color')
      picture.pause()
      picture.removeAttribute('src')
      picture.load()
      root.remove()
    },
  }
}
