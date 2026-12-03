import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertTriangle,
  LoaderCircle,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Wifi,
} from 'lucide-react'
import ModelSelect from './ModelSelect.jsx'

export default function ProviderSettings({
  provider,
  claude,
  onSaveConnection,
  onDeleteConnection,
  onSetActiveModel,
}) {
  const [form, setForm] = useState(null)
  const [probe, setProbe] = useState({ status: 'idle', message: '' })
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [deleteTarget, setDeleteTarget] = useState(null)
  const formRef = useRef(null)

  const connections = provider?.connections || []
  const claudeConnection =
    connections.find((item) => item.id === 'claude') || {
      id: 'claude',
      name: 'Claude Code 配置',
      host: claude?.host || '',
      models: claude?.model ? [claude.model] : [],
      hasToken: Boolean(claude?.hasAuth),
    }
  const customConnections = connections.filter((item) => item.id !== 'claude')
  const activeId = provider?.activeConnectionId || 'none'

  const showMessage = (text) => {
    setMessage(text)
  }

  const openNew = () => {
    setForm({
      id: '',
      name: '',
      baseUrl: '',
      token: '',
      models: [],
      model: '',
    })
    setProbe({ status: 'idle', message: '' })
    setMessage('')
    window.setTimeout(() => formRef.current?.scrollIntoView({ block: 'nearest' }), 0)
  }

  const openEdit = (connection) => {
    setForm({
      id: connection.id,
      name: connection.name || '',
      baseUrl: connection.baseUrl || '',
      token: '',
      models: connection.models || [],
      model:
        activeId === connection.id
          ? provider?.selectedModel || connection.models?.[0] || ''
          : connection.models?.[0] || '',
    })
    setProbe(
      (connection.models || []).length
        ? {
            status: 'cached',
            message: `已保存 · ${connection.models.length} 个模型`,
          }
        : { status: 'idle', message: '' },
    )
    setMessage('')
    window.setTimeout(() => formRef.current?.scrollIntoView({ block: 'nearest' }), 0)
  }

  const closeForm = () => {
    setForm(null)
    setProbe({ status: 'idle', message: '' })
  }

  const updateField = (patch) => {
    setForm((prev) => (prev ? { ...prev, ...patch } : prev))
    if (probe.status === 'ok' || probe.status === 'cached') {
      setProbe({ status: 'dirty', message: '连接信息已修改，请重新检测' })
    }
    setMessage('')
  }

  const detect = async () => {
    if (!form) return
    setBusy(true)
    setProbe({ status: 'testing', message: '正在检测连接和模型列表…' })
    setMessage('')
    try {
      const result = await window.holo.probeProvider({
        connectionId: form.id || undefined,
        baseUrl: form.baseUrl,
        token: form.token,
        model: form.model,
      })
      if (result && result.ok) {
        const models = Array.isArray(result.models) ? result.models : []
        setForm((prev) =>
          prev
            ? {
                ...prev,
                models,
                model: prev.model || models[0] || '',
              }
            : prev,
        )
        setProbe({
          status: 'ok',
          message: models.length
            ? `已连接 · 发现 ${models.length} 个模型`
            : '已连接，但没有返回模型列表',
          inference: result.inference,
        })
      } else {
        setProbe({
          status: 'error',
          message: (result && result.error) || '连接失败，请检查 URL 和 Key',
        })
      }
    } catch (error) {
      setProbe({
        status: 'error',
        message: String((error && error.message) || error),
      })
    } finally {
      setBusy(false)
    }
  }

  const save = async () => {
    if (!form) return
    if (!form.baseUrl.trim()) {
      showMessage('请填写 Base URL')
      return
    }
    if (!form.token.trim() && !form.id) {
      showMessage('新连接需要填写 API Key')
      return
    }
    setBusy(true)
    const result = await onSaveConnection({
      id: form.id || undefined,
      name: form.name.trim(),
      baseUrl: form.baseUrl,
      token: form.token,
      models: form.models,
      model: form.model || form.models[0] || '',
    })
    setBusy(false)
    if (result && result.ok) {
      showMessage('已保存并设为当前来源')
      closeForm()
    } else {
      showMessage((result && result.error) || '保存失败')
    }
  }

  const useConnection = async (connection) => {
    if (!connection) return
    const model =
      connection.id === activeId
        ? provider?.selectedModel || connection.models?.[0] || ''
        : connection.models?.[0] || ''
    const result = await onSetActiveModel({
      connectionId: connection.id,
      model,
    })
    if (result && result.ok) showMessage(`已切换到 ${connection.name}`)
    else showMessage((result && result.error) || '切换失败')
  }

  return (
    <section className="settings-section provider-settings">
      <div className="settings-heading">模型接入</div>

      <div className="connection-card is-claude">
        <div className="connection-card-main">
          <div className="connection-title">
            <span className="connection-kind">CLAUDE CODE</span>
            <b>{claudeConnection.name}</b>
            {activeId === 'claude' ? (
              <span className="connection-active">当前</span>
            ) : null}
          </div>
          <div className="connection-meta">
            <span>{claudeConnection.models?.[0] || claude?.model || '未检测到模型'}</span>
            {claudeConnection.host ? <span>{claudeConnection.host}</span> : null}
            <span className={claudeConnection.hasToken ? 'ok' : 'warn'}>
              {claudeConnection.hasToken ? '凭据已找到' : '凭据未找到'}
            </span>
          </div>
        </div>
        <button
          type="button"
          className="btn ghost"
          onClick={() => useConnection(claudeConnection)}
          disabled={!claudeConnection.hasToken}
        >
          {activeId === 'claude' ? '已使用' : '使用'}
        </button>
      </div>

      <div className="connection-list-head">
        <span>自定义来源</span>
        <button type="button" className="connection-add" onClick={openNew}>
          <Plus size={11} /> 添加连接
        </button>
      </div>

      {customConnections.length ? (
        <div className="connection-list">
          {customConnections.map((connection) => (
            <div
              className={`connection-card${
                activeId === connection.id ? ' is-active' : ''
              }`}
              key={connection.id}
            >
              <div className="connection-card-main">
                <div className="connection-title">
                  <span className="connection-kind">
                    {connection.hasToken ? 'CUSTOM' : 'NO KEY'}
                  </span>
                  <b>{connection.name}</b>
                  {activeId === connection.id ? (
                    <span className="connection-active">当前</span>
                  ) : null}
                </div>
                <div className="connection-meta">
                  <span>{connection.host || connection.baseUrl || '—'}</span>
                  <span>{connection.models?.length || 0} 个模型</span>
                </div>
              </div>
              <div className="connection-actions">
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => useConnection(connection)}
                  disabled={!connection.models?.length}
                >
                  {activeId === connection.id ? '已使用' : '使用'}
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  title="编辑连接"
                  onClick={() => openEdit(connection)}
                >
                  <Pencil size={13} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  title="删除连接"
                  onClick={() => setDeleteTarget(connection)}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="settings-note">
          还没有自定义来源。添加 Kimi、GLM、DeepSeek 等连接后，它们的模型会一起出现在标题栏的模型菜单里。
        </p>
      )}

      {form ? (
        <div className="connection-form" ref={formRef}>
          <div className="connection-form-head">
            <b>{form.id ? '编辑连接' : '添加连接'}</b>
            <span className={`provider-status is-${probe.status}`}>
              {probe.status === 'testing' ? (
                <LoaderCircle size={10} className="spin" />
              ) : probe.status === 'ok' || probe.status === 'cached' ? (
                <Wifi size={10} />
              ) : probe.status === 'error' ? (
                <AlertTriangle size={10} />
              ) : null}
              {probe.status === 'testing'
                ? '检测中'
                : probe.status === 'ok'
                  ? '已连接'
                  : probe.status === 'cached'
                    ? '已保存'
                    : probe.status === 'error'
                      ? '连接失败'
                      : '未检测'}
            </span>
          </div>
          <div className="provider-form provider-form-flat">
            <label className="field">
              <span>名称（可选）</span>
              <input
                value={form.name}
                onChange={(event) => updateField({ name: event.target.value })}
                placeholder="例如 Kimi / GLM / DeepSeek"
                spellCheck={false}
              />
            </label>
            <label className="field">
              <span>Base URL</span>
              <input
                value={form.baseUrl}
                onChange={(event) =>
                  updateField({ baseUrl: event.target.value })
                }
                placeholder="https://api.example.com/v1"
                spellCheck={false}
              />
            </label>
            <label className="field">
              <span>API Key</span>
              <input
                type="password"
                value={form.token}
                onChange={(event) => updateField({ token: event.target.value })}
                placeholder={form.id ? '已保存，留空不修改' : 'sk-...'}
                spellCheck={false}
                autoComplete="off"
              />
            </label>
          </div>
          <div className="provider-actions provider-actions-left">
            <button
              type="button"
              className="btn primary"
              onClick={detect}
              disabled={busy || !form.baseUrl.trim()}
            >
              {busy && probe.status === 'testing' ? (
                <LoaderCircle size={13} className="spin" />
              ) : (
                <RefreshCw size={13} />
              )}
              {busy && probe.status === 'testing' ? '检测中…' : '检测连通性'}
            </button>
            <button
              type="button"
              className="btn ghost"
              onClick={save}
              disabled={busy || !form.baseUrl.trim()}
            >
              保存连接
            </button>
            <button type="button" className="btn ghost" onClick={closeForm}>
              取消
            </button>
          </div>
          {probe.message ? (
            <div className={`provider-message is-${probe.status}`}>
              <span>{probe.message}</span>
            </div>
          ) : null}
          {probe.inference && !probe.inference.ok ? (
            <div className="provider-warning">
              推理测试未通过：
              {probe.inference.error || `HTTP ${probe.inference.status}`}
            </div>
          ) : null}
          {form.models.length ? (
            <label className="field">
              <span>默认模型</span>
              <ModelSelect
                value={form.model}
                onChange={(model) =>
                  setForm((prev) => (prev ? { ...prev, model } : prev))
                }
                models={form.models}
                placeholder="选择或输入模型 ID"
              />
            </label>
          ) : null}
          {form.models.length ? (
            <p className="settings-note">
              已发现 {form.models.length} 个模型。保存后可在标题栏模型菜单里随时切换。
            </p>
          ) : null}
        </div>
      ) : null}

      {message ? <div className="provider-message is-info">{message}</div> : null}

      {deleteTarget
        ? createPortal(
            <div
              className="overlay"
              role="dialog"
              aria-modal="true"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) setDeleteTarget(null)
              }}
            >
              <div className="dialog-card confirm-card is-danger">
                <div className="confirm-mark">
                  <Trash2 size={18} />
                </div>
                <div className="confirm-title">删除连接</div>
                <p className="dialog-copy">
                  「{deleteTarget.name}」和它保存的模型列表会从本机移除。
                  不会删除远端服务里的模型。
                </p>
                <div className="dialog-actions">
                  <button
                    type="button"
                    className="btn ghost"
                    autoFocus
                    onClick={() => setDeleteTarget(null)}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    className="btn danger"
                    onClick={async () => {
                      const target = deleteTarget
                      setDeleteTarget(null)
                      setBusy(true)
                      try {
                        const result = await onDeleteConnection?.(target.id)
                        if (result && result.ok) {
                          showMessage('已删除连接，模型列表已更新')
                        } else {
                          showMessage(
                            (result && result.error) || '删除失败',
                          )
                        }
                      } finally {
                        setBusy(false)
                      }
                    }}
                  >
                    删除连接
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </section>
  )
}
