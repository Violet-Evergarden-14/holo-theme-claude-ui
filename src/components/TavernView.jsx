import { useEffect, useRef } from 'react'

/**
 * The original Holo tavern/lesson, full-screen below the titlebar. It is the
 * standalone page from dsh-theme-holo, served locally by the app:// protocol.
 */
export default function TavernView({ open, onClose }) {
  const iframeRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const timer = window.setTimeout(() => {
      const frame = iframeRef.current
      if (!frame) return
      frame.focus()
      try {
        frame.contentWindow?.focus()
      } catch {
        /* cross-origin in dev; the iframe focus is enough */
      }
    }, 80)
    return () => window.clearTimeout(timer)
  }, [open])

  useEffect(() => {
    if (!open) return undefined
    const higherLayerOpen = () =>
      Boolean(
        document.querySelector(
          '.model-menu, .mode-menu, [role="menu"], [role="dialog"]:not(.tavern-overlay)',
        ),
      )
    const onKey = (event) => {
      if (event.key !== 'Escape') return
      if (higherLayerOpen()) return
      onClose()
    }
    const onMessage = (event) => {
      if (event.data?.type === 'holo-tavern-close' && !higherLayerOpen()) {
        onClose()
      }
    }
    document.addEventListener('keydown', onKey)
    window.addEventListener('message', onMessage)
    return () => {
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('message', onMessage)
    }
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className="tavern-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="赫萝的黄昏酒馆"
    >
      <iframe
        ref={iframeRef}
        className="tavern-frame"
        title="赫萝的黄昏酒馆"
        src="app://holo/tavern/lesson/index.html"
        allow="autoplay; fullscreen"
        tabIndex={0}
      />
      <button type="button" className="tavern-leave" onClick={onClose}>
        ‹ 离开酒馆
      </button>
    </div>
  )
}
