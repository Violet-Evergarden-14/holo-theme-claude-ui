import { Check, Code2, Hand, Map, Zap } from 'lucide-react'
import { PERMISSION_MODES } from '../lib/modes.js'

export function ModeIcon({ mode, size = 13 }) {
  if (mode === 'acceptEdits') return <Code2 size={size} />
  if (mode === 'plan') return <Map size={size} />
  if (mode === 'auto') return <Zap size={size} />
  return <Hand size={size} />
}

export default function ModeMenu({ value, onSelect, onClose }) {
  return (
    <>
      <div className="popover-backdrop" onClick={onClose} />
      <div className="mode-menu" role="menu" aria-label="权限模式">
        <div className="mode-menu-head">
          <span>权限模式</span>
          <span>Shift+Tab 切换</span>
        </div>
        {PERMISSION_MODES.map((mode) => (
          <button
            key={mode.value}
            type="button"
            role="menuitemradio"
            aria-checked={value === mode.value}
            className={`mode-option${value === mode.value ? ' is-active' : ''}`}
            onClick={() => onSelect(mode.value)}
          >
            <span className="mode-option-icon">
              <ModeIcon mode={mode.value} size={16} />
            </span>
            <span className="mode-option-text">
              <b>{mode.english}</b>
              <small>
                {mode.label} · {mode.description}
              </small>
            </span>
            {value === mode.value ? <Check size={15} /> : null}
          </button>
        ))}
      </div>
    </>
  )
}
