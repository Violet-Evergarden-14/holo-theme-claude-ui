import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react'
import * as pdfjsLib from 'pdfjs-dist/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl

function decodeBase64(base64) {
  const raw = atob(base64)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i)
  return bytes
}

export default function PdfPreview({ data }) {
  const canvasRef = useRef(null)
  const docRef = useRef(null)
  const renderTaskRef = useRef(null)
  const [pages, setPages] = useState(0)
  const [page, setPage] = useState(1)
  const [pageDraft, setPageDraft] = useState('1')
  const [zoom, setZoom] = useState(1)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [stageWidth, setStageWidth] = useState(0)

  useEffect(() => {
    setPageDraft(String(page))
  }, [page])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    setPages(0)
    setPage(1)
    setZoom(1)
    let task
    ;(async () => {
      try {
        const assets = new URL('pdfjs/', document.baseURI)
        task = pdfjsLib.getDocument({
          data: decodeBase64(data),
          cMapUrl: new URL('cmaps/', assets).href,
          cMapPacked: true,
          standardFontDataUrl: new URL('standard_fonts/', assets).href,
        })
        const doc = await task.promise
        if (cancelled) {
          doc.destroy()
          return
        }
        docRef.current = doc
        setPages(doc.numPages)
      } catch (err) {
        if (!cancelled) setError(String((err && err.message) || err))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
      try {
        renderTaskRef.current?.cancel()
      } catch {
        /* ignore */
      }
      try {
        docRef.current?.destroy()
      } catch {
        /* ignore */
      }
      docRef.current = null
      try {
        task?.destroy()
      } catch {
        /* ignore */
      }
    }
  }, [data])

  useEffect(() => {
    const stage = canvasRef.current?.parentElement
    if (!stage) return undefined
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect?.width || 0
      setStageWidth((prev) => (Math.abs(prev - width) > 2 ? width : prev))
    })
    observer.observe(stage)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const doc = docRef.current
    if (!doc || !pages) return undefined
    let cancelled = false
    ;(async () => {
      try {
        const pdfPage = await doc.getPage(page)
        if (cancelled) return
        const dpr = Math.min(2, window.devicePixelRatio || 1)
        const base = pdfPage.getViewport({ scale: 1 })
        const containerWidth =
          stageWidth || canvasRef.current?.parentElement?.clientWidth || 700
        const fit = Math.min(1.6, Math.max(0.5, (containerWidth - 28) / base.width))
        const viewport = pdfPage.getViewport({ scale: fit * zoom * dpr })
        const canvas = canvasRef.current
        if (!canvas) return
        canvas.width = viewport.width
        canvas.height = viewport.height
        canvas.style.width = `${viewport.width / dpr}px`
        canvas.style.height = `${viewport.height / dpr}px`
        try {
          renderTaskRef.current?.cancel()
        } catch {
          /* ignore */
        }
        const task = pdfPage.render({
          canvasContext: canvas.getContext('2d'),
          viewport,
        })
        renderTaskRef.current = task
        await task.promise
      } catch (err) {
        if (err && err.name === 'RenderingCancelledException') return
        if (!cancelled) setError(String((err && err.message) || err))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [page, pages, zoom, stageWidth])

  if (error) {
    return <div className="workspace-hint is-error">PDF 打开失败：{error}</div>
  }

  const goToPage = (value) => {
    if (!pages) {
      setPageDraft(String(page))
      return
    }
    const parsed = Number.parseInt(String(value), 10)
    const next = Number.isFinite(parsed)
      ? Math.min(pages, Math.max(1, parsed))
      : page
    setPage(next)
    setPageDraft(String(next))
  }

  return (
    <div className="pdf-preview">
      <div className="pdf-toolbar">
        <button
          type="button"
          className="icon-btn"
          title="上一页"
          disabled={page <= 1}
          onClick={() => setPage((value) => Math.max(1, value - 1))}
        >
          <ChevronLeft size={14} />
        </button>
        <span className="pdf-page">
          {loading ? (
            '载入中…'
          ) : (
            <>
              <input
                className="pdf-page-input"
                type="text"
                inputMode="numeric"
                value={pageDraft}
                aria-label="输入页码"
                title="输入页码后按 Enter 跳转"
                disabled={!pages}
                onChange={(event) => {
                  const next = event.target.value.replace(/\D/g, '').slice(0, 4)
                  setPageDraft(next)
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    goToPage(pageDraft)
                    event.currentTarget.select()
                  } else if (event.key === 'Escape') {
                    setPageDraft(String(page))
                    event.currentTarget.blur()
                  }
                }}
                onBlur={() => goToPage(pageDraft)}
              />
              <span className="pdf-page-total">/ {pages || '—'}</span>
            </>
          )}
        </span>
        <button
          type="button"
          className="icon-btn"
          title="下一页"
          disabled={!pages || page >= pages}
          onClick={() => setPage((value) => Math.min(pages, value + 1))}
        >
          <ChevronRight size={14} />
        </button>
        <span className="pdf-toolbar-gap" />
        <button
          type="button"
          className="icon-btn"
          title="缩小"
          onClick={() => setZoom((value) => Math.max(0.5, value - 0.15))}
        >
          <Minus size={13} />
        </button>
        <span className="pdf-zoom">{Math.round(zoom * 100)}%</span>
        <button
          type="button"
          className="icon-btn"
          title="放大"
          onClick={() => setZoom((value) => Math.min(2.5, value + 0.15))}
        >
          <Plus size={13} />
        </button>
      </div>
      <div className="pdf-stage">
        <canvas ref={canvasRef} className="pdf-canvas" />
      </div>
    </div>
  )
}
