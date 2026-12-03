// Launch reel ported from dsh-theme-horo (MIT).
import { createIntroScene } from './intro-scene.js'
import INTRO_SRC from './intro-src.js'
import INTRO_AUDIO_SRC from '../assets/holo/intro.mp3'

const SOUND_KEY = 'holo.boot.sound'

export function createBoot({ soundDefault = false, onDone, onSoundChange } = {}) {
  const reduced =
    typeof matchMedia === 'function' &&
    matchMedia('(prefers-reduced-motion: reduce)').matches

  const root = document.createElement('div')
  root.id = 'horo-boot'
  root.setAttribute('aria-hidden', 'true')
  root.innerHTML = `
    <canvas class="boot-canvas" width="1920" height="1080"></canvas>
    <button class="boot-sound" type="button"></button>
    <div class="boot-hint">CLICK TO SKIP</div>
  `
  const canvas = root.querySelector('.boot-canvas')
  const soundBtn = root.querySelector('.boot-sound')

  let soundOn = soundDefault
  try {
    const saved = localStorage.getItem(SOUND_KEY)
    if (saved !== null) soundOn = saved === '1'
  } catch {
    /* ignore */
  }

  const audio = document.createElement('audio')
  audio.src = INTRO_AUDIO_SRC
  audio.preload = 'auto'
  root.appendChild(audio)

  const paintSound = () => {
    soundBtn.dataset.on = soundOn ? '1' : '0'
    soundBtn.textContent = soundOn ? '♪ 音效 开' : '♪ 音效 关'
  }
  paintSound()

  document.body.appendChild(root)

  let scene = null
  let raf = 0
  let start = 0
  let done = false
  let timer = 0

  const finish = () => {
    if (done) return
    done = true
    cancelAnimationFrame(raf)
    audio.pause()
    root.classList.add('is-leaving')
    window.setTimeout(() => {
      root.remove()
      if (typeof onDone === 'function') onDone()
    }, 620)
  }

  const tick = (now) => {
    if (done || scene === null) return
    const elapsed = (now - start) / 1000
    const t = Number.isFinite(elapsed) ? Math.max(0, elapsed) : 0
    try {
      scene.seek(Math.min(t, scene.duration - 0.001))
    } catch {
      finish()
      return
    }
    if (t >= scene.duration) {
      finish()
      return
    }
    raf = requestAnimationFrame(tick)
  }

  createIntroScene(canvas, INTRO_SRC)
    .then((created) => {
      scene = created
      if (done) return
      if (reduced) {
        scene.seek(scene.duration - 0.2)
        timer = window.setTimeout(finish, 900)
        return
      }
      start = performance.now()
      raf = requestAnimationFrame(tick)
      if (soundOn) {
        audio.currentTime = 0
        audio.play().catch(() => {
          soundOn = false
          paintSound()
        })
      }
    })
    .catch(() => {
      finish()
    })

  const skip = (event) => {
    const target = event.target
    if (target instanceof Element && target.closest('.boot-sound') !== null) return
    // Swallow the gesture completely. Without this, a click/keypress that
    // happens to land over an underlying control (the tavern card is the
    // usual victim) can still activate the app while it skips the reel.
    event.preventDefault()
    event.stopPropagation()
    finish()
  }
  document.addEventListener('pointerdown', skip, true)
  document.addEventListener('keydown', skip, true)

  soundBtn.addEventListener('pointerdown', (event) => event.stopPropagation())
  soundBtn.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    soundOn = !soundOn
    paintSound()
    try {
      localStorage.setItem(SOUND_KEY, soundOn ? '1' : '0')
    } catch {
      /* ignore */
    }
    if (typeof onSoundChange === 'function') onSoundChange(soundOn)
    if (!soundOn) {
      audio.pause()
      return
    }
    const offset =
      done || start === 0 ? 0 : (performance.now() - start) / 1000
    if (offset < (scene === null ? 12 : scene.duration)) {
      audio.currentTime = Math.max(0, offset)
    }
    audio.play().catch(() => {
      soundOn = false
      paintSound()
    })
  })

  return {
    dispose() {
      done = true
      cancelAnimationFrame(raf)
      window.clearTimeout(timer)
      audio.pause()
      document.removeEventListener('pointerdown', skip, true)
      document.removeEventListener('keydown', skip, true)
      root.remove()
    },
  }
}
