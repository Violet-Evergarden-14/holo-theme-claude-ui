import { useEffect, useRef, useState } from 'react'
import { Trash2, X } from 'lucide-react'
import planner from '../assets/holo/planner.png'
import ring from '../assets/holo/planner-ring.png'

const TEXT_KEY = 'holo.notes.text'
const POS_KEY = 'holo.notes.pos'

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

export default function Notes() {
  const [open, setOpen] = useState(() =>
    new URLSearchParams(window.location.search).has('notes'),
  )
  const [text, setText] = useState(() => {
    try {
      return localStorage.getItem(TEXT_KEY) || ''
    } catch {
      return ''
    }
  })
  const [pos, setPos] = useState(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(POS_KEY) || 'null')
      if (raw && Number.isFinite(raw.right) && Number.isFinite(raw.bottom)) {
        return {
          right: clamp(raw.right, 8, window.innerWidth - 340),
          bottom: clamp(raw.bottom, 8, window.innerHeight - 80),
        }
      }
    } catch {
      /* ignore */
    }
    return { right: 24, bottom: 96 }
  })
  const drag = useRef(null)
  const textRef = useRef(null)

  useEffect(() => {
    try {
      localStorage.setItem(TEXT_KEY, text)
    } catch {
      /* ignore */
    }
  }, [text])

  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => textRef.current?.focus(), 60)
    return () => window.clearTimeout(timer)
  }, [open])

  const startDrag = (event) => {
    if (event.target.closest('button')) return
    event.preventDefault()
    drag.current = {
      x: event.clientX,
      y: event.clientY,
      right: pos.right,
      bottom: pos.bottom,
    }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  const moveDrag = (event) => {
    if (!drag.current) return
    setPos({
      right: clamp(
        drag.current.right + drag.current.x - event.clientX,
        8,
        window.innerWidth - 340,
      ),
      bottom: clamp(
        drag.current.bottom + drag.current.y - event.clientY,
        8,
        window.innerHeight - 90,
      ),
    })
  }

  const endDrag = () => {
    if (!drag.current) return
    drag.current = null
    try {
      localStorage.setItem(POS_KEY, JSON.stringify(pos))
    } catch {
      /* ignore */
    }
  }

  return (
    <>
      <button
        type="button"
        className="notes-badge"
        title={open ? '收起羊皮纸便笺' : '打开羊皮纸便笺'}
        aria-label="羊皮纸便笺"
        onClick={() => setOpen((value) => !value)}
      >
        <img className="notes-badge-ring" src={ring} alt="" />
        <img className="notes-badge-pic" src={planner} alt="" />
      </button>

      {open ? (
        <div
          className="notes-panel"
          role="region"
          aria-label="羊皮纸便笺"
          style={{ right: `${pos.right}px`, bottom: `${pos.bottom}px` }}
        >
          <div
            className="notes-head"
            onPointerDown={startDrag}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            <span>羊皮纸便笺</span>
            <div className="notes-head-actions">
              <button
                type="button"
                title="清空"
                onClick={() => setText('')}
              >
                <Trash2 size={13} />
              </button>
              <button
                type="button"
                title="收起"
                onClick={() => setOpen(false)}
              >
                <X size={14} />
              </button>
            </div>
          </div>
          <textarea
            ref={textRef}
            className="notes-textarea"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="写点什么…（自动保存在本地）"
            spellCheck={false}
          />
          <div className="notes-foot">
            <span>{text.length} 字</span>
            <span>本地保存</span>
          </div>
        </div>
      ) : null}
    </>
  )
}
