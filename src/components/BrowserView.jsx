import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  Globe2,
  RotateCw,
} from 'lucide-react'

const HOME = 'https://www.bing.com/'

function normalizeAddress(value) {
  const text = (value || '').trim()
  if (!text) return HOME
  if (/^https?:\/\//i.test(text)) return text
  if (/^[\w-]+(\.[\w-]+)+([/?#].*)?$/.test(text)) return `https://${text}`
  return `https://www.bing.com/search?q=${encodeURIComponent(text)}`
}

export default function BrowserView({ active }) {
  const viewRef = useRef(null)
  const [address, setAddress] = useState('')
  const [draft, setDraft] = useState(HOME)
  const [canBack, setCanBack] = useState(false)
  const [canForward, setCanForward] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const addressFocused = useRef(false)

  const sync = () => {
    const view = viewRef.current
    if (!view) return
    try {
      const current = view.getURL()
      if (current) {
        setAddress(current)
        if (!addressFocused.current) setDraft(current)
      }
      setCanBack(Boolean(view.canGoBack()))
      setCanForward(Boolean(view.canGoForward()))
    } catch {
      /* not attached yet */
    }
  }

  useEffect(() => {
    const view = viewRef.current
    if (!view) return undefined
    const onStart = () => setLoading(true)
    const onStop = () => {
      setLoading(false)
      sync()
    }
    const onFail = (event) => {
      setLoading(false)
      if (event.errorCode !== -3) {
        setError(event.errorDescription || '页面加载失败')
      }
    }
    const onNewWindow = (event) => {
      try {
        event.preventDefault()
        if (event.url) view.loadURL(event.url)
      } catch {
        /* ignore */
      }
    }
    view.addEventListener('did-start-loading', onStart)
    view.addEventListener('did-stop-loading', onStop)
    view.addEventListener('did-navigate', sync)
    view.addEventListener('did-navigate-in-page', sync)
    view.addEventListener('did-fail-load', onFail)
    view.addEventListener('new-window', onNewWindow)
    return () => {
      view.removeEventListener('did-start-loading', onStart)
      view.removeEventListener('did-stop-loading', onStop)
      view.removeEventListener('did-navigate', sync)
      view.removeEventListener('did-navigate-in-page', sync)
      view.removeEventListener('did-fail-load', onFail)
      view.removeEventListener('new-window', onNewWindow)
    }
  }, [])

  useEffect(() => {
    const onAction = (event) => {
      if (event.detail?.action === 'external' && address) {
        window.open(address, '_blank')
      }
    }
    document.addEventListener('holo:browser-action', onAction)
    return () => document.removeEventListener('holo:browser-action', onAction)
  }, [address])

  const go = () => {
    const target = normalizeAddress(draft)
    setError('')
    setDraft(target)
    try {
      viewRef.current?.loadURL(target)
    } catch (err) {
      setError(String((err && err.message) || err))
    }
  }

  const back = () => {
    try {
      if (viewRef.current?.canGoBack()) viewRef.current.goBack()
    } catch {
      /* ignore */
    }
  }
  const forward = () => {
    try {
      if (viewRef.current?.canGoForward()) viewRef.current.goForward()
    } catch {
      /* ignore */
    }
  }
  const reload = () => {
    setError('')
    try {
      viewRef.current?.reload()
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="browser-view" style={{ display: active ? 'flex' : 'none' }}>
      <div className="browser-toolbar">
        <button
          type="button"
          className="icon-btn"
          title="后退"
          onClick={back}
          disabled={!canBack}
        >
          <ArrowLeft size={14} />
        </button>
        <button
          type="button"
          className="icon-btn"
          title="前进"
          onClick={forward}
          disabled={!canForward}
        >
          <ArrowRight size={14} />
        </button>
        <button
          type="button"
          className={`icon-btn${loading ? ' is-spinning' : ''}`}
          title="刷新"
          onClick={reload}
        >
          <RotateCw size={13} />
        </button>
        <div className="browser-address">
          <Globe2 size={13} />
          <input
            value={draft}
            spellCheck={false}
            placeholder="输入网址或搜索内容"
            onChange={(event) => setDraft(event.target.value)}
            onFocus={(event) => {
              addressFocused.current = true
              event.target.select()
            }}
            onBlur={() => {
              addressFocused.current = false
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                go()
              }
            }}
          />
        </div>
        <button
          type="button"
          className="icon-btn"
          title="在系统浏览器中打开"
          onClick={() => window.open(address || draft, '_blank')}
        >
          <ExternalLink size={13} />
        </button>
      </div>
      {error ? <div className="browser-error">{error}</div> : null}
      <webview
        ref={viewRef}
        className="browser-frame"
        src={HOME}
        partition="persist:holo-browser"
        webpreferences="contextIsolation=yes, nodeIntegration=no, sandbox=yes"
      />
    </div>
  )
}
