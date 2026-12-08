import { useEffect, useRef } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'

/**
 * A real ConPTY-backed PowerShell terminal.
 *
 * The old implementation piped lines into a `while (ReadLine())` loop in
 * PowerShell. That cannot interpret arrow keys or Ctrl+C, and every pasted
 * newline becomes a command. xterm + node-pty gives the shell a real console,
 * so PSReadLine owns line editing, history, completion and interrupts.
 */
export default function TerminalView({ termId, cwd, active }) {
  const containerRef = useRef(null)
  const termRef = useRef(null)
  const fitRef = useRef(null)
  const shellRef = useRef('')

  useEffect(() => {
    const container = containerRef.current
    if (!container || !termId) return undefined

    const term = new Terminal({
      fontFamily: 'Consolas, "Cascadia Mono", "Microsoft YaHei", monospace',
      fontSize: 12.5,
      lineHeight: 1.3,
      cursorBlink: true,
      scrollback: 6000,
      windowsPty: { backend: 'conpty' },
      theme: {
        background: '#120f0b',
        foreground: '#f1e5d0',
        cursor: '#e0ae5c',
        cursorAccent: '#120f0b',
        selectionBackground: 'rgba(224,174,92,.28)',
        black: '#1b1510',
        red: '#e2856e',
        green: '#9cbb74',
        yellow: '#e0ae5c',
        blue: '#8fa8c8',
        magenta: '#c39bb0',
        cyan: '#8fb8b0',
        white: '#f1e5d0',
        brightBlack: '#6a5a44',
        brightRed: '#efa08a',
        brightGreen: '#b8d494',
        brightYellow: '#f0c98a',
        brightBlue: '#a9c0dc',
        brightMagenta: '#d7b6c8',
        brightCyan: '#a8d0c8',
        brightWhite: '#fff6e6',
      },
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(container)
    termRef.current = term
    fitRef.current = fit

    const sendSize = () => {
      if (!term.cols || !term.rows) return
      window.holo
        .terminalResize({ id: termId, cols: term.cols, rows: term.rows })
        .catch(() => {})
    }

    const offData = window.holo.onTerminalData((event) => {
      if (event.id !== termId) return
      term.write(String(event.data || ''))
    })
    const offExit = window.holo.onTerminalExit((event) => {
      if (event.id !== termId) return
      term.write(
        `\r\n\x1b[38;5;244m[process exited${event.code != null ? ` · ${event.code}` : ''}]\x1b[0m\r\n`,
      )
    })

    const input = term.onData((data) => {
      window.holo.terminalWrite({ id: termId, data }).catch(() => {})
    })
    const resize = term.onResize(sendSize)

    try {
      fit.fit()
    } catch {
      /* the panel can be hidden during mount */
    }
    sendSize()

    // The shell may have printed its first prompt before this view mounted.
    // Main keeps that output buffered until attach and flushes it as a normal
    // terminal:data event, preserving order with later output.
    window.holo
      .terminalAttach({ id: termId })
      .then((result) => {
        if (result && result.shell) shellRef.current = result.shell
      })
      .catch(() => {})

    const isPowerShell = () =>
      shellRef.current === 'powershell' ||
      (!shellRef.current && /Windows/i.test(navigator.userAgent))

    const copySelection = async () => {
      const selection = term.getSelection()
      if (!selection) return false
      try {
        await window.holo.writeClipboard(selection)
      } catch {
        /* ignore */
      }
      term.clearSelection()
      return true
    }

    const pasteClipboard = () => {
      // Let PSReadLine paste from the Windows clipboard. Unlike writing the
      // text straight into the pty, this inserts multi-line text into the
      // editing buffer and waits for Enter instead of executing line by line.
      if (isPowerShell()) {
        window.holo.terminalWrite({ id: termId, data: '\x16' }).catch(() => {})
        return
      }
      window.holo
        .readClipboard()
        .then((text) => {
          if (text) term.paste(String(text))
        })
        .catch(() => {})
    }

    // The same Ctrl+V can arrive both as a keydown and as a native paste
    // event. PSReadLine pastes the whole clipboard for each one, so collapse
    // the burst into a single paste.
    let lastPasteAt = 0
    const requestPaste = () => {
      const now = Date.now()
      if (now - lastPasteAt < 500) return
      lastPasteAt = now
      pasteClipboard()
    }

    // A native paste event (context menu, Shift+Insert, etc.) would bypass
    // the key handler and dump raw text into the shell. Route PowerShell
    // pastes through PSReadLine's own Ctrl+V handler instead.
    const onPaste = (event) => {
      if (!isPowerShell()) return
      event.preventDefault()
      event.stopPropagation()
      requestPaste()
    }
    container.addEventListener('paste', onPaste, true)

    term.attachCustomKeyEventHandler((event) => {
      if (event.type !== 'keydown') return true
      const key = event.key.toLowerCase()
      const ctrl = event.ctrlKey || event.metaKey

      // Windows Terminal conventions: Ctrl+C copies a selection; without a
      // selection it falls through to the shell as a real interrupt (^C).
      if (ctrl && key === 'c') {
        if (term.hasSelection()) {
          event.preventDefault()
          copySelection()
          return false
        }
        return true
      }
      if ((ctrl && key === 'v') || (event.shiftKey && key === 'insert')) {
        event.preventDefault()
        if (!event.repeat) requestPaste()
        return false
      }
      if (ctrl && key === 'insert') {
        event.preventDefault()
        copySelection()
        return false
      }
      return true
    })

    return () => {
      container.removeEventListener('paste', onPaste, true)
      input.dispose()
      resize.dispose()
      offData()
      offExit()
      term.dispose()
      termRef.current = null
      fitRef.current = null
    }
  }, [termId, cwd])

  useEffect(() => {
    const onAction = (event) => {
      if (event.detail?.termId !== termId) return
      if (event.detail.action === 'clear') {
        // Ctrl+L is PSReadLine's clear-screen and redraw-prompt command.
        window.holo
          .terminalWrite({ id: termId, data: '\x0c' })
          .catch(() => {})
        termRef.current?.clear()
      }
      if (event.detail.action === 'focus') termRef.current?.focus()
    }
    document.addEventListener('holo:terminal-action', onAction)
    return () => document.removeEventListener('holo:terminal-action', onAction)
  }, [termId])

  useEffect(() => {
    if (!active) return undefined
    const frame = requestAnimationFrame(() => {
      try {
        fitRef.current?.fit()
      } catch {
        /* ignore */
      }
      termRef.current?.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [active])

  useEffect(() => {
    const element = containerRef.current
    if (!element) return undefined
    const observer = new ResizeObserver(() => {
      if (!active) return
      try {
        fitRef.current?.fit()
      } catch {
        /* ignore */
      }
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [active])

  return (
    <div
      ref={containerRef}
      className="terminal-view"
      style={{ display: active ? 'flex' : 'none' }}
    />
  )
}
