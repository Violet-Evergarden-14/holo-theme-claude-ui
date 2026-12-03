import { useEffect, useMemo, useRef, useState } from 'react'
import { Image as ImageIcon, Pin } from 'lucide-react'

/**
 * A lightweight conversation map modelled on DeepSeek's right-side flow
 * navigator: a small rail of dashes with a hover card listing the user turns.
 * It deliberately shows user turns only; tool-level detail already lives in
 * the workflow panel.
 */
export default function ConversationFlow({ messages, activeId, onSelect }) {
  const [hovered, setHovered] = useState(false)
  const [pinned, setPinned] = useState(false)
  const listRef = useRef(null)

  const items = useMemo(() => {
    return (messages || [])
      .filter((message) => message.role === 'user')
      .map((message, index) => {
        const blocks = message.blocks || []
        const text = blocks
          .filter((block) => block.type === 'text' && block.text)
          .map((block) => block.text)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim()
        const images = blocks.filter((block) => block.type === 'image')
        const label = text
          ? text
          : images.length
            ? images[0].name || '图片'
            : '消息'
        return {
          id: message.id,
          index,
          label: label.length > 90 ? `${label.slice(0, 90)}…` : label,
          images: images.length,
        }
      })
  }, [messages])

  const open = hovered || pinned

  useEffect(() => {
    if (!open) return
    const list = listRef.current
    const node = list?.querySelector('.flow-item.is-active')
    if (!list || !node) return
    const listRect = list.getBoundingClientRect()
    const nodeRect = node.getBoundingClientRect()
    // scrollIntoView would also move the chat itself; keep this local.
    if (nodeRect.top < listRect.top) {
      list.scrollTop -= listRect.top - nodeRect.top
    } else if (nodeRect.bottom > listRect.bottom) {
      list.scrollTop += nodeRect.bottom - listRect.bottom
    }
  }, [open, activeId, items.length])

  if (!items.length) return null

  return (
    <div
      className={`chat-flow${open ? ' is-open' : ''}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {open ? (
        <div className="flow-card">
          <div className="flow-head">
            <span>对话流程</span>
            <small>{items.length}</small>
            <button
              type="button"
              className={`flow-pin${pinned ? ' is-pinned' : ''}`}
              title={pinned ? '取消固定' : '固定展开'}
              onClick={() => setPinned((value) => !value)}
            >
              <Pin size={10} />
            </button>
          </div>
          <div className="flow-list" ref={listRef}>
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`flow-item${
                  item.id === activeId ? ' is-active' : ''
                }`}
                title={item.label}
                onClick={() => onSelect(item.id)}
              >
                <span className="flow-index">
                  {String(item.index + 1).padStart(2, '0')}
                </span>
                <span className="flow-label">{item.label}</span>
                {item.images ? (
                  <span className="flow-images">
                    <ImageIcon size={9} />
                    {item.images}
                  </span>
                ) : null}
                <span className="flow-dash" />
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="flow-rail" role="navigation" aria-label="对话流程">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`flow-rail-item${
              item.id === activeId ? ' is-active' : ''
            }`}
            title={item.label}
            onClick={() => {
              if (!open) setPinned(true)
              else onSelect(item.id)
            }}
          >
            <span className="flow-rail-dash" />
          </button>
        ))}
      </div>
    </div>
  )
}
