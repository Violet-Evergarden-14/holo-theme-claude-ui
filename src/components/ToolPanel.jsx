import { useEffect, useMemo, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  ArrowUpRight,
  Code2,
  ExternalLink,
  Eye,
  FileText,
  Globe2,
  Loader2,
  Minus,
  Pencil,
  Plus,
  Save,
  SquareTerminal,
  Terminal as TerminalIcon,
  Workflow,
  Wrench,
  X,
} from 'lucide-react'
import DOMPurify from 'dompurify'
import JSZip from 'jszip'
import TerminalView from './TerminalView.jsx'
import BrowserView from './BrowserView.jsx'
import PdfPreview from './PdfPreview.jsx'
import WorkspaceMenu from './WorkspaceMenu.jsx'
import WorkflowPanel from './WorkflowPanel.jsx'
import CopyButton, { textFromChildren } from './CopyButton.jsx'
import { basename } from '../lib/tools.js'

/**
 * Office documents are untrusted input. The renderer can reach file and
 * terminal IPC, so never inject HTML from a document without scrubbing it.
 * Links are reduced to plain text (no navigation out of the app), and only
 * inline images from data: URLs survive.
 */
function sanitizeOfficeHtml(html) {
  if (!html) return ''
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['style', 'link', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'a'],
    ALLOWED_URI_REGEXP: /^(?:data:image\/(?:png|jpe?g|gif|webp|bmp);base64,|#)/i,
  })
}

function formatSize(size) {
  if (!size) return '0 B'
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / 1024 / 1024).toFixed(1)} MB`
}

function ImagePreview({ src, alt }) {
  const [zoom, setZoom] = useState(1)
  const clamp = (value) => Math.min(4, Math.max(0.25, value))
  return (
    <div className="image-preview">
      <div className="image-preview-bar">
        <button
          type="button"
          className="icon-btn"
          title="缩小"
          onClick={() => setZoom((value) => clamp(value - 0.25))}
        >
          <Minus size={13} />
        </button>
        <span>{Math.round(zoom * 100)}%</span>
        <button
          type="button"
          className="icon-btn"
          title="放大"
          onClick={() => setZoom((value) => clamp(value + 0.25))}
        >
          <Plus size={13} />
        </button>
        <button
          type="button"
          className="btn ghost image-fit"
          onClick={() => setZoom(1)}
        >
          适应宽度
        </button>
      </div>
      <div className="image-preview-stage">
        <img
          src={src}
          alt={alt}
          draggable={false}
          style={{ width: `${zoom * 100}%` }}
        />
      </div>
    </div>
  )
}

function columnName(index) {
  let name = ''
  let value = index + 1
  while (value > 0) {
    const remainder = (value - 1) % 26
    name = String.fromCharCode(65 + remainder) + name
    value = Math.floor((value - 1) / 26)
  }
  return name
}

function DocxEditor({ html, cwd, rel, panelActive = true }) {
  const editorRef = useRef(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const safeHtml = useMemo(() => sanitizeOfficeHtml(html), [html])

  useEffect(() => {
    if (editorRef.current) editorRef.current.innerHTML = safeHtml
    setDirty(false)
    setMessage('')
  }, [safeHtml])

  const save = async () => {
    if (!dirty || !panelActive) return
    setSaving(true)
    setMessage('')
    const result = await window.holo.saveOffice({
      cwd,
      rel,
      kind: 'docx',
      html: sanitizeOfficeHtml(editorRef.current?.innerHTML || ''),
    })
    setSaving(false)
    if (result && result.ok) {
      setDirty(false)
      setMessage('已保存到原文件')
    } else {
      setMessage((result && result.error) || '保存失败')
    }
  }

  const saveRef = useRef(save)
  saveRef.current = save
  useEffect(() => {
    const onSave = (event) => {
      if (!panelActive) return
      if (event.detail?.rel && event.detail.rel !== rel) return
      saveRef.current?.()
    }
    const onKey = (event) => {
      if (!panelActive) return
      if (!editorRef.current || editorRef.current.offsetParent === null) return
      if (!dirty) return
      if ((event.ctrlKey || event.metaKey) && event.key === 's') {
        event.preventDefault()
        saveRef.current?.()
      }
    }
    document.addEventListener('holo:office-save', onSave)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('holo:office-save', onSave)
      document.removeEventListener('keydown', onKey)
    }
  }, [rel, panelActive, dirty])

  return (
    <div className="office-editor">
      <div className="office-editor-bar">
        <span>可直接编辑；保存时会按当前版式重建 .docx</span>
        {message ? <b>{message}</b> : null}
        <button
          type="button"
          className="btn primary"
          disabled={!dirty || saving}
          onClick={save}
        >
          <Save size={13} />
          {saving ? '保存中…' : '保存'}
        </button>
      </div>
      <div
        ref={editorRef}
        className="office-doc office-doc-edit"
        contentEditable
        suppressContentEditableWarning
        spellCheck={false}
        onInput={() => {
          setDirty(true)
          setMessage('')
        }}
        onPaste={(event) => {
          event.preventDefault()
          const html = event.clipboardData?.getData('text/html')
          const text = event.clipboardData?.getData('text/plain') || ''
          if (html) {
            document.execCommand('insertHTML', false, sanitizeOfficeHtml(html))
          } else {
            document.execCommand('insertText', false, text)
          }
        }}
        onDrop={(event) => event.preventDefault()}
      />
    </div>
  )
}

function XlsxEditor({ sheets, cwd, rel, panelActive = true }) {
  const [local, setLocal] = useState(() =>
    sheets.map((sheet) => ({
      ...sheet,
      rows: sheet.rows.map((row) => [...row]),
    })),
  )
  const [active, setActive] = useState(0)
  const [changes, setChanges] = useState({})
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const rootRef = useRef(null)

  const sheet = local[active]
  const rows = sheet?.rows || []
  const cols = Math.min(
    40,
    Math.max(1, sheet?.colCount || rows[0]?.length || 1),
  )
  const dirty = Object.keys(changes).length > 0

  const updateCell = (rowIndex, colIndex, value) => {
    const addr = `${columnName(colIndex)}${rowIndex + 1}`
    const original = String(sheets[active]?.rows?.[rowIndex]?.[colIndex] ?? '')
    const originalType =
      sheets[active]?.types?.[rowIndex]?.[colIndex] || 'string'
    let nextValue = value
    if (value !== original) {
      if (originalType === 'number') {
        const number = Number(value)
        if (value.trim() !== '' && Number.isFinite(number)) nextValue = number
      } else if (originalType === 'boolean') {
        const lower = value.trim().toLowerCase()
        if (lower === 'true' || lower === 'false') nextValue = lower === 'true'
      }
    }
    setLocal((prev) =>
      prev.map((item, index) => {
        if (index !== active) return item
        const nextRows = item.rows.map((row) => [...row])
        nextRows[rowIndex][colIndex] = value
        return { ...item, rows: nextRows }
      }),
    )
    setChanges((prev) => {
      const sheetChanges = { ...(prev[sheet.name] || {}) }
      if (value === original) delete sheetChanges[addr]
      else sheetChanges[addr] = nextValue
      const next = { ...prev }
      if (Object.keys(sheetChanges).length) next[sheet.name] = sheetChanges
      else delete next[sheet.name]
      return next
    })
    setMessage('')
  }

  const save = async () => {
    if (!dirty || !panelActive) return
    setSaving(true)
    setMessage('')
    const payloadSheets = Object.entries(changes).map(([name, cells]) => ({
      name,
      cells: Object.entries(cells).map(([addr, value]) => ({
        addr,
        value,
      })),
    }))
    const result = await window.holo.saveOffice({
      cwd,
      rel,
      kind: 'xlsx',
      sheets: payloadSheets,
    })
    setSaving(false)
    if (result && result.ok) {
      setChanges({})
      setMessage('已保存到原文件')
    } else {
      setMessage((result && result.error) || '保存失败')
    }
  }

  const saveRef = useRef(save)
  saveRef.current = save
  useEffect(() => {
    const onSave = (event) => {
      if (!panelActive) return
      if (event.detail?.rel && event.detail.rel !== rel) return
      saveRef.current?.()
    }
    const onKey = (event) => {
      if (!panelActive) return
      if (!rootRef.current || rootRef.current.offsetParent === null) return
      if (!dirty) return
      if ((event.ctrlKey || event.metaKey) && event.key === 's') {
        event.preventDefault()
        saveRef.current?.()
      }
    }
    document.addEventListener('holo:office-save', onSave)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('holo:office-save', onSave)
      document.removeEventListener('keydown', onKey)
    }
  }, [rel, panelActive, dirty])

  return (
    <div className="xlsx-editor" ref={rootRef}>
      <div className="office-editor-bar">
        <span>
          {sheet?.truncated
            ? '只显示前 300 行 / 40 列，且编辑后保存会重写工作簿'
            : '点击单元格直接编辑'}
        </span>
        {message ? <b>{message}</b> : null}
        <button
          type="button"
          className="btn primary"
          disabled={!dirty || saving}
          onClick={save}
        >
          <Save size={13} />
          {saving ? '保存中…' : '保存'}
        </button>
      </div>
      <div className="xlsx-sheet-tabs">
        {local.map((item, index) => (
          <button
            key={item.name}
            type="button"
            className={`xlsx-sheet-tab${index === active ? ' is-active' : ''}`}
            onClick={() => setActive(index)}
          >
            {item.name}
          </button>
        ))}
      </div>
      <div className="xlsx-scroll">
        <table className="xlsx-table">
          <thead>
            <tr>
              <th className="xlsx-corner" />
              {Array.from({ length: cols }, (_, index) => (
                <th key={index}>{columnName(index)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                <th>{rowIndex + 1}</th>
                {Array.from({ length: cols }, (_, colIndex) => (
                  <td key={colIndex}>
                    <input
                      defaultValue={row[colIndex] ?? ''}
                      key={`${active}-${rowIndex}-${colIndex}-${row[colIndex] ?? ''}`}
                      spellCheck={false}
                      onBlur={(event) =>
                        updateCell(rowIndex, colIndex, event.target.value)
                      }
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault()
                          event.currentTarget.blur()
                        }
                      }}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

async function readPptxSize(bytes) {
  try {
    const zip = await JSZip.loadAsync(bytes)
    const file = zip.file('ppt/presentation.xml')
    if (!file) return { width: 960, height: 540 }
    const xml = await file.async('string')
    const match = xml.match(
      /<p:sldSz\b[^>]*\bcx="(\d+)"[^>]*\bcy="(\d+)"/i,
    )
    if (!match) return { width: 960, height: 540 }
    return {
      width: Math.max(320, Math.round(Number(match[1]) / 9525)),
      height: Math.max(180, Math.round(Number(match[2]) / 9525)),
    }
  } catch {
    return { width: 960, height: 540 }
  }
}

function PptxPreview({ data, panelActive }) {
  const hostRef = useRef(null)
  const applyZoomRef = useRef(null)
  const zoomLevelRef = useRef(1.5)
  const [zoomLevel, setZoomLevel] = useState(1.5)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    zoomLevelRef.current = zoomLevel
    applyZoomRef.current?.()
  }, [zoomLevel])

  useEffect(() => {
    if (!data || !panelActive) return undefined
    let cancelled = false
    let viewer = null
    let resizeObserver = null
    setLoading(true)
    setError('')
    ;(async () => {
      try {
        const { init } = await import('pptx-preview')
        if (cancelled || !hostRef.current) return
        const raw = atob(String(data))
        const bytes = new Uint8Array(raw.length)
        for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i)
        // Render at the deck's native size; the library does not scale the
        // internal slide master when given a smaller preview width, which
        // clipped most text. Zoom the finished wrapper to fit the panel.
        const size = await readPptxSize(bytes)
        viewer = init(hostRef.current, {
          width: size.width,
          height: size.height,
          mode: 'list',
        })
        await viewer.preview(bytes.buffer)
        if (cancelled) {
          viewer.destroy()
          return
        }
        const applyZoom = () => {
          const host = hostRef.current
          const wrapper = host?.querySelector('.pptx-preview-wrapper')
          if (!host || !wrapper) return
          const available = Math.max(160, host.clientWidth - 24)
          const fit = Math.max(0.15, Math.min(1.5, available / size.width))
          wrapper.style.zoom = String(
            Math.max(0.1, Math.min(4, fit * zoomLevelRef.current)),
          )
        }
        applyZoomRef.current = applyZoom
        applyZoom()
        if (hostRef.current) {
          resizeObserver = new ResizeObserver(applyZoom)
          resizeObserver.observe(hostRef.current)
        }
        setLoading(false)
      } catch (err) {
        if (!cancelled) {
          setLoading(false)
          setError(String((err && err.message) || err))
        }
      }
    })()
    return () => {
      cancelled = true
      resizeObserver?.disconnect()
      applyZoomRef.current = null
      try {
        viewer?.destroy()
      } catch {
        /* ignore */
      }
    }
  }, [data, panelActive])

  return (
    <div className="pptx-render-wrap">
      <div className="pptx-render-bar">
        <button
          type="button"
          title="缩小"
          disabled={zoomLevel <= 1}
          onClick={() => setZoomLevel((value) => Math.max(1, value / 1.25))}
        >
          <Minus size={12} />
        </button>
        <span>{Math.round(zoomLevel * 100)}%</span>
        <button
          type="button"
          title="放大"
          disabled={zoomLevel >= 4}
          onClick={() => setZoomLevel((value) => Math.min(4, value * 1.25))}
        >
          <Plus size={12} />
        </button>
        <button type="button" onClick={() => setZoomLevel(1)}>
          适宽
        </button>
      </div>
      <div ref={hostRef} className="pptx-render-host" />
      {loading ? (
        <div className="workspace-hint pptx-render-status">正在渲染幻灯片…</div>
      ) : null}
      {error ? (
        <div className="workspace-hint is-error pptx-render-status">
          幻灯片渲染失败：{error}
        </div>
      ) : null}
    </div>
  )
}

function PptxEditor({
  slides,
  data,
  pdfBase64,
  cwd,
  rel,
  panelActive = true,
}) {
  const [local, setLocal] = useState(() =>
    slides.map((slide) => ({ ...slide, paragraphs: [...slide.paragraphs] })),
  )
  const [active, setActive] = useState(0)
  const [mode, setMode] = useState(
    pdfBase64 || data ? 'preview' : 'text',
  )
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [dirty, setDirty] = useState(false)
  const rootRef = useRef(null)
  const slide = local[active]

  const updateParagraph = (index, value) => {
    setLocal((prev) =>
      prev.map((item, slideIndex) => {
        if (slideIndex !== active) return item
        const paragraphs = [...item.paragraphs]
        paragraphs[index] = value
        return { ...item, paragraphs }
      }),
    )
    setDirty(true)
    setMessage('')
  }

  const save = async () => {
    if (mode !== 'text' || !dirty || !panelActive) return
    setSaving(true)
    setMessage('')
    const result = await window.holo.saveOffice({
      cwd,
      rel,
      kind: 'pptx',
      slides: local.map((item) => ({
        name: item.name,
        paragraphs: item.paragraphs,
      })),
    })
    setSaving(false)
    if (result && result.ok) {
      setDirty(false)
      setMessage('已保存到原文件')
    } else {
      setMessage((result && result.error) || '保存失败')
    }
  }

  const saveRef = useRef(save)
  saveRef.current = save
  useEffect(() => {
    const onSave = (event) => {
      if (!panelActive) return
      if (event.detail?.rel && event.detail.rel !== rel) return
      saveRef.current?.()
    }
    const onKey = (event) => {
      if (!panelActive) return
      if (!rootRef.current || rootRef.current.offsetParent === null) return
      if (!dirty) return
      if ((event.ctrlKey || event.metaKey) && event.key === 's') {
        event.preventDefault()
        saveRef.current?.()
      }
    }
    document.addEventListener('holo:office-save', onSave)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('holo:office-save', onSave)
      document.removeEventListener('keydown', onKey)
    }
  }, [rel, panelActive, dirty])

  return (
    <div className="pptx-editor" ref={rootRef}>
      <div className="office-editor-bar">
        <div className="pptx-mode-tabs">
          <button
            type="button"
            className={mode === 'preview' ? 'is-active' : ''}
            onClick={() => setMode('preview')}
          >
            <Eye size={12} />
            幻灯片
          </button>
          <button
            type="button"
            className={mode === 'text' ? 'is-active' : ''}
            onClick={() => setMode('text')}
          >
            <Pencil size={12} />
            文字编辑
          </button>
        </div>
        <span>
          {mode === 'preview'
            ? pdfBase64
              ? '由 PowerPoint 渲染，公式与版式完整'
              : '按原版式渲染；切到文字编辑可改文本框内容'
            : '只编辑文字；版式、图片与动画保持原样'}
        </span>
        {message ? <b>{message}</b> : null}
        <button
          type="button"
          className="btn primary"
          disabled={mode !== 'text' || !dirty || saving}
          onClick={save}
        >
          <Save size={13} />
          {saving ? '保存中…' : '保存'}
        </button>
      </div>
      {mode === 'preview' ? (
        pdfBase64 ? (
          <PdfPreview data={pdfBase64} />
        ) : (
          <PptxPreview data={data} panelActive={panelActive} />
        )
      ) : (
        <>
          <div className="xlsx-sheet-tabs">
            {local.map((item, index) => (
              <button
                key={item.name}
                type="button"
                className={`xlsx-sheet-tab${index === active ? ' is-active' : ''}`}
                onClick={() => setActive(index)}
              >
                Slide {index + 1}
              </button>
            ))}
          </div>
          <div className="pptx-slide">
            <h4>
              Slide {active + 1}
              {slide?.title ? <small>{slide.title}</small> : null}
            </h4>
            {(slide?.paragraphs || []).length === 0 ? (
              <div className="workspace-hint">这一页没有可编辑文字。</div>
            ) : (
              slide.paragraphs.map((paragraph, index) => (
                <textarea
                  key={index}
                  value={paragraph}
                  placeholder="（空段落）"
                  onChange={(event) => updateParagraph(index, event.target.value)}
                />
              ))
            )}
          </div>
        </>
      )}
    </div>
  )
}

function OfficePreview({ office, cwd, rel, panelActive = true }) {
  if (!office) return null
  if (office.kind === 'docx') {
    return <DocxEditor html={office.html} cwd={cwd} rel={rel} panelActive={panelActive} />
  }
  if (office.kind === 'xlsx') {
    return (
      <XlsxEditor sheets={office.sheets} cwd={cwd} rel={rel} panelActive={panelActive} />
    )
  }
  if (office.kind === 'pptx') {
    return (
      <PptxEditor
        slides={office.slides}
        data={office.data}
        pdfBase64={office.pdfBase64}
        cwd={cwd}
        rel={rel}
        panelActive={panelActive}
      />
    )
  }
  return null
}

function FileLoading({ name }) {
  return (
    <div className="file-loading">
      <div className="file-loading-mark">
        <Loader2 size={22} className="spin" />
      </div>
      <b>正在打开 {name || '文件'}…</b>
      <span>PPT 正在由 PowerPoint 渲染，第一次会多等几秒；公式和版式会完整保留。</span>
      <div className="file-loading-line">
        <i />
      </div>
    </div>
  )
}

function FilePreview({ file, cwd, onOpenExternal, panelActive = true }) {
  const [current, setCurrent] = useState(file)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const actionsRef = useRef({})
  const relRef = useRef(null)

  useEffect(() => {
    setCurrent(file)
    setEditing(false)
    setDraft('')
    setMessage('')
  }, [file])

  relRef.current = current?.rel || null

  useEffect(() => {
    const onAction = (event) => {
      const detail = event.detail
      const action = typeof detail === 'string' ? detail : detail?.action
      if (detail && typeof detail === 'object') {
        if (!detail.rel || detail.rel !== relRef.current) return
      }
      const handler = actionsRef.current[action]
      if (handler) handler()
    }
    document.addEventListener('holo:file-action', onAction)
    return () => document.removeEventListener('holo:file-action', onAction)
  }, [])

  if (!current) {
    return <div className="workspace-hint">从左侧文件树选择一个文件</div>
  }
  if (current.loading) {
    return <FileLoading name={current.name || current.rel} />
  }
  if (current.error) {
    return <div className="workspace-hint is-error">{current.error}</div>
  }

  const isMarkdown = /\.(md|markdown|mdown)$/i.test(
    current.rel || current.name || '',
  )
  const editable =
    !current.office &&
    !current.binary &&
    !current.image &&
    !current.pdf &&
    !current.truncated
  const lines =
    !current.binary && !current.image && typeof current.content === 'string'
      ? current.content.split('\n')
      : []

  const startEdit = () => {
    setDraft(current.content || '')
    setEditing(true)
    setMessage('')
  }

  const save = async () => {
    setSaving(true)
    setMessage('')
    const result = await window.holo.writeWorkspace({
      cwd,
      rel: current.rel,
      content: draft,
    })
    setSaving(false)
    if (result && result.ok) {
      setCurrent({ ...current, content: draft, size: result.size })
      setEditing(false)
      setMessage('已保存')
    } else {
      setMessage((result && result.error) || '保存失败')
    }
  }

  actionsRef.current = {
    edit: () => {
      if (editable && !editing) startEdit()
    },
    save: () => {
      if (editing) save()
      else if (current.office) {
        document.dispatchEvent(
          new CustomEvent('holo:office-save', {
            detail: { rel: current.rel },
          }),
        )
      }
    },
    cancel: () => {
      if (editing) {
        setEditing(false)
        setDraft('')
        setMessage('')
      }
    },
  }

  return (
    <div className="file-preview">
      <div className="file-preview-head">
        <span className="file-preview-name" title={current.rel}>
          {current.name || current.rel}
        </span>
        <span className="file-preview-size">{formatSize(current.size)}</span>
        {isMarkdown && editable ? (
          <button
            type="button"
            className="icon-btn"
            title={editing ? '渲染预览' : '查看源码'}
            onClick={() => {
              if (editing) {
                setEditing(false)
                setDraft('')
                setMessage('')
              } else {
                startEdit()
              }
            }}
          >
            {editing ? <Eye size={13} /> : <Code2 size={13} />}
          </button>
        ) : !isMarkdown && editable && !editing ? (
          <button
            type="button"
            className="icon-btn"
            title="编辑（也可以双击预览）"
            onClick={startEdit}
          >
            <Pencil size={13} />
          </button>
        ) : null}
        {editing ? (
          <>
            <button
              type="button"
              className="icon-btn"
              title="保存 (Ctrl+S)"
              onClick={save}
              disabled={saving}
            >
              <Save size={13} />
            </button>
            <button
              type="button"
              className="icon-btn"
              title="取消"
              onClick={() => {
                setEditing(false)
                setDraft('')
              }}
            >
              <X size={13} />
            </button>
          </>
        ) : null}
        <button
          type="button"
          className="icon-btn"
          title="在系统中打开"
          onClick={() => onOpenExternal(current)}
        >
          <ExternalLink size={13} />
        </button>
      </div>

      {message ? <div className="file-preview-message">{message}</div> : null}

      {current.office ? (
        <OfficePreview
          key={`${current.rel}-${current.size}`}
          office={current.office}
          cwd={cwd}
          rel={current.rel}
          panelActive={panelActive}
        />
      ) : current.pdf ? (
        <PdfPreview data={current.pdfBase64} />
      ) : current.image ? (
        <ImagePreview
          src={current.dataUrl}
          alt={current.name || current.rel || ''}
        />
      ) : current.binary ? (
        <div className="workspace-hint">二进制文件，无法预览。</div>
      ) : editing ? (
        <textarea
          className="file-editor"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if ((event.ctrlKey || event.metaKey) && event.key === 's') {
              event.preventDefault()
              save()
            }
          }}
          spellCheck={false}
        />
      ) : isMarkdown ? (
        <div
          className="md file-markdown"
          onDoubleClick={() => {
            if (editable) startEdit()
          }}
          title={editable ? '双击查看 / 编辑源码' : ''}
        >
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
                      if (href) window.open(href, '_blank')
                    }}
                  >
                    {children}
                    <ArrowUpRight size={11} className="md-link-icon" />
                  </a>
                )
              },
              pre({ node, children, ...props }) {
                return (
                  <div className="md-code-block">
                    <CopyButton
                      className="md-code-copy"
                      title="复制代码"
                      size={12}
                      text={() => textFromChildren(children)}
                    />
                    <pre {...props}>{children}</pre>
                  </div>
                )
              },
            }}
          >
            {current.content || ''}
          </ReactMarkdown>
        </div>
      ) : (
        <pre
          className="code-view"
          onDoubleClick={() => {
            if (editable) startEdit()
          }}
          title={editable ? '双击编辑' : ''}
        >
          {lines.slice(0, 4000).map((line, index) => (
            <div className="code-line" key={index}>
              <span className="code-n">{index + 1}</span>
              <span className="code-t">{line || ' '}</span>
            </div>
          ))}
          {current.truncated || lines.length > 4000 ? (
            <div className="code-note">
              … 文件较大，只读预览已截断
            </div>
          ) : null}
        </pre>
      )}
    </div>
  )
}

export default function ToolPanel({
  open = true,
  cwd,
  width,
  file,
  tab,
  onClose,
  onWidthChange,
  onPickFile,
  onPickFolder,
  onOpenExternal,
  onToggleTheme,
  workflow,
  workflowSignal = 0,
}) {
  const [localWidth, setLocalWidth] = useState(width || 420)
  const [resizing, setResizing] = useState(false)
  const [docs, setDocs] = useState([])
  const [activeKey, setActiveKey] = useState(null)
  const [terms, setTerms] = useState([])
  const [browserOpen, setBrowserOpen] = useState(false)
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth)
  const widthRef = useRef(localWidth)
  const drag = useRef(null)
  const lastCwdRef = useRef(cwd)
  const termsRef = useRef(terms)
  const browserRef = useRef(browserOpen)
  const docsRef = useRef(docs)
  const activeKeyRef = useRef(activeKey)
  const creatingTerm = useRef(false)
  const termSeq = useRef(0)

  const activeDoc = docs.find((doc) => doc.key === activeKey) || null
  const activeTerm =
    activeKey && activeKey.startsWith('term:') ? activeKey.slice(5) : null
  const hasTabs = docs.length > 0 || terms.length > 0 || browserOpen

  const fallbackKey = (nextDocs, nextTerms, nextBrowser) => {
    if (nextDocs.length) return nextDocs[nextDocs.length - 1].key
    if (nextTerms.length) return `term:${nextTerms[nextTerms.length - 1].id}`
    if (nextBrowser) return 'browser'
    return null
  }

  useEffect(() => {
    termsRef.current = terms
  }, [terms])

  useEffect(() => {
    browserRef.current = browserOpen
  }, [browserOpen])

  docsRef.current = docs
  activeKeyRef.current = activeKey

  // A file opened through the sidebar / picker becomes an editor tab.
  useEffect(() => {
    if (!file) return
    const key = `file:${file.rel || file.name || 'file'}`
    setDocs((prev) => {
      const index = prev.findIndex((doc) => doc.key === key)
      if (index >= 0) {
        const existing = prev[index]
        if (existing.file === file) return prev
        // Replace a loading placeholder when its real content arrives, but
        // keep the mounted preview (and unsaved draft) after that.
        if (existing.file?.loading || file?.loading) {
          const next = prev.slice()
          next[index] = { ...existing, file }
          return next
        }
        return prev
      }
      return [...prev, { key, file }]
    })
    setActiveKey(key)
  }, [file])

  useEffect(() => {
    if (lastCwdRef.current !== cwd) {
      lastCwdRef.current = cwd
      for (const term of termsRef.current) {
        window.holo.terminalStop({ id: term.id })
      }
      setTerms([])
      setDocs([])
      setActiveKey((prev) =>
        prev === 'workflow'
          ? 'workflow'
          : browserRef.current
            ? 'browser'
            : null,
      )
    }
  }, [cwd])

  useEffect(() => {
    const off = window.holo.onTerminalExit((event) => {
      const id = event && event.id
      if (!id) return
      const next = termsRef.current.filter((term) => term.id !== id)
      termsRef.current = next
      setTerms(next)
      if (activeKeyRef.current === `term:${id}`) {
        setActiveKey(fallbackKey(docsRef.current, next, browserRef.current))
      }
    })
    return off
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(
    () => () => {
      for (const term of termsRef.current) {
        window.holo.terminalStop({ id: term.id })
      }
    },
    [],
  )

  useEffect(() => {
    setLocalWidth(width || 420)
  }, [width])

  useEffect(() => {
    widthRef.current = localWidth
  }, [localWidth])

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // The sidebar plus a usable chat column reserve 520px; 680px is the widest
  // the workspace is allowed to become, regardless of a stale saved width.
  const maxPanelWidth = Math.max(320, Math.min(680, viewportWidth - 520))
  const effectiveWidth = Math.min(localWidth, maxPanelWidth)

  const createTerminal = async () => {
    if (!cwd || creatingTerm.current) return
    creatingTerm.current = true
    try {
      const result = await window.holo.terminalStart({ cwd })
      if (result && result.ok) {
        const id = result.id
        termSeq.current += 1
        const title = `终端 ${termSeq.current}`
        setTerms((prev) => [...prev, { id, title }])
        setActiveKey(`term:${id}`)
      }
    } finally {
      creatingTerm.current = false
    }
  }

  const openTerminalTab = () => {
    const current = termsRef.current
    if (current.length === 0) createTerminal()
    else setActiveKey(`term:${current[current.length - 1].id}`)
  }

  const openBrowser = () => {
    setBrowserOpen(true)
    setActiveKey('browser')
  }

  const closeTerminal = (id) => {
    const next = termsRef.current.filter((term) => term.id !== id)
    window.holo.terminalStop({ id })
    setTerms(next)
    if (activeKey === `term:${id}`) {
      setActiveKey(fallbackKey(docs, next, browserRef.current))
    }
  }

  const closeDoc = (key) => {
    const next = docs.filter((doc) => doc.key !== key)
    setDocs(next)
    if (activeKey === key) {
      setActiveKey(fallbackKey(next, terms, browserRef.current))
    }
  }

  const closeBrowser = () => {
    setBrowserOpen(false)
    if (activeKey === 'browser') {
      setActiveKey(fallbackKey(docs, terms, false))
    }
  }

  useEffect(() => {
    if (workflowSignal > 0) setActiveKey('workflow')
  }, [workflowSignal])

  useEffect(() => {
    if (!open) return
    if (tab === 'terminal') openTerminalTab()
    else if (tab === 'browser') openBrowser()
    // The helpers intentionally read refs, so the tab value is the only input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, open])

  const handleMenu = (action) => {
    const activeRel = activeDoc?.file?.rel || null
    switch (action) {
      case 'pick-file':
        onPickFile()
        break
      case 'pick-folder':
        onPickFolder()
        break
      case 'save':
      case 'edit':
      case 'cancel':
        if (activeRel) {
          document.dispatchEvent(
            new CustomEvent('holo:file-action', {
              detail: { action, rel: activeRel },
            }),
          )
        }
        break
      case 'open-external':
        if (activeDoc) onOpenExternal(activeDoc.file)
        break
      case 'close-panel':
        onClose()
        break
      case 'tab-file':
        if (docs.length) setActiveKey(docs[docs.length - 1].key)
        else onPickFile()
        break
      case 'tab-terminal':
        openTerminalTab()
        break
      case 'tab-browser':
        openBrowser()
        break
      case 'toggle-theme':
        if (onToggleTheme) onToggleTheme()
        break
      case 'new-terminal':
        createTerminal()
        break
      case 'clear-terminal':
        if (activeTerm) {
          document.dispatchEvent(
            new CustomEvent('holo:terminal-action', {
              detail: { termId: activeTerm, action: 'clear' },
            }),
          )
        }
        break
      case 'close-terminal':
        if (activeTerm) closeTerminal(activeTerm)
        break
      case 'open-browser-external':
        document.dispatchEvent(
          new CustomEvent('holo:browser-action', {
            detail: { action: 'external' },
          }),
        )
        break
      default:
        break
    }
  }

  const startDrag = (event) => {
    event.preventDefault()
    drag.current = { x: event.clientX, width: widthRef.current }
    setResizing(true)
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }
  const moveDrag = (event) => {
    if (!drag.current) return
    const next = Math.min(
      maxPanelWidth,
      Math.max(320, drag.current.width + drag.current.x - event.clientX),
    )
    widthRef.current = next
    setLocalWidth(next)
  }
  const endDrag = () => {
    if (!drag.current) return
    drag.current = null
    setResizing(false)
    if (onWidthChange) onWidthChange(widthRef.current)
  }

  return (
    <aside
      className={`workspace tool-panel${open ? '' : ' is-closed'}${
        resizing ? ' is-resizing' : ''
      }`}
      style={{ width: open ? `${effectiveWidth}px` : '0px' }}
      inert={!open}
    >
      <div
        className="workspace-resizer"
        title="拖动调整工具面板宽度"
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      />
      <div className="tool-panel-inner" style={{ width: `${effectiveWidth}px` }}>
        <WorkspaceMenu onAction={handleMenu} />

        <div className="workspace-head">
          <div className="workspace-title">
            <Wrench size={14} />
            <span>工具</span>
            <small className="tool-folder">
              {cwd ? basename(cwd) : '未选目录'}
              <button type="button" onClick={onPickFolder}>
                切换
              </button>
            </small>
          </div>
          <div className="tool-head-actions">
            <button
              type="button"
              className="icon-btn"
              title="收起工具面板"
              onClick={onClose}
            >
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="workspace-tabbar">
          <div className="workspace-tabbar-scroll">
            <div
              className={`workspace-item-tab is-workflow${
                activeKey === 'workflow' ? ' is-active' : ''
              }`}
            >
              <button
                type="button"
                className="workspace-item-main"
                title="工作流"
                onClick={() => setActiveKey('workflow')}
              >
                <Workflow size={12} />
                <span>工作流</span>
                {workflow?.active || workflow?.running ? <i className="wf-tab-dot" /> : null}
                {workflow?.total ? (
                  <small className="wf-tab-count">
                    {workflow.done}/{workflow.total}
                  </small>
                ) : null}
              </button>
            </div>

            {docs.map((doc) => (
              <div
                key={doc.key}
                className={`workspace-item-tab${
                  activeKey === doc.key ? ' is-active' : ''
                }`}
              >
                <button
                  type="button"
                  className="workspace-item-main"
                  title={doc.file.rel}
                  onClick={() => setActiveKey(doc.key)}
                >
                  <FileText size={12} />
                  <span>
                    {doc.file.name || basename(doc.file.rel || '') || '文件'}
                  </span>
                </button>
                <button
                  type="button"
                  className="workspace-item-close"
                  title="关闭"
                  onClick={() => closeDoc(doc.key)}
                >
                  <X size={11} />
                </button>
              </div>
            ))}

            {terms.map((term) => (
              <div
                key={term.id}
                className={`workspace-item-tab is-terminal${
                  activeKey === `term:${term.id}` ? ' is-active' : ''
                }`}
              >
                <button
                  type="button"
                  className="workspace-item-main"
                  title={term.title}
                  onClick={() => setActiveKey(`term:${term.id}`)}
                >
                  <TerminalIcon size={12} />
                  <span>{term.title}</span>
                </button>
                <button
                  type="button"
                  className="workspace-item-close"
                  title="关闭终端"
                  onClick={() => closeTerminal(term.id)}
                >
                  <X size={11} />
                </button>
              </div>
            ))}

            {browserOpen ? (
              <div
                className={`workspace-item-tab is-browser${
                  activeKey === 'browser' ? ' is-active' : ''
                }`}
              >
                <button
                  type="button"
                  className="workspace-item-main"
                  title="浏览器"
                  onClick={() => setActiveKey('browser')}
                >
                  <Globe2 size={12} />
                  <span>浏览器</span>
                </button>
                <button
                  type="button"
                  className="workspace-item-close"
                  title="关闭浏览器"
                  onClick={closeBrowser}
                >
                  <X size={11} />
                </button>
              </div>
            ) : null}

          </div>

          <div className="workspace-tabbar-actions">
            <button
              type="button"
              className="icon-btn"
              title="打开文件"
              onClick={onPickFile}
            >
              <FileText size={13} />
            </button>
            <button
              type="button"
              className="icon-btn"
              title="新建终端"
              onClick={createTerminal}
            >
              <SquareTerminal size={13} />
            </button>
            <button
              type="button"
              className="icon-btn"
              title="打开浏览器"
              onClick={openBrowser}
            >
              <Globe2 size={13} />
            </button>
          </div>
        </div>

        <div className="tool-body">
          {docs.map((doc) => (
            <div
              key={doc.key}
              className="doc-pane"
              style={{ display: activeKey === doc.key ? 'flex' : 'none' }}
            >
              <FilePreview
                file={doc.file}
                cwd={cwd}
                onOpenExternal={onOpenExternal}
                panelActive={open && activeKey === doc.key}
              />
            </div>
          ))}

          {terms.map((term) => (
            <TerminalView
              key={term.id}
              termId={term.id}
              cwd={cwd}
              active={open && activeKey === `term:${term.id}`}
            />
          ))}

          {browserOpen ? (
            <BrowserView active={open && activeKey === 'browser'} />
          ) : null}

          {activeKey === 'workflow' ? (
            <WorkflowPanel workflow={workflow} />
          ) : null}

          {!hasTabs && activeKey !== 'workflow' ? (
            <div className="tool-welcome">
              <div className="tool-welcome-mark">
                <Wrench size={18} />
              </div>
              <b>工作区工具</b>
              <p>
                打开文件、终端和网页都会成为工作区标签，像 VS Code 一样切换。
              </p>
              <div className="tool-welcome-actions">
                <button type="button" className="btn primary" onClick={onPickFile}>
                  <FileText size={14} />
                  打开文件
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={openTerminalTab}
                >
                  <TerminalIcon size={14} />
                  打开终端
                </button>
                <button type="button" className="btn ghost" onClick={openBrowser}>
                  <Globe2 size={14} />
                  打开浏览器
                </button>
              </div>
              <small>文件也可以直接在左侧文件树里点开。</small>
            </div>
          ) : null}
        </div>
      </div>
    </aside>
  )
}
