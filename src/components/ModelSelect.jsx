import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Search } from 'lucide-react'

/** A themed combobox used by the provider settings.
 *
 * Native <datalist> popups are OS-styled and, once a value is selected, the
 * browser filters the dropdown down to that value. This keeps the full model
 * list visible on every open and supports filtering plus arbitrary IDs.
 */
export default function ModelSelect({
  value,
  onChange,
  models = [],
  placeholder = '选择或输入模型 ID',
  disabled = false,
  compact = false,
}) {
  const triggerRef = useRef(null)
  const menuRef = useRef(null)
  const searchRef = useRef(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [highlight, setHighlight] = useState(0)
  const [position, setPosition] = useState({ left: 0, top: 0, width: 260 })

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return models
    return models.filter((model) => model.toLowerCase().includes(needle))
  }, [models, query])

  const exact = filtered.some(
    (model) => model.toLowerCase() === query.trim().toLowerCase(),
  )
  const showCustom = Boolean(query.trim()) && !exact
  const optionCount = filtered.length + (showCustom ? 1 : 0)

  const openMenu = () => {
    if (disabled) return
    const rect = triggerRef.current?.getBoundingClientRect()
    if (!rect) return
    const width = Math.max(rect.width, 240)
    const estimated = Math.min(320, 44 + optionCount * 30)
    const spaceBelow = window.innerHeight - rect.bottom
    const top =
      spaceBelow < estimated + 12
        ? Math.max(8, rect.top - estimated - 6)
        : rect.bottom + 5
    setPosition({
      left: Math.min(rect.left, window.innerWidth - width - 8),
      top,
      width,
    })
    setQuery('')
    setHighlight(0)
    setOpen(true)
  }

  const close = () => {
    setOpen(false)
    setQuery('')
  }

  const choose = (model) => {
    onChange(model)
    close()
    triggerRef.current?.focus()
  }

  useEffect(() => {
    if (!open) return undefined
    const onPointerDown = (event) => {
      if (
        !triggerRef.current?.contains(event.target) &&
        !menuRef.current?.contains(event.target)
      ) {
        close()
      }
    }
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        close()
      }
    }
    const openedAt = Date.now()
    const onViewport = (event) => {
      if (Date.now() - openedAt < 150) return
      if (event && menuRef.current?.contains(event.target)) return
      close()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('resize', onViewport)
    document.addEventListener('scroll', onViewport, true)
    const timer = window.setTimeout(() => searchRef.current?.focus(), 0)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKey, true)
      window.removeEventListener('resize', onViewport)
      document.removeEventListener('scroll', onViewport, true)
    }
  }, [open])

  const onSearchKeyDown = (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setHighlight((index) => Math.min(optionCount - 1, index + 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setHighlight((index) => Math.max(0, index - 1))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (showCustom && highlight >= filtered.length) {
        choose(query.trim())
      } else if (filtered[highlight]) {
        choose(filtered[highlight])
      } else if (query.trim()) {
        choose(query.trim())
      }
    }
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`model-select-trigger${compact ? ' is-compact' : ''}${
          open ? ' is-open' : ''
        }${disabled ? ' is-disabled' : ''}`}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'Enter') {
            event.preventDefault()
            if (!open) openMenu()
          }
        }}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        title={value || placeholder}
      >
        <span className={value ? '' : 'is-placeholder'}>
          {value || placeholder}
        </span>
        <ChevronDown size={12} className="model-select-chevron" />
      </button>

      {open
        ? createPortal(
            <div
              ref={menuRef}
              className="model-select-menu"
              style={{
                left: position.left,
                top: position.top,
                width: position.width,
              }}
              role="listbox"
            >
              <div className="model-select-search">
                <Search size={12} />
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value)
                    setHighlight(0)
                  }}
                  onKeyDown={onSearchKeyDown}
                  placeholder="搜索模型…"
                  spellCheck={false}
                />
              </div>
              <div className="model-select-list">
                {filtered.map((model, index) => (
                  <button
                    key={model}
                    type="button"
                    role="option"
                    aria-selected={model === value}
                    className={`model-select-option${
                      model === value ? ' is-selected' : ''
                    }${index === highlight ? ' is-highlighted' : ''}`}
                    onMouseEnter={() => setHighlight(index)}
                    onClick={() => choose(model)}
                  >
                    <span>{model}</span>
                    {model === value ? <Check size={12} /> : null}
                  </button>
                ))}
                {showCustom ? (
                  <button
                    type="button"
                    className={`model-select-option is-custom${
                      highlight === filtered.length ? ' is-highlighted' : ''
                    }`}
                    onMouseEnter={() => setHighlight(filtered.length)}
                    onClick={() => choose(query.trim())}
                  >
                    <span>使用自定义 ID：{query.trim()}</span>
                  </button>
                ) : null}
                {!filtered.length && !showCustom ? (
                  <div className="model-select-empty">没有匹配的模型</div>
                ) : null}
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  )
}
