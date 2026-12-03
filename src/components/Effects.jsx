import { useEffect, useLayoutEffect } from 'react'
import { createScene } from '../theme/scene.js'
import { createPeeker } from '../theme/peeker.js'
import { createProfileCard } from '../theme/profile-card.js'
import { createBoot } from '../theme/boot.js'

export function SceneLayer() {
  useEffect(() => {
    const scene = createScene()
    document.body.appendChild(scene.root)
    return () => scene.dispose()
  }, [])
  return null
}

export function PeekerLayer() {
  useEffect(() => {
    let peeker = null
    const id = requestAnimationFrame(() => {
      peeker = createPeeker()
      document.body.appendChild(peeker.root)
      peeker.place()
    })
    return () => {
      cancelAnimationFrame(id)
      if (peeker) peeker.dispose()
    }
  }, [])
  return null
}

export function ProfileCardLayer() {
  useEffect(() => {
    const card = createProfileCard()
    document.body.appendChild(card.root)
    let hideTimer = 0
    const hideSoon = () => {
      clearTimeout(hideTimer)
      hideTimer = window.setTimeout(() => card.leave(), 180)
    }
    const onOver = (event) => {
      const target = event.target
      if (!(target instanceof Element)) return
      const account = target.closest('[data-horo-account]')
      if (account !== null) {
        clearTimeout(hideTimer)
        card.enter('赫萝的苹果')
        return
      }
      if (card.root.contains(target)) clearTimeout(hideTimer)
      else hideSoon()
    }
    const onScroll = (event) => {
      const target = event.target
      if (
        target instanceof Element &&
        target.closest('[data-horo-sidebar]') !== null
      ) {
        hideSoon()
      }
    }
    document.addEventListener('pointerover', onOver, true)
    document.addEventListener('scroll', onScroll, true)
    return () => {
      clearTimeout(hideTimer)
      document.removeEventListener('pointerover', onOver, true)
      document.removeEventListener('scroll', onScroll, true)
      card.dispose()
    }
  }, [])
  return null
}

export function BootOverlay({ soundDefault, onDone, onSoundChange }) {
  // Layout effect: the black boot layer must exist before the first paint, so
  // the chat UI can never flash behind it.
  useLayoutEffect(() => {
    const boot = createBoot({ soundDefault, onDone, onSoundChange })
    return () => boot.dispose()
    // The reel is a one-shot mount; later prop changes must not restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return null
}
