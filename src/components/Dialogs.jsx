import { useEffect, useMemo, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FolderOpen,
  Loader2,
  Moon,
  Monitor,
  ShieldQuestion,
  Sun,
  X,
} from 'lucide-react'
import { version } from '../../package.json'
import { prettyJson, toolMeta } from '../lib/tools.js'
import ProviderSettingsPanel from './ProviderSettings.jsx'

export function PermissionDialog({ request, pendingCount = 1, onRespond }) {
  const meta = toolMeta(request.toolName)
  const input = request.input || {}
  const preview = useMemo(() => {
    if (typeof input.command === 'string') return input.command
    if (typeof input.file_path === 'string') return input.file_path
    if (typeof input.url === 'string') return input.url
    if (typeof input.pattern === 'string') return input.pattern
    return ''
  }, [input])

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onRespond('deny')
      if (event.key === 'Enter' && !event.isComposing) onRespond('allow')
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onRespond])

  return (
    <div className="overlay" role="dialog" aria-modal="true">
      <div className="dialog-card permission-card">
        <div className="dialog-head">
          <div className="dialog-title">
            <ShieldQuestion size={18} />
            <span>需要你的许可</span>
          </div>
          <span className="tool-label" data-horo-kind={meta.kind}>
            {meta.label}
          </span>
        </div>

        <p className="dialog-copy">
          Claude Code 想调用 <b>{request.toolName}</b>。确认这一步是否放行。
        </p>
        {pendingCount > 1 ? (
          <p className="dialog-copy permission-queue-note">
            还有 {pendingCount - 1} 个工具请求在排队，确认这一个后会继续弹出。
          </p>
        ) : null}

        {preview ? (
          <pre className="permission-preview">{preview}</pre>
        ) : null}

        <details className="permission-json">
          <summary>查看完整参数</summary>
          <pre>{prettyJson(input)}</pre>
        </details>

        <div className="dialog-actions">
          <button
            type="button"
            className="btn ghost danger-text"
            onClick={() => onRespond('deny')}
          >
            拒绝
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={() => onRespond('allow-session')}
          >
            本会话都允许
          </button>
          <button
            type="button"
            className="btn primary"
            autoFocus
            onClick={() => onRespond('allow')}
          >
            允许一次
          </button>
        </div>
        <div className="dialog-footnote">
          Enter 允许一次 · Esc 拒绝
        </div>
      </div>
    </div>
  )
}

export function ConfirmDialog({
  title = '确认',
  message,
  note,
  confirmLabel = '确认',
  danger = false,
  onCancel,
  onConfirm,
}) {
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onCancel()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onCancel])

  return (
    <div
      className="overlay"
      role="dialog"
      aria-modal="true"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel()
      }}
    >
      <div className={`dialog-card confirm-card${danger ? ' is-danger' : ''}`}>
        <div className="confirm-mark">
          <AlertTriangle size={18} />
        </div>
        <div className="confirm-title">{title}</div>
        <p className="dialog-copy">{message}</p>
        {note ? <p className="confirm-note">{note}</p> : null}
        <div className="dialog-actions">
          <button type="button" className="btn ghost" autoFocus onClick={onCancel}>
            取消
          </button>
          <button
            type="button"
            className={`btn ${danger ? 'danger' : 'primary'}`}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

function formatBytes(value) {
  const number = Number(value) || 0
  if (number < 1024) return `${number} B`
  if (number < 1024 * 1024) return `${(number / 1024).toFixed(1)} KB`
  if (number < 1024 * 1024 * 1024) {
    return `${(number / 1024 / 1024).toFixed(1)} MB`
  }
  return `${(number / 1024 / 1024 / 1024).toFixed(2)} GB`
}

export function UpdateDialog({ info, onClose, onOpen }) {
  const canDownload = Boolean(info.canDownload && info.downloadUrl)
  const [phase, setPhase] = useState('idle')
  const [progress, setProgress] = useState({
    received: 0,
    total: Number(info.downloadSize) || 0,
  })
  const [filePath, setFilePath] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    const off = window.holo.onUpdateProgress?.((event) => {
      if (!event) return
      if (event.stage === 'downloading') {
        setPhase('downloading')
        setProgress({
          received: Number(event.received) || 0,
          total: Number(event.total) || Number(info.downloadSize) || 0,
        })
      } else if (event.stage === 'done') {
        setPhase('ready')
        setFilePath(event.filePath || '')
        setProgress({
          received: Number(event.received) || 0,
          total: Number(event.total) || 0,
        })
      } else if (event.stage === 'error') {
        setPhase('error')
        setError(event.error || '下载失败')
      } else if (event.stage === 'cancelled') {
        setPhase('idle')
        setProgress({ received: 0, total: Number(info.downloadSize) || 0 })
      }
    })
    return () => {
      if (typeof off === 'function') off()
    }
  }, [info.downloadSize])

  const cancelDownload = () => {
    window.holo.cancelUpdateDownload?.().catch(() => {})
  }

  const close = () => {
    if (phase === 'downloading') cancelDownload()
    onClose()
  }

  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== 'Escape') return
      if (phase === 'downloading') cancelDownload()
      onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [phase, onClose])

  const startDownload = async () => {
    setError('')
    setPhase('downloading')
    setProgress({ received: 0, total: Number(info.downloadSize) || 0 })
    try {
      const result = await window.holo.downloadUpdate({
        url: info.downloadUrl,
        version: info.latest,
        size: info.downloadSize,
      })
      if (result && result.ok) {
        setFilePath(result.filePath || '')
        setPhase('ready')
      } else if (!result?.cancelled) {
        setError((result && result.error) || '下载失败')
        setPhase('error')
      }
    } catch (err) {
      setError(String((err && err.message) || err))
      setPhase('error')
    }
  }

  const install = async () => {
    if (!filePath) return
    setPhase('installing')
    setError('')
    try {
      const result = await window.holo.installUpdate({ filePath })
      if (!result || !result.ok) {
        setError((result && result.error) || '启动安装程序失败')
        setPhase('error')
      }
    } catch (err) {
      setError(String((err && err.message) || err))
      setPhase('error')
    }
  }

  const total = progress.total || Number(info.downloadSize) || 0
  const percent = total
    ? Math.min(100, Math.round((progress.received / total) * 100))
    : null

  return (
    <div
      className="overlay"
      role="dialog"
      aria-modal="true"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && phase !== 'installing') {
          close()
        }
      }}
    >
      <div className="dialog-card update-card">
        <div className="update-head">
          <div className="update-mark">
            {phase === 'ready' ? (
              <CheckCircle2 size={18} />
            ) : phase === 'downloading' || phase === 'installing' ? (
              <Loader2 size={18} className="spin" />
            ) : (
              <Download size={18} />
            )}
          </div>
          <div>
            <div className="update-title">
              {phase === 'downloading'
                ? '正在下载更新'
                : phase === 'ready'
                  ? '更新已下载'
                  : phase === 'installing'
                    ? '正在启动安装'
                    : '发现新版本'}
            </div>
            <div className="update-version">
              v{info.current} <span>→</span> v{info.latest}
            </div>
          </div>
        </div>

        {info.notes ? (
          <div className="update-notes">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                a({ href, children, ...props }) {
                  return (
                    <a
                      {...props}
                      href={href}
                      onClick={(event) => {
                        event.preventDefault()
                        if (href) window.holo.openExternal?.(href)
                      }}
                    >
                      {children}
                    </a>
                  )
                },
              }}
            >
              {info.notes}
            </ReactMarkdown>
          </div>
        ) : (
          <p className="dialog-copy">新版本已经发布，可以直接在应用内下载安装。</p>
        )}

        {phase === 'downloading' ? (
          <div className="update-progress">
            <div className="update-progress-track">
              <div
                className={`update-progress-fill${percent == null ? ' is-indeterminate' : ''}`}
                style={percent == null ? undefined : { width: `${percent}%` }}
              />
            </div>
            <div className="update-progress-meta">
              <span>
                {percent == null ? '正在下载…' : `正在下载 ${percent}%`}
              </span>
              <span>
                {formatBytes(progress.received)}
                {total ? ` / ${formatBytes(total)}` : ''}
              </span>
            </div>
          </div>
        ) : null}

        {phase === 'ready' ? (
          <div className="update-ready">
            <CheckCircle2 size={14} />
            <span>
              更新包已下载。点击「安装更新」会启动安装程序并退出当前应用。
            </span>
          </div>
        ) : null}

        {phase === 'installing' ? (
          <div className="update-ready">
            <Loader2 size={14} className="spin" />
            <span>正在启动安装程序，应用即将退出…</span>
          </div>
        ) : null}

        {error ? (
          <div className="update-error">
            <AlertTriangle size={14} />
            <span>{error}</span>
          </div>
        ) : null}

        <div className="dialog-actions">
          {phase === 'downloading' ? (
            <button type="button" className="btn ghost" onClick={close}>
              取消下载
            </button>
          ) : phase === 'installing' ? null : (
            <button type="button" className="btn ghost" onClick={close}>
              稍后
            </button>
          )}
          {phase === 'downloading' ? null : phase === 'ready' ? (
            <button
              type="button"
              className="btn primary"
              onClick={install}
            >
              <Download size={13} />
              安装更新
            </button>
          ) : phase === 'installing' ? null : phase === 'error' ? (
            canDownload ? (
              <button
                type="button"
                className="btn primary"
                onClick={startDownload}
              >
                重新下载
              </button>
            ) : (
              <button type="button" className="btn primary" onClick={onOpen}>
                打开下载页
              </button>
            )
          ) : canDownload ? (
            <button
              type="button"
              className="btn primary"
              onClick={startDownload}
            >
              <Download size={13} />
              下载并更新
            </button>
          ) : (
            <button type="button" className="btn primary" onClick={onOpen}>
              打开下载页
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function Toggle({ checked, onChange, label, description }) {
  return (
    <div className="setting-row">
      <div className="setting-text">
        <div className="setting-label">{label}</div>
        {description ? (
          <div className="setting-desc">{description}</div>
        ) : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        className={`switch${checked ? ' is-on' : ''}`}
        onClick={() => onChange(!checked)}
      >
        <span className="switch-knob" />
      </button>
    </div>
  )
}

function TraySettings({ config, onChange }) {
  const value = ['ask', 'tray', 'window'].includes(config.trayBehavior)
    ? config.trayBehavior
    : 'ask'
  return (
    <section className="settings-section">
      <div className="settings-heading">窗口行为</div>
      <div className="segmented tray-segmented">
        <button
          type="button"
          className={value === 'ask' ? 'is-active' : ''}
          onClick={() => onChange({ trayBehavior: 'ask' })}
        >
          每次询问
        </button>
        <button
          type="button"
          className={value === 'tray' ? 'is-active' : ''}
          onClick={() => onChange({ trayBehavior: 'tray' })}
        >
          收进托盘
        </button>
        <button
          type="button"
          className={value === 'window' ? 'is-active' : ''}
          onClick={() => onChange({ trayBehavior: 'window' })}
        >
          任务栏 / 退出
        </button>
      </div>
      <p className="settings-note">
        「收进托盘」时最小化或关闭窗口不会退出，可从任务栏右下角的托盘图标重新打开或退出。首次操作会询问一次。
      </p>
    </section>
  )
}

function ProxySettings({ config, onChange }) {
  const proxy = config.proxy || { enabled: false, url: '' }
  const update = (patch) => onChange({ proxy: { ...proxy, ...patch } })
  return (
    <section className="settings-section">
      <div className="settings-heading">网络代理</div>
      <Toggle
        label="Claude Code 使用 HTTP 代理"
        description="WebFetch 的域名安全检查由 Claude Code 子进程发起，不会自动读取 Windows 系统代理。"
        checked={Boolean(proxy.enabled)}
        onChange={(value) => update({ enabled: value })}
      />
      <label className="field proxy-field">
        <span>代理地址</span>
        <input
          value={proxy.url || ''}
          onChange={(event) => update({ url: event.target.value })}
          placeholder="http://127.0.0.1:7897"
          spellCheck={false}
        />
      </label>
      <p className="settings-note">
        会同时作用于 Claude Code 子进程和内置 PowerShell。内置浏览器仍使用
        Chromium 的代理设置。WebSearch 由网关服务端执行，代理无法补齐这部分能力。
      </p>
    </section>
  )
}

export function SettingsDialog({
  config,
  provider,
  claude,
  onClose,
  onChange,
  onPickFolder,
  onSaveConnection,
  onDeleteConnection,
  onSetActiveModel,
  onCheckUpdates,
  updateChecking,
}) {
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const mode = config.theme || 'dark'

  return (
    <div
      className="overlay"
      role="dialog"
      aria-modal="true"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="dialog-card settings-card">
        <div className="dialog-head">
          <div className="dialog-title">
            <span>设置</span>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            title="关闭"
          >
            <X size={16} />
          </button>
        </div>

        <section className="settings-section">
          <div className="settings-heading">外观</div>
          <div className="segmented">
            <button
              type="button"
              className={mode === 'light' ? 'is-active' : ''}
              onClick={() => onChange({ theme: 'light' })}
            >
              <Sun size={14} /> 浅色
            </button>
            <button
              type="button"
              className={mode === 'dark' ? 'is-active' : ''}
              onClick={() => onChange({ theme: 'dark' })}
            >
              <Moon size={14} /> 深色
            </button>
            <button
              type="button"
              className={mode === 'system' ? 'is-active' : ''}
              onClick={() => onChange({ theme: 'system' })}
            >
              <Monitor size={14} /> 跟随系统
            </button>
          </div>
          <div className="theme-swatches" aria-hidden="true">
            <div className="swatch swatch-light">
              <span>麦秋晨光</span>
            </div>
            <div className="swatch swatch-dark">
              <span>星夜麦田</span>
            </div>
          </div>
        </section>

        <section className="settings-section">
          <div className="settings-heading">启动</div>
          <Toggle
            label="开场动画"
            description="12 秒狼眼片头，任意键跳过。下次启动生效。"
            checked={config.boot !== false}
            onChange={(value) => onChange({ boot: value })}
          />
          <Toggle
            label="开场音效"
            description="默认关闭；片头右下角也可以随时开关。"
            checked={Boolean(config.bootSound)}
            onChange={(value) => onChange({ bootSound: value })}
          />
        </section>

        <TraySettings config={config} onChange={onChange} />

        <ProxySettings config={config} onChange={onChange} />

        <section className="settings-section">
          <div className="settings-heading">工作目录</div>
          <div className="folder-row">
            <div className="folder-path" title={config.lastCwd || ''}>
              {config.lastCwd || '尚未选择'}
            </div>
            <button
              type="button"
              className="btn ghost"
              onClick={onPickFolder}
            >
              <FolderOpen size={14} /> 选择
            </button>
          </div>
          <p className="settings-note">
            修改目录会开启一个新的 Claude Code 会话。
          </p>
        </section>

        <ProviderSettingsPanel
          provider={provider || {
            source: 'none',
            connections: [],
            activeConnectionId: 'none',
            selectedModel: '',
            claude,
          }}
          claude={claude}
          onSaveConnection={onSaveConnection}
          onDeleteConnection={onDeleteConnection}
          onSetActiveModel={onSetActiveModel}
        />

        <section className="settings-section">
          <div className="settings-heading">关于与更新</div>
          <div className="update-row">
            <span>当前版本 v{version}</span>
            <button
              type="button"
              className="btn ghost"
              onClick={onCheckUpdates}
              disabled={updateChecking}
            >
              {updateChecking ? '检查中…' : '检查更新'}
            </button>
          </div>
          <Toggle
            checked={config.autoCheckUpdates !== false}
            onChange={(value) => onChange({ autoCheckUpdates: value })}
            label="启动时自动检查更新"
            description="启动后静默检查 GitHub Release；发现新版本会弹出主题提示，可直接在应用内下载安装包。"
          />
          <p className="settings-note">
            检查更新不会强制安装；下载和安装都由你确认。
          </p>
        </section>

        <div className="settings-footer">
          <span>Holo · Claude Code {version ? `v${version}` : ''}</span>
          <span>赫萝主题素材仅供个人使用</span>
        </div>
      </div>
    </div>
  )
}
