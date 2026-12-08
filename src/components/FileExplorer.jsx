import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ChevronDown,
  ChevronRight,
  Copy,
  FileText,
  Folder,
  FolderOpen,
  Pencil,
} from 'lucide-react'
import { basename } from '../lib/tools.js'

const EDIT_TOOLS = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit'])

function TreeNode({
  entry,
  level,
  expanded,
  children,
  onToggle,
  onOpen,
  onContextMenu,
  selected,
}) {
  const open = expanded.has(entry.rel)
  return (
    <div>
      <button
        type="button"
        className={`tree-row${selected === entry.rel ? ' is-active' : ''}`}
        style={{ paddingLeft: `${8 + level * 14}px` }}
        title={entry.rel}
        onClick={() => (entry.dir ? onToggle(entry.rel) : onOpen(entry.rel))}
        onContextMenu={(event) => onContextMenu(event, entry)}
      >
        <span className="tree-chevron">
          {entry.dir ? (
            open ? (
              <ChevronDown size={12} />
            ) : (
              <ChevronRight size={12} />
            )
          ) : null}
        </span>
        {entry.dir ? (
          open ? (
            <FolderOpen size={14} />
          ) : (
            <Folder size={14} />
          )
        ) : (
          <FileText size={14} />
        )}
        <span className="tree-name">{entry.name}</span>
      </button>
      {entry.dir && open && children[entry.rel]
        ? children[entry.rel].map((child) => (
            <TreeNode
              key={child.rel}
              entry={child}
              level={level + 1}
              expanded={expanded}
              children={children}
              onToggle={onToggle}
              onOpen={onOpen}
              onContextMenu={onContextMenu}
              selected={selected}
            />
          ))
        : null}
    </div>
  )
}

export default function FileExplorer({
  cwd,
  messages,
  selected,
  onOpenFile,
}) {
  const [tab, setTab] = useState('files')
  const [children, setChildren] = useState({})
  const [expanded, setExpanded] = useState(() => new Set())
  const [error, setError] = useState('')
  const [menu, setMenu] = useState(null)
  const [notice, setNotice] = useState('')
  const [renameTarget, setRenameTarget] = useState(null)
  const [renameValue, setRenameValue] = useState('')
  const [renameError, setRenameError] = useState('')
  const [renaming, setRenaming] = useState(false)
  const noticeTimer = useRef(0)
  const expandedRef = useRef(expanded)
  const refreshSeq = useRef(0)
  const renameInputRef = useRef(null)

  const loadDir = useCallback(
    async (rel) => {
      if (!cwd) return
      const result = await window.holo.listWorkspace({ cwd, rel })
      if (!result || result.ok === false) {
        setError((result && result.error) || '读取工作目录失败')
        return
      }
      setError('')
      setChildren((prev) => ({ ...prev, [rel]: result.entries }))
    },
    [cwd],
  )

  useEffect(() => {
    setChildren({})
    setExpanded(new Set())
    setError('')
    if (cwd) loadDir('')
  }, [cwd, loadDir])

  useEffect(() => {
    expandedRef.current = expanded
  }, [expanded])

  /** Reload the root and every expanded directory. Files can be created by
   * the agent, the terminal or another program while the tree is visible. */
  const refreshTree = useCallback(async () => {
    if (!cwd) return
    const seq = ++refreshSeq.current
    const dirs = ['', ...expandedRef.current]
    const results = await Promise.all(
      dirs.map(async (rel) => {
        try {
          return {
            rel,
            result: await window.holo.listWorkspace({ cwd, rel }),
          }
        } catch (error) {
          return {
            rel,
            result: { ok: false, error: String((error && error.message) || error) },
          }
        }
      }),
    )
    if (seq !== refreshSeq.current) return
    const updates = {}
    const missing = []
    for (const { rel, result } of results) {
      if (result && result.ok) updates[rel] = result.entries
      else if (result && result.ok === false) missing.push(rel)
    }
    setChildren((prev) => ({ ...prev, ...updates }))
    if (missing.length) {
      setExpanded((prev) => {
        const next = new Set(prev)
        for (const rel of missing) next.delete(rel)
        return next
      })
    }
    if (!updates['']) {
      const rootError = results.find((item) => item.rel === '')
      setError((rootError && rootError.result && rootError.result.error) || '读取工作目录失败')
    } else {
      setError('')
    }
  }, [cwd])

  useEffect(() => {
    const off = window.holo.onWorkspaceChanged?.((event) => {
      if (!event || !cwd) return
      const normalize = (value) =>
        String(value || '')
          .replace(/\\/g, '/')
          .replace(/\/+$/, '')
          .toLowerCase()
      if (normalize(event.cwd) !== normalize(cwd)) return
      refreshTree()
    })
    return () => {
      if (typeof off === 'function') off()
    }
  }, [cwd, refreshTree])

  useEffect(() => {
    if (tab !== 'files' || !cwd) return
    refreshTree()
  }, [tab, cwd, refreshTree])

  useEffect(() => {
    const onFocus = () => refreshTree()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [refreshTree])

  const toggleDir = async (rel) => {
    if (expanded.has(rel)) {
      setExpanded((prev) => {
        const next = new Set(prev)
        next.delete(rel)
        return next
      })
      return
    }
    // Always read on expand; a cached folder may have changed since the last
    // visit (new files, deleted files, renames).
    await loadDir(rel)
    setExpanded((prev) => new Set(prev).add(rel))
  }

  const changes = useMemo(() => {
    const map = new Map()
    for (const message of messages || []) {
      if (message.role !== 'assistant') continue
      for (const block of message.blocks || []) {
        if (block.type !== 'tool' || !EDIT_TOOLS.has(block.name)) continue
        const path = block.input && block.input.file_path
        if (typeof path !== 'string' || !path) continue
        map.set(path, {
          path,
          name: basename(path),
          status: block.isError ? 'error' : 'ok',
        })
      }
    }
    return [...map.values()]
  }, [messages])

  const absolutePath = (rel) => {
    if (!cwd) return rel
    const separator = cwd.includes('\\') ? '\\' : '/'
    const root = cwd.replace(/[\\/]+$/, '')
    const rest = rel
      .replace(/[\\/]+/g, '/')
      .split('/')
      .filter(Boolean)
      .join(separator)
    return rest ? `${root}${separator}${rest}` : root
  }

  const openMenu = (event, entry) => {
    event.preventDefault()
    event.stopPropagation()
    const width = 176
    const height = 158
    setMenu({
      entry,
      x: Math.min(event.clientX, window.innerWidth - width - 8),
      y: Math.min(event.clientY, window.innerHeight - height - 8),
    })
  }

  const showNotice = (text) => {
    setNotice(text)
    window.clearTimeout(noticeTimer.current)
    noticeTimer.current = window.setTimeout(() => setNotice(''), 1500)
  }

  const copyValue = async (value, label) => {
    setMenu(null)
    try {
      await window.holo.writeClipboard(value)
      showNotice(`已复制${label}`)
    } catch {
      showNotice('复制失败')
    }
  }

  const beginRename = (entry) => {
    setMenu(null)
    setRenameTarget(entry)
    setRenameValue(entry.name)
    setRenameError('')
    window.setTimeout(() => {
      renameInputRef.current?.focus()
      renameInputRef.current?.select()
    }, 0)
  }

  const confirmRename = async () => {
    if (!renameTarget || renaming) return
    const name = renameValue.trim()
    if (!name || name === renameTarget.name) {
      setRenameTarget(null)
      return
    }
    setRenaming(true)
    setRenameError('')
    try {
      const result = await window.holo.renameWorkspace({
        cwd,
        rel: renameTarget.rel,
        name,
      })
      if (!result || !result.ok) {
        setRenameError((result && result.error) || '重命名失败')
        return
      }
      const oldRel = renameTarget.rel
      const newRel = result.rel
      setExpanded((prev) => {
        const next = new Set()
        for (const rel of prev) {
          if (rel === oldRel || rel.startsWith(`${oldRel}/`)) {
            next.add(`${newRel}${rel.slice(oldRel.length)}`)
          } else {
            next.add(rel)
          }
        }
        return next
      })
      setRenameTarget(null)
      showNotice('已重命名')
      window.setTimeout(refreshTree, 30)
    } finally {
      setRenaming(false)
    }
  }

  useEffect(() => {
    if (!menu) return undefined
    const close = () => setMenu(null)
    const onKey = (event) => {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('resize', close)
    // Do not listen to document scroll here: while the assistant is
    // streaming, the chat auto-scrolls and would close this menu the moment
    // it opens. Menu clicks and Escape are handled below.
    document.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('resize', close)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [menu])

  useEffect(
    () => () => {
      window.clearTimeout(noticeTimer.current)
    },
    [],
  )

  return (
    <div className="file-explorer">
      <div className="workspace-tabs file-explorer-tabs">
        <button
          type="button"
          className={tab === 'files' ? 'is-active' : ''}
          onClick={() => setTab('files')}
        >
          文件
        </button>
        <button
          type="button"
          className={tab === 'changes' ? 'is-active' : ''}
          onClick={() => setTab('changes')}
        >
          变更
          {changes.length > 0 ? (
            <span className="workspace-count">{changes.length}</span>
          ) : null}
        </button>
      </div>

      {tab === 'files' ? (
        <div className="file-explorer-tree">
          {!cwd ? (
            <div className="workspace-hint">还没有工作目录</div>
          ) : error ? (
            <div className="workspace-hint is-error">{error}</div>
          ) : children[''] ? (
            children[''].length === 0 ? (
              <div className="workspace-hint">空文件夹</div>
            ) : (
              children[''].map((entry) => (
                <TreeNode
                  key={entry.rel}
                  entry={entry}
                  level={0}
                  expanded={expanded}
                  children={children}
                  onToggle={toggleDir}
                  onOpen={onOpenFile}
                  onContextMenu={openMenu}
                  selected={selected}
                />
              ))
            )
          ) : (
            <div className="workspace-hint">读取中…</div>
          )}
        </div>
      ) : (
        <div className="changes-list">
          {changes.length === 0 ? (
            <div className="workspace-hint">这次会话还没有改文件</div>
          ) : (
            changes.map((change) => (
              <button
                type="button"
                className="change-row"
                key={change.path}
                title={change.path}
                onClick={() => onOpenFile(change.path)}
              >
                <FileText size={14} />
                <span className="change-name">{change.name}</span>
                <span
                  className={`change-status${
                    change.status === 'error' ? ' is-error' : ''
                  }`}
                >
                  {change.status === 'error' ? '失败' : '已改'}
                </span>
              </button>
            ))
          )}
        </div>
      )}

      {notice ? <div className="tree-notice">{notice}</div> : null}

      {renameTarget
        ? createPortal(
            <div
              className="overlay"
              role="dialog"
              aria-modal="true"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) {
                  setRenameTarget(null)
                }
              }}
            >
              <div className="dialog-card rename-card">
                <div className="rename-title">
                  <Pencil size={15} />
                  重命名{renameTarget.dir ? '文件夹' : '文件'}
                </div>
                <input
                  ref={renameInputRef}
                  className="rename-input"
                  value={renameValue}
                  onChange={(event) => {
                    setRenameValue(event.target.value)
                    setRenameError('')
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      confirmRename()
                    } else if (event.key === 'Escape') {
                      event.preventDefault()
                      setRenameTarget(null)
                    }
                  }}
                  spellCheck={false}
                />
                {renameError ? (
                  <div className="rename-error">{renameError}</div>
                ) : null}
                <div className="dialog-actions">
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => setRenameTarget(null)}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    className="btn primary"
                    disabled={!renameValue.trim() || renaming}
                    onClick={confirmRename}
                  >
                    {renaming ? '重命名中…' : '重命名'}
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}

      {menu
        ? createPortal(
            <div
              className="tree-menu-layer"
              onMouseDown={() => setMenu(null)}
              onContextMenu={(event) => {
                event.preventDefault()
                setMenu(null)
              }}
            >
              <div
                className="tree-menu"
                style={{ left: menu.x, top: menu.y }}
                onMouseDown={(event) => event.stopPropagation()}
              >
                <div className="tree-menu-title" title={menu.entry.rel}>
                  {menu.entry.name}
                </div>
                <button
                  type="button"
                  onClick={() => beginRename(menu.entry)}
                >
                  <Pencil size={12} />
                  重命名
                </button>
                <button
                  type="button"
                  onClick={() =>
                    copyValue(absolutePath(menu.entry.rel), '完整路径')
                  }
                >
                  <Copy size={12} />
                  复制完整路径
                </button>
                <button
                  type="button"
                  onClick={() => copyValue(menu.entry.rel, '相对路径')}
                >
                  <Copy size={12} />
                  复制相对路径
                </button>
                {menu.entry.dir ? (
                  <button
                    type="button"
                    onClick={() => {
                      toggleDir(menu.entry.rel)
                      setMenu(null)
                    }}
                  >
                    {expanded.has(menu.entry.rel) ? (
                      <Folder size={12} />
                    ) : (
                      <FolderOpen size={12} />
                    )}
                    {expanded.has(menu.entry.rel) ? '收起文件夹' : '展开文件夹'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenFile(menu.entry.rel)
                      setMenu(null)
                    }}
                  >
                    <FileText size={12} />
                    打开文件
                  </button>
                )}
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  )
}
