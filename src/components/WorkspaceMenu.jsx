import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

const MENUS = [
  {
    label: '文件',
    items: [
      { label: '打开文件', action: 'pick-file' },
      { label: '打开文件夹', action: 'pick-folder' },
      { separator: true },
      { label: '保存', action: 'save', hint: 'Ctrl+S' },
      { label: '在系统中打开', action: 'open-external' },
      { separator: true },
      { label: '收起工具面板', action: 'close-panel' },
    ],
  },
  {
    label: '编辑',
    items: [
      { label: '编辑当前文件', action: 'edit' },
      { label: '保存', action: 'save', hint: 'Ctrl+S' },
      { label: '取消编辑', action: 'cancel' },
    ],
  },
  {
    label: '视图',
    items: [
      { label: '文件', action: 'tab-file' },
      { label: '终端', action: 'tab-terminal' },
      { label: '浏览器', action: 'tab-browser' },
      { separator: true },
      { label: '切换主题', action: 'toggle-theme' },
      { label: '收起工具面板', action: 'close-panel' },
    ],
  },
  {
    label: '终端',
    items: [
      { label: '新建终端', action: 'new-terminal' },
      { label: '清空当前终端', action: 'clear-terminal' },
      { label: '关闭当前终端', action: 'close-terminal' },
    ],
  },
  {
    label: '浏览器',
    items: [
      { label: '打开浏览器', action: 'tab-browser' },
      { label: '在系统中打开当前页', action: 'open-browser-external' },
    ],
  },
]

const DROPDOWN_WIDTH = 210

export default function WorkspaceMenu({ onAction }) {
  const [open, setOpen] = useState(-1)
  const [position, setPosition] = useState(null)
  const rootRef = useRef(null)
  const dropdownRef = useRef(null)
  const buttonRefs = useRef([])

  useLayoutEffect(() => {
    if (open < 0) {
      setPosition(null)
      return
    }
    const button = buttonRefs.current[open]
    if (!button) return
    const rect = button.getBoundingClientRect()
    setPosition({
      top: rect.bottom + 2,
      left: Math.max(
        8,
        Math.min(rect.left, window.innerWidth - DROPDOWN_WIDTH - 8),
      ),
    })
  }, [open])

  useEffect(() => {
    if (open < 0) return undefined
    const closeIfOutside = (event) => {
      if (rootRef.current?.contains(event.target)) return
      if (dropdownRef.current?.contains(event.target)) return
      setOpen(-1)
    }
    const onKey = (event) => {
      if (event.key === 'Escape') setOpen(-1)
    }
    const onViewport = () => setOpen(-1)
    const onFocusIn = (event) => {
      if (event.target?.tagName === 'WEBVIEW') setOpen(-1)
    }
    document.addEventListener('pointerdown', closeIfOutside, true)
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('focusin', onFocusIn, true)
    window.addEventListener('blur', onViewport)
    window.addEventListener('resize', onViewport)
    window.addEventListener('scroll', onViewport, true)
    return () => {
      document.removeEventListener('pointerdown', closeIfOutside, true)
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('focusin', onFocusIn, true)
      window.removeEventListener('blur', onViewport)
      window.removeEventListener('resize', onViewport)
      window.removeEventListener('scroll', onViewport, true)
    }
  }, [open])

  const activate = (action) => {
    setOpen(-1)
    onAction(action)
  }

  const menu = open >= 0 ? MENUS[open] : null

  return (
    <div className="workspace-menubar" ref={rootRef}>
      {MENUS.map((item, index) => (
        <div className="workspace-menu" key={item.label}>
          <button
            type="button"
            ref={(node) => {
              buttonRefs.current[index] = node
            }}
            className={`workspace-menu-btn${open === index ? ' is-open' : ''}`}
            onClick={() => setOpen(open === index ? -1 : index)}
            onPointerEnter={() => {
              if (open >= 0 && open !== index) setOpen(index)
            }}
          >
            {item.label}
          </button>
        </div>
      ))}

      {menu && position
        ? createPortal(
            <div
              className="workspace-dropdown workspace-dropdown-portal"
              role="menu"
              ref={dropdownRef}
              style={{ top: `${position.top}px`, left: `${position.left}px` }}
            >
              {menu.items.map((item, itemIndex) =>
                item.separator ? (
                  <div
                    className="workspace-dropdown-sep"
                    key={`sep-${itemIndex}`}
                  />
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    className="workspace-dropdown-item"
                    key={item.action}
                    onClick={() => activate(item.action)}
                  >
                    <span>{item.label}</span>
                    {item.hint ? <small>{item.hint}</small> : null}
                  </button>
                ),
              )}
            </div>,
            document.body,
          )
        : null}
    </div>
  )
}
