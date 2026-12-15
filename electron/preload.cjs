const { contextBridge, ipcRenderer, webUtils } = require('electron')

function subscribe(channel, callback) {
  const handler = (_event, payload) => callback(payload)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

contextBridge.exposeInMainWorld('holo', {
  getConfig: () => ipcRenderer.invoke('app:get-config'),
  setConfig: (patch) => ipcRenderer.invoke('app:set-config', patch),
  probeProvider: (payload) => ipcRenderer.invoke('provider:probe', payload),
  saveConnection: (payload) =>
    ipcRenderer.invoke('connections:save', payload),
  deleteConnection: (id) => ipcRenderer.invoke('connections:delete', id),
  setActiveModel: (payload) =>
    ipcRenderer.invoke('connections:set-active', payload),
  pickFolder: () => ipcRenderer.invoke('app:pick-folder'),
  openPath: (target) => ipcRenderer.invoke('app:open-path', target),
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
  checkUpdates: () => ipcRenderer.invoke('app:check-updates'),
  downloadUpdate: (payload) => ipcRenderer.invoke('app:download-update', payload),
  cancelUpdateDownload: () =>
    ipcRenderer.invoke('app:cancel-update-download'),
  installUpdate: (payload) => ipcRenderer.invoke('app:install-update', payload),
  onUpdateProgress: (callback) => subscribe('app:update-progress', callback),
  openClaudeDir: () => ipcRenderer.invoke('app:open-claude-dir'),
  getFilePath: (file) => {
    try {
      return webUtils.getPathForFile(file) || ''
    } catch {
      return ''
    }
  },

  sendMessage: (payload) => ipcRenderer.invoke('agent:send', payload),
  compactContext: (payload) => ipcRenderer.invoke('agent:compact', payload),
  interrupt: () => ipcRenderer.invoke('agent:interrupt'),
  newAgentSession: () => ipcRenderer.invoke('agent:new-session'),
  respondPermission: (id, decision) =>
    ipcRenderer.invoke('agent:permission-response', { id, decision }),

  listWorkspace: (payload) => ipcRenderer.invoke('workspace:list', payload),
  readWorkspace: (payload) => ipcRenderer.invoke('workspace:read', payload),
  writeWorkspace: (payload) => ipcRenderer.invoke('workspace:write', payload),
  renameWorkspace: (payload) =>
    ipcRenderer.invoke('workspace:rename', payload),
  saveOffice: (payload) => ipcRenderer.invoke('office:save', payload),
  openWorkspace: (payload) => ipcRenderer.invoke('workspace:open', payload),
  pickWorkspaceFile: (payload) => ipcRenderer.invoke('workspace:pick', payload),

  terminalStart: (payload) => ipcRenderer.invoke('terminal:start', payload),
  terminalAttach: (payload) => ipcRenderer.invoke('terminal:attach', payload),
  terminalWrite: (payload) => ipcRenderer.invoke('terminal:write', payload),
  terminalResize: (payload) => ipcRenderer.invoke('terminal:resize', payload),
  terminalStop: (payload) => ipcRenderer.invoke('terminal:stop', payload),

  readClipboard: () => ipcRenderer.invoke('clipboard:read'),
  writeClipboard: (text) => ipcRenderer.invoke('clipboard:write', text),
  readClipboardImage: () => ipcRenderer.invoke('clipboard:read-image'),

  listSessions: () => ipcRenderer.invoke('sessions:list'),
  getSession: (id) => ipcRenderer.invoke('sessions:get', id),
  saveSession: (session) => ipcRenderer.invoke('sessions:save', session),
  deleteSession: (id) => ipcRenderer.invoke('sessions:delete', id),

  onEvent: (callback) => subscribe('agent:event', callback),
  onMaximized: (callback) => subscribe('window:maximized', callback),
  onTerminalData: (callback) => subscribe('terminal:data', callback),
  onTerminalExit: (callback) => subscribe('terminal:exit', callback),
  onWorkspaceChanged: (callback) => subscribe('workspace:changed', callback),

  minimize: () => ipcRenderer.send('window:minimize'),
  maximize: () => ipcRenderer.send('window:maximize'),
  close: () => ipcRenderer.send('window:close'),
})
