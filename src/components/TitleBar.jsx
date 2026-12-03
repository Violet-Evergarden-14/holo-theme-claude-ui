import { useState } from 'react'
import {
  ChevronDown,
  FolderOpen,
  Minus,
  Moon,
  PanelRight,
  PanelRightClose,
  Settings,
  Square,
  Sun,
  X,
} from 'lucide-react'
import { basename } from '../lib/tools.js'
import ModelMenu from './ModelMenu.jsx'
import { version } from '../../package.json'

export default function TitleBar({
  folder,
  model,
  host,
  configured,
  provider,
  config,
  dark,
  workspaceOpen,
  onToggleWorkspace,
  onToggleTheme,
  onOpenSettings,
  onPickFolder,
  onChange,
  onSelectModel,
}) {
  const [modelMenuOpen, setModelMenuOpen] = useState(() =>
    new URLSearchParams(window.location.search).has('modelmenu'),
  )
  return (
    <header className="titlebar">
      <div className="titlebar_brand">
        <span className="brand-mark">H</span>
        <span className="brand-name">HOLO</span>
        <span className="brand-sub">CLAUDE CODE</span>
        <span className="brand-version">v{version}</span>
      </div>

      <button
        type="button"
        className="chip folder-chip"
        onClick={onPickFolder}
        title={folder || '选择工作目录'}
      >
        <FolderOpen size={14} />
        <span>{folder ? basename(folder) : '选择工作目录'}</span>
      </button>

      <div className="titlebar-spacer" />

      <button
        type="button"
        className="chip engine-chip no-drag"
        title={`${model || ''}${host ? ` · ${host}` : ''}`}
        aria-haspopup="menu"
        aria-expanded={modelMenuOpen}
        onClick={() => setModelMenuOpen((value) => !value)}
      >
        <span className={`engine-dot${configured ? '' : ' is-off'}`} />
        <span className="engine-model">{model || 'Claude Code'}</span>
        {host ? <span className="engine-host">{host}</span> : null}
        <ChevronDown size={12} className="engine-chevron" />
      </button>

      {modelMenuOpen ? (
        <ModelMenu
          provider={provider}
          config={config}
          onChange={onChange}
          onSelectModel={onSelectModel}
          onOpenSettings={onOpenSettings}
          onClose={() => setModelMenuOpen(false)}
        />
      ) : null}

      <button
        type="button"
        className="icon-btn no-drag"
        onClick={onToggleWorkspace}
        title={workspaceOpen ? '收起工具面板' : '展开工具面板'}
      >
        {workspaceOpen ? <PanelRightClose size={16} /> : <PanelRight size={16} />}
      </button>

      <button
        type="button"
        className="icon-btn no-drag"
        onClick={onToggleTheme}
        title={dark ? '切换到浅色' : '切换到深色'}
      >
        {dark ? <Sun size={16} /> : <Moon size={16} />}
      </button>

      <button
        type="button"
        className="icon-btn no-drag"
        onClick={onOpenSettings}
        title="设置"
      >
        <Settings size={16} />
      </button>

      <div className="window-controls no-drag">
        <button
          type="button"
          className="winbtn"
          onClick={() => window.holo.minimize()}
          title="最小化"
        >
          <Minus size={15} />
        </button>
        <button
          type="button"
          className="winbtn"
          onClick={() => window.holo.maximize()}
          title="最大化"
        >
          <Square size={12} />
        </button>
        <button
          type="button"
          className="winbtn winbtn-close"
          onClick={() => window.holo.close()}
          title="关闭"
        >
          <X size={15} />
        </button>
      </div>
    </header>
  )
}
