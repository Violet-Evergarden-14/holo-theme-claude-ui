import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import TitleBar from './components/TitleBar.jsx'
import Sidebar from './components/Sidebar.jsx'
import Chat from './components/Chat.jsx'
import Composer from './components/Composer.jsx'
import ToolPanel from './components/ToolPanel.jsx'
import TavernView from './components/TavernView.jsx'
import Notes from './components/Notes.jsx'
import {
  ConfirmDialog,
  PermissionDialog,
  SettingsDialog,
  UpdateDialog,
} from './components/Dialogs.jsx'
import { MODE_LABELS, nextMode } from './lib/modes.js'
import { buildWorkflow, mergeSubagent, mergeTask } from './lib/workflow.js'
import { prepareImage, readImageFile } from './lib/images.js'
import {
  BootOverlay,
  PeekerLayer,
  ProfileCardLayer,
  SceneLayer,
} from './components/Effects.jsx'
import { applyTheme, cachedDark } from './theme/palette.js'
import { freshSession, textBlock, toolBlock, uid } from './lib/messages.js'
import { demoSession } from './lib/demo.js'

const normalizePath = (value) =>
  String(value || '')
    .replace(/\\/g, '/')
    .replace(/\/+$/, '')
    .toLowerCase()

function appendAssistant(session) {
  return {
    ...session,
    messages: [
      ...session.messages,
      { id: uid(), role: 'assistant', ts: Date.now(), streaming: true, blocks: [] },
    ],
  }
}

/**
 * A steering user message was inserted under the previous assistant bubble.
 * The next assistant content belongs in a new bubble below that message.
 */
function ensureSteerAssistant(session, aux) {
  if (!aux.needAssistant) return session
  aux.needAssistant = false
  const settled = session.messages
    .filter(
      (message) =>
        !(message.role === 'assistant' && message.blocks.length === 0),
    )
    .map((message) =>
      message.role === 'assistant' ? { ...message, streaming: false } : message,
    )
  return appendAssistant({ ...session, messages: settled })
}

/** Finds (or lazily creates) the assistant message a stream is filling. */
function updateLastAssistant(session, updater) {
  const messages = session.messages.slice()
  let index = messages.length - 1
  while (index >= 0 && messages[index].role !== 'assistant') index -= 1
  if (index < 0) {
    messages.push({
      id: uid(),
      role: 'assistant',
      ts: Date.now(),
      streaming: true,
      blocks: [],
    })
    index = messages.length - 1
  }
  const current = messages[index]
  const copy = {
    ...current,
    blocks: current.blocks.map((block) => ({ ...block })),
  }
  updater(copy)
  messages[index] = copy
  return { ...session, messages }
}

function applyEvent(session, event, aux) {
  switch (event.kind) {
    case 'status': {
      const running = Boolean(event.running)
      if (running) return { ...session, running }
      // A stop/result can arrive without a final assistant result event (for
      // example after switching conversations). Clear the streaming caret so
      // the UI cannot look "ready" while a message is still spinning.
      return {
        ...session,
        running: false,
        messages: session.messages.map((message) =>
          message.role === 'assistant' && message.streaming
            ? { ...message, streaming: false, done: true }
            : message,
        ),
      }
    }

    case 'init':
      return {
        ...session,
        sdkSessionId: event.sessionId || session.sdkSessionId,
        model: event.model || session.model,
      }

    case 'message_start': {
      aux.indexMap.clear()
      aux.messageHadStream = false
      return ensureSteerAssistant(session, aux)
    }

    case 'block_start': {
      aux.messageHadStream = true
      const key = uid()
      aux.indexMap.set(event.index, key)
      let block = null
      if (event.blockType === 'text') {
        block = { key, type: 'text', text: '', done: false }
      } else if (
        event.blockType === 'thinking' ||
        event.blockType === 'redacted_thinking'
      ) {
        block = { key, type: 'thinking', text: '', done: false }
      } else if (event.blockType === 'tool_use') {
        block = {
          key,
          type: 'tool',
          toolId: event.toolId,
          name: event.toolName,
          input: null,
          inputJson: '',
          status: 'running',
          result: null,
          isError: false,
          done: false,
        }
      }
      if (block === null) return session
      return updateLastAssistant(session, (message) => {
        message.streaming = true
        message.blocks.push(block)
      })
    }

    case 'block_delta': {
      const key = aux.indexMap.get(event.index)
      if (!key) return session
      return updateLastAssistant(session, (message) => {
        const block = message.blocks.find((item) => item.key === key)
        if (
          block &&
          (block.type === 'text' || block.type === 'thinking') &&
          typeof event.text === 'string'
        ) {
          block.text += event.text
        }
      })
    }

    case 'block_input': {
      const key = aux.indexMap.get(event.index)
      if (!key) return session
      return updateLastAssistant(session, (message) => {
        const block = message.blocks.find((item) => item.key === key)
        if (block && block.type === 'tool') block.inputJson += event.json
      })
    }

    case 'block_stop': {
      const key = aux.indexMap.get(event.index)
      if (!key) return session
      return updateLastAssistant(session, (message) => {
        const block = message.blocks.find((item) => item.key === key)
        if (!block) return
        block.done = true
        if (block.type === 'tool' && block.input === null) {
          if (block.inputJson.trim()) {
            try {
              block.input = JSON.parse(block.inputJson)
            } catch {
              block.input = {}
            }
          } else {
            block.input = {}
          }
        }
      })
    }

    case 'assistant_snapshot': {
      if (aux.messageHadStream) {
        return updateLastAssistant(session, (message) => {
          for (const block of message.blocks) {
            if (block.type !== 'tool' || block.input !== null) continue
            const snap = event.content.find(
              (item) => item.type === 'tool' && item.toolId === block.toolId,
            )
            if (snap) block.input = snap.input || {}
          }
        })
      }
      const blocks = event.content
        .map((item) => {
          if (item.type === 'text') return textBlock(item.text || '')
          if (item.type === 'thinking') {
            return { key: uid(), type: 'thinking', text: item.text || '', done: true }
          }
          if (item.type === 'tool') {
            return toolBlock(item.toolId, item.toolName, item.input || {}, null)
          }
          return null
        })
        .filter(Boolean)
      return updateLastAssistant(session, (message) => {
        message.streaming = true
        message.blocks.push(...blocks)
      })
    }

    case 'tool_result': {
      const content =
        typeof event.content === 'string'
          ? event.content
          : String(event.content ?? '')
      const trimmed =
        content.length > 60000
          ? `${content.slice(0, 60000)}\n…（输出已截断）`
          : content
      return {
        ...session,
        messages: session.messages.map((message) => {
          if (message.role !== 'assistant') return message
          let changed = false
          const blocks = message.blocks.map((block) => {
            if (block.type !== 'tool' || block.toolId !== event.toolUseId) {
              return block
            }
            changed = true
            return {
              ...block,
              result: trimmed,
              isError: Boolean(event.isError),
              status: event.isError ? 'error' : 'ok',
              done: true,
            }
          })
          return changed ? { ...message, blocks } : message
        }),
      }
    }

    case 'result': {
      let next = updateLastAssistant(session, (message) => {
        message.streaming = false
        message.done = true
        // A tool with no result should not spin forever after the turn ends.
        for (const block of message.blocks) {
          if (block.type === 'tool' && block.status === 'running') {
            block.status = 'error'
            block.isError = true
            block.result = block.result ?? '工具没有返回结果。'
          }
        }
      })
      next = {
        ...next,
        running: false,
        updatedAt: Date.now(),
        sdkSessionId: event.sessionId || next.sdkSessionId,
        usage: event.usage || next.usage,
      }
      if (event.isError) {
        next = updateLastAssistant(next, (message) => {
          message.blocks.push({
            key: uid(),
            type: 'error',
            text: String(
              event.result || event.subtype || '本轮没有正常结束。',
            ),
          })
        })
      }
      return next
    }

    case 'error': {
      const next = updateLastAssistant(session, (message) => {
        message.streaming = false
        for (const block of message.blocks) {
          if (block.type === 'tool' && block.status === 'running') {
            block.status = 'error'
            block.isError = true
            block.result = block.result ?? '本轮出错，工具没有返回结果。'
          }
        }
        message.blocks.push({
          key: uid(),
          type: 'error',
          text: event.message || '发生未知错误',
        })
      })
      return { ...next, running: false, updatedAt: Date.now() }
    }

    case 'compact':
      return updateLastAssistant(session, (message) => {
        message.blocks.push({
          key: uid(),
          type: 'notice',
          text: '上下文已压缩，对话仍然连续。',
        })
      })

    case 'notice':
      return updateLastAssistant(session, (message) => {
        message.streaming = false
        for (const block of message.blocks) {
          if (block.type === 'tool' && block.status === 'running') {
            block.status = 'error'
            block.isError = true
            block.result = block.result ?? '本轮已停止，工具没有返回结果。'
          }
        }
        message.blocks.push({
          key: uid(),
          type: 'notice',
          text: event.text || '',
        })
      })

    default:
      return session
  }
}

export default function App() {
  const shotParams = useMemo(
    () => new URLSearchParams(window.location.search),
    [],
  )
  const isShot = shotParams.has('shot')
  const debug = shotParams.has('debug')
  const emptyShot = isShot && shotParams.get('empty') === '1'
  const shotTheme = shotParams.get('theme')
  const shotBoot = shotParams.get('boot') === '1'
  const [config, setConfig] = useState(null)
  const [configLoading, setConfigLoading] = useState(true)
  const [sessions, setSessions] = useState(() =>
    isShot && !emptyShot
      ? [
          {
            id: 'demo-session',
            title: '把侧栏会话按日期分组',
            cwd: 'D:/HoloDemo',
            updatedAt: Date.now(),
            createdAt: Date.now() - 60000,
          },
        ]
      : [],
  )
  const [session, setSession] = useState(() =>
    isShot && !emptyShot
      ? demoSession(shotParams.get('workflow') === '1')
      : freshSession(),
  )
  const [draft, setDraft] = useState('')
  const [attachments, setAttachments] = useState([])
  const [toolTab, setToolTab] = useState(() =>
    new URLSearchParams(window.location.search).get('tool') === 'terminal' ||
    new URLSearchParams(window.location.search).has('terminal')
      ? 'terminal'
      : 'welcome',
  )
  const [toolFile, setToolFile] = useState(null)
  const [tavernOpen, setTavernOpen] = useState(false)
  const [workflowAgents, setWorkflowAgents] = useState([])
  const [workflowTasks, setWorkflowTasks] = useState({})
  const [workflowSignal, setWorkflowSignal] = useState(0)
  const [permissionQueue, setPermissionQueue] = useState(() =>
    isShot && shotParams.get('permission') === '1'
      ? [
          {
            id: 'demo-permission',
            toolName: 'Bash',
            input: {
              command: 'npm test -- --watch=false',
              description: '运行单元测试',
            },
          },
        ]
      : [],
  )
  const permission = permissionQueue[0] || null
  const [settingsOpen, setSettingsOpen] = useState(
    () => isShot && shotParams.get('settings') === '1',
  )
  const [booting, setBooting] = useState(false)
  const [dark, setDark] = useState(() =>
    shotTheme === 'light' ? false : shotTheme === 'dark' ? true : cachedDark(),
  )
  const [themeMode, setThemeMode] = useState(() =>
    shotTheme === 'light'
      ? 'light'
      : shotTheme === 'dark'
        ? 'dark'
        : cachedDark()
          ? 'dark'
          : 'light',
  )
  const [toast, setToast] = useState('')
  const [compacting, setCompacting] = useState(false)
  const [pendingDelete, setPendingDelete] = useState(null)
  const [updateInfo, setUpdateInfo] = useState(null)
  const [updateChecking, setUpdateChecking] = useState(false)
  const updateCheckedRef = useRef(false)
  const sessionRef = useRef(session)
  const configRef = useRef(config)
  const auxRef = useRef({
    indexMap: new Map(),
    messageHadStream: false,
    needAssistant: false,
  })
  const toastTimer = useRef(0)
  const sendRef = useRef(null)
  const runRef = useRef(-1)
  const minRunRef = useRef(0)
  const openingFileRef = useRef('')

  useEffect(() => {
    sessionRef.current = session
  }, [session])
  useEffect(() => {
    configRef.current = config
  }, [config])

  const showToast = useCallback((message, duration = 2400) => {
    setToast(message)
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(''), duration)
  }, [])

  const addAttachments = (items) => {
    const incoming = (Array.isArray(items) ? items : [])
      .filter((item) => item && item.dataUrl)
      .slice(0, 4)
    if (!incoming.length) return
    setAttachments((prev) => {
      const next = [...prev]
      for (const item of incoming) {
        if (next.length >= 4) {
          showToast('最多添加 4 张图片')
          break
        }
        if (Number(item.size || 0) > 12 * 1024 * 1024) {
          showToast('图片仍然过大，请换一张再试')
          continue
        }
        if (next.some((existing) => existing.dataUrl === item.dataUrl)) {
          continue
        }
        next.push({ ...item, id: uid() })
      }
      return next
    })
  }

  const removeAttachment = (id) => {
    setAttachments((prev) => prev.filter((item) => item.id !== id))
  }

  /** Drop/paste files: images become attachments, other files become path
   * references in the composer so the agent can read them with its tools. */
  const handleDroppedFiles = async (files) => {
    const list = Array.from(files || []).filter(Boolean)
    if (!list.length) return
    const images = []
    const paths = []
    for (const file of list) {
      if (file.type && file.type.startsWith('image/')) {
        try {
          const prepared = await readImageFile(file)
          if (prepared) images.push(prepared)
        } catch (error) {
          showToast(String((error && error.message) || error))
        }
      } else {
        const target = window.holo.getFilePath?.(file) || file.path || ''
        if (target) paths.push(target)
        else showToast('无法读取这个文件的路径')
      }
    }
    if (images.length) addAttachments(images)
    if (paths.length) {
      const text = paths
        .map((target) =>
          /\s/.test(target) ? `[文件] "${target}"` : `[文件] ${target}`,
        )
        .join('\n')
      setDraft((prev) => {
        const base = String(prev || '').replace(/\s+$/, '')
        return base ? `${base}\n${text}` : text
      })
      showToast(`已引用 ${paths.length} 个文件`)
      requestAnimationFrame(() => {
        document.querySelector('[data-horo-composer] textarea')?.focus()
      })
    }
  }

  /** Opens a fresh run window so late events from the previous run can't land. */
  const beginRunWindow = useCallback(() => {
    const last = runRef.current
    if (last >= 0) {
      minRunRef.current = Math.max(minRunRef.current, last + 1)
    }
    runRef.current = -1
  }, [])

  const waitForIdle = useCallback(() => {
    if (!sessionRef.current.running) return Promise.resolve()
    return new Promise((resolve) => {
      const started = Date.now()
      const timer = window.setInterval(() => {
        // Interrupt normally lands within a frame or two. Keep the fallback
        // short so "new chat" never looks frozen, and let the run-window
        // filter discard any late events from the old turn.
        if (!sessionRef.current.running || Date.now() - started > 900) {
          window.clearInterval(timer)
          resolve()
        }
      }, 50)
    })
  }, [])

  // Config first (it decides theme + boot overlay); the session index is
  // loaded afterwards so a large history can never delay or suppress boot.
  useEffect(() => {
    let alive = true
    ;(async () => {
      let cfg = null
      try {
        cfg = await window.holo.getConfig()
        if (!alive) return
        // The right workspace is a tool drawer: start collapsed even if it
        // was left open when the app last exited. Opening it during the
        // session works normally (and persists for that session).
        setConfig({ ...cfg, workspaceOpen: false })
        if (!shotTheme) {
          setThemeMode(
            cfg.theme === 'light' || cfg.theme === 'system' ? cfg.theme : 'dark',
          )
        }
        if (!isShot) setSession(freshSession(cfg.lastCwd || ''))
        if (shotBoot || (!isShot && !debug && cfg.boot !== false)) {
          setBooting(true)
        }
      } catch {
        /* the shell is unavailable; the UI still renders */
      } finally {
        if (alive) setConfigLoading(false)
      }
      if (!alive || isShot || !cfg) return
      try {
        const list = await window.holo.listSessions()
        if (alive) setSessions(list)
      } catch {
        /* sidebar just stays empty; sending still works */
      }
    })()
    return () => {
      alive = false
    }
  }, [isShot])

  // theme
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const compute = () =>
      themeMode === 'dark' || (themeMode === 'system' && media.matches)
    const apply = () => {
      const next = compute()
      setDark(next)
      applyTheme(next)
    }
    apply()
    const onChange = () => {
      if (themeMode === 'system') apply()
    }
    if (media.addEventListener) media.addEventListener('change', onChange)
    else media.addListener(onChange)
    return () => {
      if (media.removeEventListener) media.removeEventListener('change', onChange)
      else media.removeListener(onChange)
    }
  }, [themeMode])

  // agent stream
  useEffect(() => {
    const off = window.holo.onEvent((event) => {
      if (!event || typeof event !== 'object') return
      if (event.runId !== undefined) {
        // Ignore runs older than the window we just opened, then lock onto
        // the first event of the new run.
        if (event.runId < minRunRef.current) return
        if (runRef.current === -1) runRef.current = event.runId
        else if (event.runId !== runRef.current) return
      }
      if (event.kind === 'compacting') {
        setCompacting(Boolean(event.active))
        if (event.error) showToast(event.error)
        return
      }
      if (
        event.kind === 'error' ||
        (event.kind === 'status' && event.running === false)
      ) {
        setPermissionQueue((prev) => (prev.length ? [] : prev))
      }
      if (event.kind === 'compact') {
        setCompacting(false)
        setSession((prev) => applyEvent(prev, event, auxRef.current))
        return
      }
      if (event.kind === 'subagent') {
        setWorkflowAgents((prev) => mergeSubagent(prev, event))
        return
      }
      if (event.kind === 'workflow_task') {
        setWorkflowTasks((prev) => mergeTask(prev, event))
        return
      }
      if (event.kind === 'permission') {
        setPermissionQueue((prev) =>
          prev.some((item) => item.id === event.id)
            ? prev
            : [...prev, event],
        )
        return
      }
      setSession((prev) => applyEvent(prev, event, auxRef.current))
    })
    return off
  }, [])

  // persist the active session (debounced)
  useEffect(() => {
    if (isShot || !session || session.messages.length === 0) return
    const timer = window.setTimeout(async () => {
      try {
        await window.holo.saveSession(session)
        setSessions((prev) => {
          const meta = {
            id: session.id,
            title: session.title || '未命名会话',
            cwd: session.cwd || '',
            updatedAt: session.updatedAt || Date.now(),
            createdAt: session.createdAt || Date.now(),
          }
          return [meta, ...prev.filter((item) => item.id !== meta.id)].sort(
            (a, b) => b.updatedAt - a.updatedAt,
          )
        })
      } catch {
        /* ignore transient write failures */
      }
    }, 700)
    return () => window.clearTimeout(timer)
  }, [session, isShot, debug])

  const changeTheme = (mode) => {
    setThemeMode(mode)
    setConfig((prev) => (prev ? { ...prev, theme: mode } : prev))
    window.holo.setConfig({ theme: mode }).catch(() => {})
  }

  const toggleTheme = () => changeTheme(dark ? 'light' : 'dark')

  const changeConfig = (patch) => {
    setConfig((prev) => (prev ? { ...prev, ...patch } : prev))
    window.holo.setConfig(patch).catch(() => {})
    if (patch.theme) setThemeMode(patch.theme)
    if ('bootSound' in patch) {
      try {
        localStorage.setItem('holo.boot.sound', patch.bootSound ? '1' : '0')
      } catch {
        /* ignore */
      }
    }
  }

  const openTavern = () => setTavernOpen(true)

  const openWorkflow = () => {
    changeConfig({ workspaceOpen: true })
    setWorkflowSignal((value) => value + 1)
  }

  const openFile = useCallback(async (rel) => {
    const current = sessionRef.current
    const cwd = current.cwd || configRef.current?.lastCwd
    if (!cwd) return
    const isPptx = /\.pptx$/i.test(rel)
    if (isPptx) {
      if (openingFileRef.current === rel) {
        showToast('这个 PPT 正在渲染，请稍候…')
        return
      }
      if (openingFileRef.current) {
        showToast('另一个 PPT 正在渲染，请稍候…')
        return
      }
      openingFileRef.current = rel
      showToast('正在用 PowerPoint 渲染幻灯片…', 20000)
      // Show the workspace and a themed loading tab immediately; PowerPoint
      // conversion can take several seconds on large decks.
      setToolFile({
        rel,
        name: String(rel).split(/[\\/]/).pop() || rel,
        loading: true,
      })
      setToolTab('file')
      if (!configRef.current || configRef.current.workspaceOpen === false) {
        changeConfig({ workspaceOpen: true })
      }
    }
    try {
      const result = await window.holo.readWorkspace({ cwd, rel })
      setToolFile(
        result && result.ok !== false
          ? result
          : {
              error: (result && result.error) || '读取文件失败',
              rel,
            },
      )
      setToolTab('file')
      if (isPptx && result && result.ok !== false) {
        showToast('PPT 已渲染')
      }
      if (!configRef.current || configRef.current.workspaceOpen === false) {
        changeConfig({ workspaceOpen: true })
      }
    } catch (error) {
      setToolFile({
        error: String((error && error.message) || error),
        rel,
      })
      setToolTab('file')
      showToast('打开文件失败')
    } finally {
      if (isPptx) openingFileRef.current = ''
    }
  }, [showToast])

  const pickFile = useCallback(async () => {
    const current = sessionRef.current
    const cwd = current.cwd || configRef.current?.lastCwd
    if (!cwd) return
    const result = await window.holo.pickWorkspaceFile({ cwd })
    if (result && result.ok) {
      await openFile(result.rel)
    } else if (result && result.error) {
      showToast(result.error)
    }
  }, [openFile, showToast])

  const openTerminal = useCallback(() => {
    setToolTab('terminal')
    if (!configRef.current || configRef.current.workspaceOpen === false) {
      changeConfig({ workspaceOpen: true })
    }
  }, [])

  const shotFile = shotParams.get('file')
  useEffect(() => {
    if (!isShot || !shotFile || !session.cwd || toolFile) return
    openFile(shotFile)
  }, [isShot, shotFile, session.cwd, toolFile, openFile])

  useEffect(() => {
    if (!isShot) return
    if (shotParams.get('tavern') === '1') openTavern()
    // Wait for the persisted config to load; startup closes the drawer once,
    // which would otherwise undo this test-only auto-open.
    if (shotParams.get('workflow') === '1' && config && !config.workspaceOpen) {
      openWorkflow()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isShot, config])

  const shotTab = shotParams.get('tab')
  useEffect(() => {
    if (!isShot || !shotTab || !config) return
    setToolTab(shotTab)
    if (config.workspaceOpen !== true) {
      changeConfig({ workspaceOpen: true })
    }
  }, [isShot, shotTab, config])

  const applyConfigResult = useCallback((result) => {
    if (result && result.config) {
      setConfig((prev) =>
        prev ? { ...prev, ...result.config } : result.config,
      )
    }
    return result
  }, [])

  const resetEngineForSource = useCallback(
    async (connectionId) => {
      const current = sessionRef.current
      if (current.running) {
        window.holo.interrupt().catch(() => {})
        await waitForIdle()
      }
      window.holo.newAgentSession().catch(() => {})
      setSession((prev) => ({
        ...prev,
        sdkSessionId: null,
        connectionId,
        updatedAt: Date.now(),
      }))
      showToast('已切换模型来源，开始新的引擎会话')
    },
    [showToast, waitForIdle],
  )

  const selectModel = useCallback(
    async ({ connectionId, model }) => {
      const previous = configRef.current?.activeConnectionId
      try {
        const result = await window.holo.setActiveModel({
          connectionId,
          model,
        })
        applyConfigResult(result)
        if (result && result.ok) {
          if (previous && previous !== connectionId) {
            await resetEngineForSource(connectionId)
          } else {
            setSession((prev) => ({ ...prev, connectionId }))
          }
        }
        return result
      } catch (error) {
        return {
          ok: false,
          error: String((error && error.message) || error),
        }
      }
    },
    [applyConfigResult, resetEngineForSource],
  )

  const saveConnectionConfig = useCallback(
    async (payload) => {
      const previous = configRef.current?.activeConnectionId
      try {
        const result = await window.holo.saveConnection(payload)
        applyConfigResult(result)
        if (
          result &&
          result.ok &&
          previous &&
          result.config?.activeConnectionId !== previous
        ) {
          await resetEngineForSource(result.config.activeConnectionId)
        }
        return result
      } catch (error) {
        return {
          ok: false,
          error: String((error && error.message) || error),
        }
      }
    },
    [applyConfigResult, resetEngineForSource],
  )

  const deleteConnectionConfig = useCallback(
    async (id) => {
      const previous = configRef.current?.activeConnectionId
      try {
        const result = await window.holo.deleteConnection(id)
        applyConfigResult(result)
        if (
          result &&
          result.ok &&
          previous &&
          result.config?.activeConnectionId !== previous
        ) {
          await resetEngineForSource(result.config.activeConnectionId)
        }
        return result
      } catch (error) {
        return {
          ok: false,
          error: String((error && error.message) || error),
        }
      }
    },
    [applyConfigResult, resetEngineForSource],
  )

  const useClaudeConfig = useCallback(async () => {
    const connections = configRef.current?.provider?.connections || []
    const claudeConnection = connections.find((item) => item.id === 'claude')
    const model = claudeConnection?.models?.[0] || ''
    const result = await selectModel({ connectionId: 'claude', model })
    if (result && result.ok) showToast('已使用 Claude Code 配置')
    else showToast((result && result.error) || '读取 Claude 配置失败')
  }, [selectModel, showToast])

  const checkUpdatesManual = useCallback(async () => {
    if (updateChecking) return null
    setUpdateChecking(true)
    try {
      const result = await window.holo.checkUpdates()
      if (!result || !result.ok) {
        showToast((result && result.error) || '检查更新失败')
      } else if (result.hasUpdate) {
        setUpdateInfo(result)
      } else {
        showToast(`已是最新版本 v${result.current}`)
      }
      return result
    } catch (error) {
      showToast(String((error && error.message) || error))
      return null
    } finally {
      setUpdateChecking(false)
    }
  }, [showToast, updateChecking])

  // One silent check per launch, after the boot reel has cleared.
  useEffect(() => {
    if (
      isShot ||
      !config ||
      config.autoCheckUpdates === false ||
      booting ||
      updateCheckedRef.current
    ) {
      return
    }
    const timer = window.setTimeout(async () => {
      updateCheckedRef.current = true
      try {
        const result = await window.holo.checkUpdates()
        if (result && result.ok && result.hasUpdate) setUpdateInfo(result)
      } catch {
        /* offline / GitHub unreachable: stay quiet */
      }
    }, 4000)
    return () => window.clearTimeout(timer)
  }, [isShot, config, booting])

  const newChat = useCallback(
    async (cwdOverride) => {
      const current = sessionRef.current
      if (current.running) {
        await window.holo.interrupt().catch(() => {})
        await waitForIdle()
      }
      window.holo.newAgentSession().catch(() => {})
      const cwd =
        cwdOverride || current.cwd || configRef.current?.lastCwd || ''
      setSession(freshSession(cwd))
      setAttachments([])
      setWorkflowAgents([])
      setWorkflowTasks({})
      setDraft('')
      setPermissionQueue([])
      beginRunWindow()
      auxRef.current.indexMap.clear()
      auxRef.current.messageHadStream = false
      auxRef.current.needAssistant = false
    },
    [waitForIdle, beginRunWindow],
  )

  // shortcuts
  useEffect(() => {
    const onKey = (event) => {
      // Terminal keys (Tab completion, Ctrl+C/V, etc.) belong to xterm, not
      // to the app's global shortcuts.
      if (
        event.target instanceof Element &&
        event.target.closest('.terminal-view, .xterm')
      ) {
        return
      }
      if (
        event.shiftKey &&
        event.key === 'Tab' &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey
      ) {
        const target = event.target
        if (target instanceof Element && target.closest('[role="dialog"]')) {
          return
        }
        event.preventDefault()
        const current = configRef.current?.permissionMode || 'default'
        const next = nextMode(current)
        changeConfig({ permissionMode: next })
        showToast(`权限模式：${MODE_LABELS[next]}`)
        return
      }
      const mod = event.ctrlKey || event.metaKey
      if (!mod) return
      if (event.key.toLowerCase() === 'n') {
        event.preventDefault()
        newChat()
      } else if (event.key === ',') {
        event.preventDefault()
        setSettingsOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [newChat])

  const pickFolder = useCallback(async () => {
    const picked = await window.holo.pickFolder()
    if (!picked) return
    setConfig((prev) => (prev ? { ...prev, lastCwd: picked } : prev))
    setSettingsOpen(false)

    const current = sessionRef.current
    if (!current.cwd) {
      setSession((prev) => ({ ...prev, cwd: picked }))
      setToolFile(null)
      setToolTab('welcome')
      showToast('工作目录已切换')
      return
    }
    if (normalizePath(current.cwd) === normalizePath(picked)) return

    if (current.running) {
      await window.holo.interrupt().catch(() => {})
      await waitForIdle()
    }
    window.holo.newAgentSession().catch(() => {})
    beginRunWindow()
    setPermissionQueue([])
    setToolFile(null)
    setToolTab('welcome')
    setSession((prev) => ({
      ...prev,
      cwd: picked,
      sdkSessionId: null,
      updatedAt: Date.now(),
      messages:
        prev.messages.length > 0
          ? [
              ...prev.messages,
              {
                id: uid(),
                role: 'assistant',
                ts: Date.now(),
                blocks: [
                  {
                    key: uid(),
                    type: 'notice',
                    text: `工作目录已切换到 ${picked}。对话记录保留，下一轮会使用新的 Claude Code 上下文。`,
                  },
                ],
              },
            ]
          : [],
    }))
    showToast('工作目录已切换；对话保留，下一轮新上下文')
  }, [beginRunWindow, showToast, waitForIdle])

  const selectSession = async (id) => {
    if (id === sessionRef.current.id) return
    if (sessionRef.current.running) {
      await window.holo.interrupt().catch(() => {})
      await waitForIdle()
    }
    const full = await window.holo.getSession(id)
    if (!full) {
      showToast('这个会话已经不在磁盘上了')
      return
    }
    window.holo.newAgentSession().catch(() => {})
    setSession({ ...full, running: false })
    setAttachments([])
    setWorkflowAgents([])
    setWorkflowTasks({})
    setDraft('')
    setAttachments([])
    setPermissionQueue([])
    beginRunWindow()
    auxRef.current.indexMap.clear()
    auxRef.current.messageHadStream = false
    auxRef.current.needAssistant = false
  }

  const deleteSession = (id) => {
    const meta = sessions.find((item) => item.id === id)
    setPendingDelete(meta || { id, title: '这个会话' })
  }

  const confirmDeleteSession = async () => {
    const target = pendingDelete
    if (!target) return
    setPendingDelete(null)
    await window.holo.deleteSession(target.id)
    setSessions((prev) => prev.filter((item) => item.id !== target.id))
    if (sessionRef.current.id === target.id) newChat()
  }

  const send = (overrideText, overrideCwd) => {
    const text = String(overrideText ?? draft).trim()
    const current = sessionRef.current
    const currentBusy =
      current.running ||
      current.messages.some(
        (message) => message.role === 'assistant' && message.streaming,
      )
    const images = attachments
    if (!text && images.length === 0) return
    const provider = configRef.current?.provider
    if (!provider || !provider.configured) {
      setSettingsOpen(true)
      showToast('先在设置里选择模型来源')
      return
    }
    if (
      provider.source === 'custom' &&
      !String(provider.selectedModel || '').trim() &&
      !(provider.models || []).length
    ) {
      setSettingsOpen(true)
      showToast('当前来源还没有模型，请先选择模型')
      return
    }
    const cwd = overrideCwd || current.cwd || configRef.current?.lastCwd
    if (!cwd) {
      pickFolder()
      return
    }

    const userMessage = {
      id: uid(),
      role: 'user',
      ts: Date.now(),
      blocks: [
        text ? textBlock(text) : null,
        ...images.map((image) => ({
          key: uid(),
          type: 'image',
          dataUrl: image.dataUrl,
          mediaType: image.mediaType,
          name: image.name || '图片',
        })),
      ].filter(Boolean),
    }
    const imagePayloads = images
      .map((image) => {
        const match = /^data:([^;]+);base64,(.+)$/s.exec(image.dataUrl || '')
        return match ? { mediaType: match[1], data: match[2] } : null
      })
      .filter(Boolean)

    if (currentBusy) {
      // Steering: keep the current turn alive. The main process queues this
      // at priority "next", and the SDK hands it to the model after the
      // current step rather than waiting for the whole turn.
      auxRef.current.needAssistant = true
      showToast('已插话，会在当前步骤结束后处理')
      setDraft('')
      setAttachments([])
      setSession((prev) => ({
        ...prev,
        updatedAt: Date.now(),
        messages: [...prev.messages, userMessage],
      }))
      window.holo
        .sendMessage({
          prompt: text,
          cwd,
          sdkSessionId: current.sdkSessionId || null,
          steer: true,
          images: imagePayloads,
        })
        .then((result) => {
          if (result && result.ok === false) {
            showToast(result.error || '发送失败')
            return
          }
          if (
            result &&
            typeof result.runId === 'number' &&
            runRef.current === -1
          ) {
            runRef.current = result.runId
          }
        })
        .catch((error) => {
          const message = String(error?.message || error)
          showToast(message)
          setSession((prev) =>
            applyEvent(
              prev,
              { kind: 'error', message },
              auxRef.current,
            ),
          )
        })
      return
    }

    auxRef.current.indexMap.clear()
    auxRef.current.messageHadStream = false
    auxRef.current.needAssistant = false
    setWorkflowAgents([])
    setWorkflowTasks({})
    setDraft('')
    setAttachments([])
    setPermissionQueue([])

    const assistantMessage = {
      id: uid(),
      role: 'assistant',
      ts: Date.now(),
      streaming: true,
      blocks: [],
    }

    setSession((prev) => ({
      ...prev,
      title: prev.title || text.slice(0, 48) || '图片消息',
      cwd,
      updatedAt: Date.now(),
      running: true,
      messages: [...prev.messages, userMessage, assistantMessage],
    }))

    beginRunWindow()
    window.holo
      .sendMessage({
        prompt: text,
        cwd,
        sdkSessionId: current.sdkSessionId || null,
        images: imagePayloads,
      })
      .then((result) => {
        if (result && result.ok === false) {
          showToast(result.error || '发送失败')
          return
        }
        if (result && typeof result.runId === 'number') {
          runRef.current = result.runId
        }
      })
      .catch((error) => {
        const message = String(error?.message || error)
        showToast(message)
        setSession((prev) =>
          applyEvent(
            prev,
            { kind: 'error', message },
            auxRef.current,
          ),
        )
      })
  }
  sendRef.current = send

  useEffect(() => {
    if (!debug) return
    window.__holoDebug = {
      send: (text, cwd) => sendRef.current(text, cwd),
      allow: () =>
        document.querySelector('.permission-card .btn.primary')?.click(),
      state: () => ({
        running: Boolean(document.querySelector('.status-dot.is-running')),
        tools: document.querySelectorAll('.tool-card').length,
        permission: Boolean(document.querySelector('.permission-card')),
      }),
      workflowTask: (event) =>
        setWorkflowTasks((prev) => mergeTask(prev, event)),
      workflowReset: () => setWorkflowTasks({}),
    }
    return () => {
      delete window.__holoDebug
    }
  }, [debug])

  const compactContext = async () => {
    const current = sessionRef.current
    if (!current || current.running || compacting) return
    if (!current.sdkSessionId) {
      showToast('当前会话还没有可释放的上下文')
      return
    }
    setCompacting(true)
    // Compaction is a new engine run; open a fresh run window so its events
    // are not filtered as late events from the previous turn.
    beginRunWindow()
    try {
      const result = await window.holo.compactContext({
        cwd: current.cwd,
        sdkSessionId: current.sdkSessionId,
      })
      if (!result || !result.ok) {
        setCompacting(false)
        showToast((result && result.error) || '释放上下文失败')
      }
    } catch (error) {
      setCompacting(false)
      showToast(String((error && error.message) || error))
    }
  }

  const stop = () => {
    window.holo.interrupt().catch(() => {})
    setCompacting(false)
    setPermissionQueue([])
    // The engine may already be idle while an interrupted stream is still
    // marked streaming; clear it locally so the stop affordance always works.
    setSession((prev) => ({
      ...prev,
      running: false,
      messages: prev.messages.map((message) =>
        message.role === 'assistant' && message.streaming
          ? { ...message, streaming: false, done: true }
          : message,
      ),
    }))
  }

  const respondPermission = (decision) => {
    const target = permission
    if (!target) return
    window.holo
      .respondPermission(target.id, decision)
      .catch(() => {})
    setPermissionQueue((prev) => prev.filter((item) => item.id !== target.id))
  }

  const provider = config?.provider || {
    source: 'none',
    model: '未配置模型',
    host: '',
    baseUrl: '',
    hasAuth: false,
    hasToken: false,
    configured: false,
    claude: config?.claude,
  }
  const configured = Boolean(provider.configured)
  const model =
    provider.selectedModel || provider.model || session.model || '未配置模型'
  const host = provider.host || ''
  const cwd = session.cwd || config?.lastCwd || ''
  const messages = session.messages || []
  const busy =
    Boolean(session.running) ||
    messages.some((message) => message.role === 'assistant' && message.streaming)
  const workflow = useMemo(
    () => buildWorkflow(session, workflowAgents, workflowTasks),
    [session, workflowAgents, workflowTasks],
  )
  const workspaceOpen = config?.workspaceOpen === true
  const workspaceWidth = config?.workspaceWidth || 420
  const permissionMode = config?.permissionMode || 'default'
  const lastCwdRef = useRef('')
  useEffect(() => {
    if (lastCwdRef.current && lastCwdRef.current !== cwd) {
      setToolFile(null)
      setToolTab('welcome')
    }
    lastCwdRef.current = cwd
  }, [cwd])

  if (configLoading) {
    return (
      <div className="app-splash">
        <span className="splash-mark">H</span>
      </div>
    )
  }

  return (
    <div className="app">
      <TitleBar
        folder={cwd}
        model={model}
        host={host}
        configured={configured}
        provider={provider}
        config={config}
        dark={dark}
        workspaceOpen={workspaceOpen}
        onToggleWorkspace={() =>
          changeConfig({ workspaceOpen: !workspaceOpen })
        }
        onToggleTheme={toggleTheme}
        onOpenSettings={() => setSettingsOpen(true)}
        onPickFolder={pickFolder}
        onChange={changeConfig}
        onSelectModel={selectModel}
      />

      <div className="app_body">
        <Sidebar
          sessions={sessions}
          currentId={session.id}
          cwd={cwd}
          model={model}
          host={host}
          messages={messages}
          selectedFile={toolFile?.rel || ''}
          onNew={() => newChat()}
          onSelect={selectSession}
          onDelete={deleteSession}
          onOpenFile={openFile}
          onPickFolder={pickFolder}
          onOpenSettings={() => setSettingsOpen(true)}
        />

        <main className="app-main">
          <Chat
            sessionId={session.id}
            messages={messages}
            workflow={workflow}
            onOpenWorkflow={openWorkflow}
            running={busy}
            configured={configured}
            provider={provider}
            claude={config?.claude}
            onConfigure={() => setSettingsOpen(true)}
            onUseClaude={useClaudeConfig}
            onOpenTavern={openTavern}
            onDropFiles={handleDroppedFiles}
            onStop={stop}
            compacting={compacting}
            onCompact={compactContext}
            onQuick={(text) => {
              setDraft(text)
              requestAnimationFrame(() => {
                document
                  .querySelector('[data-horo-composer] textarea')
                  ?.focus()
              })
            }}
          />
          <Composer
            draft={draft}
            setDraft={setDraft}
            onSend={() => send()}
            onStop={stop}
            running={busy}
            cwd={cwd}
            model={configured ? model : ''}
            usage={session.usage}
            attachments={attachments}
            onAddAttachments={addAttachments}
            onRemoveAttachment={removeAttachment}
            onAttachmentError={showToast}
            onDropFiles={handleDroppedFiles}
            permissionMode={permissionMode}
            onChangePermissionMode={(value) =>
              changeConfig({ permissionMode: value })
            }
          />
        </main>

        <ToolPanel
          open={workspaceOpen}
          cwd={cwd}
          width={workspaceWidth}
          file={toolFile}
          tab={toolTab}
          onTab={setToolTab}
          onClose={() => changeConfig({ workspaceOpen: false })}
          onWidthChange={(value) =>
            changeConfig({ workspaceWidth: value })
          }
          onPickFile={pickFile}
          onPickFolder={pickFolder}
          onToggleTheme={toggleTheme}
          workflow={workflow}
          workflowSignal={workflowSignal}
          onOpenExternal={(file) =>
            window.holo.openWorkspace({ cwd, rel: file.rel })
          }
        />
      </div>

      <TavernView
        open={tavernOpen}
        onClose={() => setTavernOpen(false)}
      />

      {permission ? (
        <PermissionDialog
          request={permission}
          pendingCount={permissionQueue.length}
          onRespond={respondPermission}
        />
      ) : null}

      {settingsOpen ? (
        <SettingsDialog
          config={config || { theme: themeMode }}
          provider={provider}
          claude={config?.claude}
          onClose={() => setSettingsOpen(false)}
          onChange={changeConfig}
          onPickFolder={pickFolder}
          onSaveConnection={saveConnectionConfig}
          onDeleteConnection={deleteConnectionConfig}
          onSetActiveModel={selectModel}
          onCheckUpdates={checkUpdatesManual}
          updateChecking={updateChecking}
        />
      ) : null}

      {pendingDelete ? (
        <ConfirmDialog
          title="删除会话"
          message={`「${pendingDelete.title || '这个会话'}」会从记录里移除，无法恢复。工作区里的文件不会受影响。`}
          note="酒馆的账本会少一页。"
          confirmLabel="删除会话"
          danger
          onCancel={() => setPendingDelete(null)}
          onConfirm={confirmDeleteSession}
        />
      ) : null}

      {updateInfo ? (
        <UpdateDialog
          info={updateInfo}
          onClose={() => setUpdateInfo(null)}
          onOpen={() => {
            const url = updateInfo.downloadUrl || updateInfo.url
            if (url) window.holo.openExternal(url)
            setUpdateInfo(null)
          }}
        />
      ) : null}

      {booting ? (
        <BootOverlay
          soundDefault={Boolean(config?.bootSound)}
          onDone={() => setBooting(false)}
          onSoundChange={(value) => changeConfig({ bootSound: value })}
        />
      ) : null}

      <SceneLayer />
      <PeekerLayer />
      <ProfileCardLayer />
      <Notes />

      {toast ? <div className="toast">{toast}</div> : null}
    </div>
  )
}
