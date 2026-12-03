import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Search, Settings2 } from 'lucide-react'

const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']
const EFFORT_LABELS = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'XHigh',
  max: 'Max',
}

export default function ModelMenu({
  provider,
  config,
  onChange,
  onSelectModel,
  onOpenSettings,
  onClose,
}) {
  const menuRef = useRef(null)
  const searchRef = useRef(null)
  const [query, setQuery] = useState('')

  useEffect(() => {
    // Close no matter what element is clicked: the popover backdrop alone is
    // not enough because notes/peeker artwork sits above ordinary layers.
    const onPointerDown = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        onClose()
      }
    }
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    const timer = window.setTimeout(() => searchRef.current?.focus(), 0)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [onClose])

  const effort = EFFORTS.includes(config?.effort) ? config.effort : 'max'
  const effortIndex = EFFORTS.indexOf(effort)
  const connections = useMemo(
    () => provider?.connections || [],
    [provider?.connections],
  )
  const activeConnectionId = provider?.activeConnectionId || 'none'
  const selectedModel = provider?.selectedModel || provider?.model || ''

  const groups = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return connections
      .map((connection) => {
        const models = Array.isArray(connection.models)
          ? [...connection.models]
          : []
        if (
          connection.id === activeConnectionId &&
          selectedModel &&
          !models.includes(selectedModel)
        ) {
          models.unshift(selectedModel)
        }
        return {
          ...connection,
          models: needle
            ? models.filter((model) =>
                model.toLowerCase().includes(needle),
              )
            : models,
        }
      })
      .filter((connection) => connection.models.length > 0)
  }, [connections, query, activeConnectionId, selectedModel])

  const hasModels = connections.some(
    (connection) => connection.models?.length > 0,
  )

  const choose = (connectionId, model) => {
    if (onSelectModel) onSelectModel({ connectionId, model })
    onClose()
  }

  return createPortal(
    <>
      <div className="popover-backdrop" onClick={onClose} />
      <div className="model-menu" role="menu" aria-label="模型" ref={menuRef}>
        <div className="model-menu-head">
          <span>选择模型</span>
          <span className="model-menu-hint">
            {provider?.source === 'claude'
              ? 'Claude Code 配置'
              : provider?.activeName || provider?.host || ''}
          </span>
        </div>

        <div className="model-search">
          <Search size={12} />
          <input
            ref={searchRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索模型…"
            spellCheck={false}
          />
        </div>

        {!hasModels ? (
          <div className="model-menu-empty">
            <p>还没有检测到可用模型。</p>
            <button
              type="button"
              className="btn primary full"
              onClick={() => {
                onClose()
                onOpenSettings()
              }}
            >
              配置模型来源
            </button>
          </div>
        ) : (
          <div className="model-groups">
            {groups.map((connection) => (
              <section className="model-group" key={connection.id}>
                <div className="model-group-head">
                  <b>{connection.name || '模型来源'}</b>
                  {connection.host ? <small>{connection.host}</small> : null}
                  {connection.id === activeConnectionId ? (
                    <span className="model-group-active">当前</span>
                  ) : null}
                </div>
                <div className="model-options">
                  {connection.models.map((model) => {
                    const active =
                      connection.id === activeConnectionId &&
                      model === selectedModel
                    return (
                      <button
                        key={`${connection.id}:${model}`}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        className={`model-option${active ? ' is-active' : ''}`}
                        onClick={() => choose(connection.id, model)}
                      >
                        <span className="model-option-text">
                          <b>{model}</b>
                        </span>
                        {active ? <Check size={15} /> : null}
                      </button>
                    )
                  })}
                </div>
              </section>
            ))}
            {!groups.length ? (
              <div className="model-menu-empty">
                <p>没有匹配的模型。</p>
              </div>
            ) : null}
          </div>
        )}

        <div className="model-footer">
          <div className="model-footer-row model-effort-row">
            <span className="model-footer-label">
              <span>Effort</span>
              <small>作用于当前选中的模型</small>
            </span>
            <div className="model-effort-control">
              <input
                type="range"
                min="0"
                max={EFFORTS.length - 1}
                step="1"
                value={effortIndex}
                className="model-slider"
                aria-label="Effort"
                onChange={(event) =>
                  onChange({ effort: EFFORTS[Number(event.target.value)] })
                }
              />
              <span className="model-effort-value">
                {EFFORT_LABELS[effort]}
              </span>
            </div>
          </div>

          <div className="model-footer-row">
            <span className="model-footer-label">
              <span>Ultracode</span>
              <small>动态多 agent 编排</small>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(config?.ultracode)}
              className={`switch${config?.ultracode ? ' is-on' : ''}`}
              onClick={() => onChange({ ultracode: !config?.ultracode })}
            >
              <span className="switch-knob" />
            </button>
          </div>

          <button
            type="button"
            className="model-config"
            onClick={() => {
              onClose()
              onOpenSettings()
            }}
          >
            <Settings2 size={13} />
            管理模型来源
          </button>
        </div>
      </div>
    </>,
    document.body,
  )
}
