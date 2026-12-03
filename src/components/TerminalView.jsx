import { useEffect, useRef } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { basename } from '../lib/tools.js'

const PROMPT_MARK = '__HOLO_PROMPT__'
const COMPLETE_MARK = '__HOLO_COMPLETE__'

function decodeBase64(value) {
  try {
    const bytes = Uint8Array.from(atob(value), (char) => char.charCodeAt(0))
    return new TextDecoder().decode(bytes)
  } catch {
    return ''
  }
}

function encodeBase64(text) {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function lastToken(text) {
  const match = text.match(/([^\s]*)$/)
  return match ? match[1] : ''
}

function commonPrefix(values) {
  if (!values.length) return ''
  let prefix = values[0]
  for (const value of values.slice(1)) {
    while (prefix && !value.startsWith(prefix)) prefix = prefix.slice(0, -1)
  }
  return prefix
}

export default function TerminalView({ termId, cwd, active }) {
  const containerRef = useRef(null)
  const termRef = useRef(null)
  const fitRef = useRef(null)
  const pathRef = useRef(cwd || '')

  useEffect(() => {
    const container = containerRef.current
    if (!container || !termId) return undefined

    const term = new Terminal({
      fontFamily: 'Consolas, "Cascadia Mono", "Microsoft YaHei", monospace',
      fontSize: 12.5,
      lineHeight: 1.3,
      cursorBlink: true,
      convertEol: true,
      scrollback: 6000,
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
    try {
      fit.fit()
    } catch {
      /* the panel can be hidden during mount */
    }

    let line = ''
    let pending = ''
    let busy = false

    const prompt = (path = pathRef.current || '') => {
      const where = path ? ` ${path}` : ''
      term.write(
        `\x1b[38;5;180mPS\x1b[0m\x1b[38;5;223m${where}\x1b[0m\x1b[38;5;180m>\x1b[0m `,
      )
    }

    const redraw = () => {
      term.write('\r\x1b[K')
      prompt(pathRef.current)
      if (line) term.write(line)
    }

    const handleCompletion = (payload) => {
      let parsed = []
      try {
        parsed = JSON.parse(decodeBase64(payload) || '[]')
      } catch {
        return
      }
      const list = Array.isArray(parsed) ? parsed : parsed ? [parsed] : []
      const values = list
        .map((item) => String(item.text || ''))
        .filter(Boolean)
      if (!values.length) return
      const token = lastToken(line)
      if (values.length === 1) {
        line = line.slice(0, line.length - token.length) + values[0]
        redraw()
        return
      }
      const prefix = commonPrefix(values)
      if (prefix.length > token.length) {
        line = line.slice(0, line.length - token.length) + prefix
      }
      term.write('\r\n')
      const limit = 80
      for (const item of list.slice(0, limit)) {
        term.writeln(`  ${item.display || item.text || ''}`)
      }
      if (list.length > limit) {
        term.writeln(`  … ${list.length - limit} more`)
      }
      redraw()
    }

    const consume = (text) => {
      pending += text
      while (true) {
        const promptIndex = pending.indexOf(PROMPT_MARK)
        const completeIndex = pending.indexOf(COMPLETE_MARK)
        if (promptIndex === -1 && completeIndex === -1) break
        const usePrompt =
          promptIndex !== -1 &&
          (completeIndex === -1 || promptIndex < completeIndex)
        const index = usePrompt ? promptIndex : completeIndex
        const mark = usePrompt ? PROMPT_MARK : COMPLETE_MARK
        const before = pending.slice(0, index)
        if (before) term.write(before)
        const rest = pending.slice(index + mark.length)
        const newline = rest.indexOf('\n')
        if (newline === -1) {
          pending = mark + rest
          return
        }
        const payload = rest.slice(0, newline).replace(/\r$/, '').trim()
        pending = rest.slice(newline + 1)
        if (usePrompt) {
          const path = decodeBase64(payload)
          if (path) pathRef.current = path
          busy = false
          prompt(path || pathRef.current)
        } else {
          handleCompletion(payload)
        }
      }
      if (!pending) return
      let hold = 0
      for (const mark of [PROMPT_MARK, COMPLETE_MARK]) {
        for (
          let size = Math.min(mark.length - 1, pending.length);
          size > 0;
          size -= 1
        ) {
          if (mark.startsWith(pending.slice(-size))) {
            if (size > hold) hold = size
            break
          }
        }
      }
      if (hold < pending.length) {
        term.write(pending.slice(0, pending.length - hold))
      }
      pending = hold === 0 ? '' : pending.slice(pending.length - hold)
    }

    const offData = window.holo.onTerminalData((event) => {
      if (event.id !== termId) return
      consume(event.data || '')
    })
    const offExit = window.holo.onTerminalExit((event) => {
      if (event.id !== termId) return
      term.write(
        `\r\n\x1b[38;5;244m[process exited${event.code != null ? ` · ${event.code}` : ''}]\x1b[0m\r\n`,
      )
    })

    const handleInput = (data) => {
      for (const char of data) {
        if (char === '\r' || char === '\n') {
          term.write('\r\n')
          const command = line.trim()
          line = ''
          if (!command) {
            prompt()
            continue
          }
          busy = true
          window.holo.terminalWrite({ id: termId, data: `${command}\n` })
        } else if (char === '\x7f') {
          if (line) {
            line = line.slice(0, -1)
            term.write('\b \b')
          }
        } else if (char === '\x03') {
          line = ''
          term.write('^C\r\n')
          prompt()
        } else if (char >= ' ') {
          line += char
          term.write(char)
        }
      }
    }

    const requestCompletion = () => {
      if (busy) return
      window.holo.terminalWrite({
        id: termId,
        data: `${COMPLETE_MARK}${encodeBase64(line)}\n`,
      })
    }

    const readClipboard = async () => {
      try {
        const text = await window.holo.readClipboard()
        if (text) {
          handleInput(String(text).replace(/\r\n/g, '\r').replace(/\n/g, '\r'))
        }
      } catch {
        /* clipboard unavailable */
      }
    }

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

    term.attachCustomKeyEventHandler((event) => {
      if (event.type !== 'keydown') return true
      const key = event.key.toLowerCase()
      const ctrl = event.ctrlKey || event.metaKey

      if (key === 'tab' && !event.ctrlKey && !event.altKey && !event.metaKey) {
        event.preventDefault()
        requestCompletion()
        return false
      }
      // Windows Terminal conventions: Ctrl+C copies a selection, Ctrl+V
      // pastes. With no selection Ctrl+C falls through to the line editor.
      if (ctrl && key === 'c') {
        if (term.hasSelection()) {
          event.preventDefault()
          copySelection()
          return false
        }
        return true
      }
      if (ctrl && key === 'v') {
        event.preventDefault()
        readClipboard()
        return false
      }
      if (ctrl && key === 'insert') {
        event.preventDefault()
        copySelection()
        return false
      }
      if (event.shiftKey && key === 'insert') {
        event.preventDefault()
        readClipboard()
        return false
      }
      return true
    })

    const input = term.onData(handleInput)

    pathRef.current = cwd || ''
    term.writeln(
      `\x1b[38;5;180mHOLO TERMINAL\x1b[0m \x1b[38;5;244m· PowerShell · ${basename(cwd || '')}\x1b[0m`,
    )
    term.writeln(
      '\x1b[38;5;244mTab 补全 · Ctrl+C 复制选区 / Ctrl+V 粘贴\x1b[0m',
    )
    term.writeln('')
    prompt(pathRef.current)

    return () => {
      input.dispose()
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
        termRef.current?.clear()
        const where = pathRef.current ? ` ${pathRef.current}` : ''
        termRef.current?.write(
          `\x1b[38;5;180mPS\x1b[0m\x1b[38;5;223m${where}\x1b[0m\x1b[38;5;180m>\x1b[0m `,
        )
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
