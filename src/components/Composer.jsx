import { useEffect, useRef, useState } from 'react'
import { ArrowUp, ChevronDown, ImagePlus, Square, X } from 'lucide-react'
import { basename } from '../lib/tools.js'
import { prepareImage, readImageFile } from '../lib/images.js'
import ModeMenu, { ModeIcon } from './ModeMenu.jsx'
import { MODE_LABELS } from '../lib/modes.js'

function formatTokens(value) {
  const number = Number(value) || 0
  if (number < 1000) return String(number)
  if (number < 1_000_000) {
    const scaled = number / 1000
    return `${scaled.toFixed(scaled >= 100 ? 0 : 1)}k`
  }
  const scaled = number / 1_000_000
  return `${scaled.toFixed(scaled >= 10 ? 0 : 1)}M`
}

export default function Composer({
  draft,
  setDraft,
  onSend,
  onStop,
  running,
  cwd,
  model,
  usage,
  permissionMode = 'default',
  onChangePermissionMode,
  attachments = [],
  onAddAttachments,
  onRemoveAttachment,
  onAttachmentError,
  onDropFiles,
}) {
  const ref = useRef(null)
  const fileRef = useRef(null)
  const [dragging, setDragging] = useState(false)
  const [modeMenuOpen, setModeMenuOpen] = useState(() =>
    new URLSearchParams(window.location.search).has('modemenu'),
  )

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(220, el.scrollHeight)}px`
  }, [draft])

  const onKeyDown = (event) => {
    if (event.key !== 'Enter' || event.shiftKey) return
    if (event.nativeEvent && event.nativeEvent.isComposing) return
    event.preventDefault()
    onSend()
  }

  const addFiles = async (files) => {
    const list = Array.from(files || []).slice(0, 4)
    if (!list.length) return
    const images = []
    for (const file of list) {
      try {
        const image = await readImageFile(file)
        if (image) images.push(image)
      } catch (error) {
        if (onAttachmentError) {
          onAttachmentError(String((error && error.message) || error))
        }
      }
    }
    if (images.length && onAddAttachments) onAddAttachments(images)
  }

  const onPaste = async (event) => {
    const items = Array.from(event.clipboardData?.items || []).filter(
      (item) => item.kind === 'file' && item.type.startsWith('image/'),
    )
    const files = items.map((item) => item.getAsFile()).filter(Boolean)
    if (files.length) {
      event.preventDefault()
      addFiles(files)
      return
    }
    const plain = event.clipboardData?.getData('text/plain') || ''
    if (plain) return
    event.preventDefault()
    try {
      const image = await window.holo.readClipboardImage?.()
      if (!image) return
      const prepared = await prepareImage(
        image.dataUrl,
        image.mediaType,
        image.name || '粘贴的图片.png',
      )
      if (prepared && onAddAttachments) onAddAttachments([prepared])
    } catch (error) {
      if (onAttachmentError) {
        onAttachmentError(String((error && error.message) || error))
      }
    }
  }

  const onDrop = (event) => {
    const files = Array.from(event.dataTransfer?.files || [])
    if (!files.length) return
    event.preventDefault()
    setDragging(false)
    if (onDropFiles) onDropFiles(files)
    else addFiles(files)
  }

  const onDragOver = (event) => {
    const types = Array.from(event.dataTransfer?.types || [])
    if (!types.includes('Files')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    setDragging(true)
  }

  const onDragLeave = (event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) {
      setDragging(false)
    }
  }

  // The textarea is visually the whole card, but only its own box used to
  // take focus. Clicking the card's padding/footer should also start typing,
  // except on actual controls.
  const onComposerClick = (event) => {
    const target = event.target
    if (
      target instanceof Element &&
      target.closest('button, a, input, textarea, select, [contenteditable="true"]')
    ) {
      return
    }
    ref.current?.focus()
  }

  return (
    <div className="composer-wrap">
      <div
        className={`composer${dragging ? ' is-dragging' : ''}`}
        data-horo-composer=""
        onClick={onComposerClick}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
      >
        {dragging ? (
          <div className="composer-drop-hint">
            <ImagePlus size={15} />
            <span>松开以添加图片或文件</span>
          </div>
        ) : null}
        {attachments.length ? (
          <div className="composer-attachments">
            {attachments.map((image) => (
              <div className="composer-attachment" key={image.id}>
                <img src={image.dataUrl} alt={image.name || ''} />
                <button
                  type="button"
                  title="移除图片"
                  onClick={() => onRemoveAttachment?.(image.id)}
                >
                  <X size={11} />
                </button>
              </div>
            ))}
          </div>
        ) : null}
        <textarea
          ref={ref}
          className="composer-input"
          role="textbox"
          aria-multiline="true"
          placeholder={
            running
              ? '生成中… 可以继续输入，Enter 会在下一步交给她'
              : '告诉她你想做什么…'
          }
          value={draft}
          rows={1}
          autoFocus
          spellCheck={false}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
        />

        <div className="composer-actions">
          {running ? (
            <>
              <button
                type="button"
                className="send-btn steer-btn"
                aria-label="发送"
                title="发送（下一步交给模型）"
                disabled={!draft.trim() && attachments.length === 0}
                onClick={onSend}
              >
                <ArrowUp size={17} />
              </button>
              <button
                type="button"
                className="send-btn stop-btn"
                aria-label="停止"
                title="终止当前操作"
                onClick={onStop}
              >
                <Square size={12} fill="currentColor" />
              </button>
            </>
          ) : (
            <button
              type="button"
              className="send-btn"
              aria-label="发送"
              title="发送 (Enter)"
              disabled={!draft.trim() && attachments.length === 0}
              onClick={onSend}
            >
              <ArrowUp size={17} />
            </button>
          )}
        </div>

        {modeMenuOpen ? (
          <ModeMenu
            value={permissionMode}
            onSelect={(value) => {
              if (onChangePermissionMode) onChangePermissionMode(value)
              setModeMenuOpen(false)
            }}
            onClose={() => setModeMenuOpen(false)}
          />
        ) : null}

        <div className="composer-foot">
          <div className="composer-foot-left">
            <button
              type="button"
              className="mode-chip attach-chip"
              title="添加图片或文件"
              onClick={() => fileRef.current?.click()}
            >
              <ImagePlus size={13} />
            </button>
            <button
              type="button"
              className="mode-chip"
              onClick={() => setModeMenuOpen((value) => !value)}
              title="权限模式（Shift+Tab 切换）"
              aria-haspopup="menu"
              aria-expanded={modeMenuOpen}
            >
              <ModeIcon mode={permissionMode} size={12} />
              <span>{MODE_LABELS[permissionMode] || '手动'}</span>
              <ChevronDown size={10} />
            </button>
            <span className="composer-hint">
              {running
                ? '生成中：Enter 发送，会在下一步交给模型'
                : 'Enter 发送 · Shift+Enter 换行'}
            </span>
          </div>
          <span className="composer-meta">
            {usage ? (
              <span
                className="composer-usage"
                title={`累计输入 ${usage.input_tokens || 0} · 累计输出 ${usage.output_tokens || 0} · 缓存读取 ${usage.cache_read_input_tokens || 0}`}
              >
                ↑{formatTokens(usage.input_tokens)} ↓{formatTokens(usage.output_tokens)}
              </span>
            ) : null}
            {cwd ? (
              <span className="composer-folder" title={cwd}>
                {basename(cwd)}
              </span>
            ) : null}
            {model ? <span className="composer-model">{model}</span> : null}
          </span>
        </div>
      </div>
      <input
        ref={fileRef}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          if (onDropFiles) onDropFiles(event.target.files)
          else addFiles(event.target.files)
          event.target.value = ''
        }}
      />
    </div>
  )
}
