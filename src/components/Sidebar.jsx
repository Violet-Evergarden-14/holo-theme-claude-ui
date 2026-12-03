import { FolderOpen, Plus, Settings, Trash2 } from 'lucide-react'
import avatar from '../assets/holo/avatar.jpg'
import holoQ from '../assets/holo/holo-q.png'
import planner from '../assets/holo/planner.png'
import holoApple from '../assets/holo/holo-apple.png'
import FileExplorer from './FileExplorer.jsx'
import { basename } from '../lib/tools.js'

const SESSION_AVATARS = [holoQ, planner, holoApple]

function avatarFor(id) {
  let hash = 0
  for (let i = 0; i < (id || '').length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0
  }
  return SESSION_AVATARS[Math.abs(hash) % SESSION_AVATARS.length]
}

function groupSessions(sessions) {
  const groups = new Map()
  const now = new Date()
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime()
  for (const session of sessions) {
    const ts = session.updatedAt || 0
    let label = '更早'
    if (ts >= startOfToday) label = '今天'
    else if (ts >= startOfToday - 86400000) label = '昨天'
    else if (ts >= startOfToday - 86400000 * 7) label = '最近 7 天'
    if (!groups.has(label)) groups.set(label, [])
    groups.get(label).push(session)
  }
  return [...groups.entries()]
}

function timeLabel(ts) {
  if (!ts) return ''
  const date = new Date(ts)
  const now = new Date()
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  if (sameDay) {
    return `${String(date.getHours()).padStart(2, '0')}:${String(
      date.getMinutes(),
    ).padStart(2, '0')}`
  }
  return `${date.getMonth() + 1}/${date.getDate()}`
}

export default function Sidebar({
  sessions,
  currentId,
  cwd,
  model,
  host,
  messages,
  selectedFile,
  onNew,
  onSelect,
  onDelete,
  onOpenFile,
  onPickFolder,
  onOpenSettings,
}) {
  const groups = groupSessions(sessions)

  return (
    <aside className="sidebarCol sidebar" data-horo-sidebar="">
      <div className="sidebar_head">
        <div className="project-head">
          <div className="project-name" title={cwd}>
            <FolderOpen size={13} />
            <span>{cwd ? basename(cwd) : '未选择目录'}</span>
          </div>
          <button
            type="button"
            className="project-switch"
            onClick={onPickFolder}
          >
            切换
          </button>
        </div>
        <button type="button" className="new-chat" onClick={onNew}>
          <Plus size={15} />
          <span>新会话</span>
          <span className="new-chat-key">Ctrl+N</span>
        </button>
      </div>

      <div className="sidebar_scroll session-list">
        <div className="sidebar-section-label">
          会话
          <span>{sessions.length}</span>
        </div>
        {groups.length === 0 ? (
          <div className="sidebar-empty">还没有会话，问她点什么吧。</div>
        ) : null}
        {groups.map(([label, rows]) => (
          <section key={label} className="session-group">
            <div className="group_label">{label}</div>
            {rows.map((session) => (
              <div
                key={session.id}
                className="session-row"
                role="treeitem"
                aria-selected={session.id === currentId}
                onClick={() => onSelect(session.id)}
              >
                <img
                  className="session-avatar"
                  src={avatarFor(session.id)}
                  alt=""
                  draggable={false}
                />
                <div className="session-main">
                  <div className="session-title">
                    {session.title || '未命名会话'}
                  </div>
                  <div className="session-meta">
                    <span>{timeLabel(session.updatedAt)}</span>
                    <span className="session-cwd">
                      {session.cwd ? basename(session.cwd) : ''}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  className="session-delete"
                  title="删除会话"
                  onClick={(event) => {
                    event.stopPropagation()
                    onDelete(session.id)
                  }}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </section>
        ))}
      </div>

      <div className="sidebar-project">
        <div className="sidebar-project-head">
          <span>项目文件</span>
          <small>{cwd ? basename(cwd) : ''}</small>
        </div>
        <FileExplorer
          cwd={cwd}
          messages={messages}
          selected={selectedFile}
          onOpenFile={onOpenFile}
        />
      </div>

      <div className="sidebar_bottom">
        <div className="account" data-horo-account="" title="赫萝的苹果">
          <img className="account-avatar" src={avatar} alt="" draggable={false} />
          <div className="account-text">
            <div className="account-name">赫萝的苹果</div>
            <div className="account-sub">
              {model || 'Claude Code'}
              {host ? ` · ${host}` : ''}
            </div>
          </div>
          <button
            type="button"
            className="icon-btn account-settings"
            title="设置"
            onClick={(event) => {
              event.stopPropagation()
              onOpenSettings()
            }}
          >
            <Settings size={15} />
          </button>
        </div>
      </div>
    </aside>
  )
}
