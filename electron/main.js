import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  net,
  protocol,
  shell,
  Tray,
} from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import { spawn } from 'node:child_process'
import pty from 'node-pty'
import { randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import mammoth from 'mammoth'
import XLSX from 'xlsx'
import JSZip from 'jszip'
import { AgentRunner } from './agent.js'
import {
  claudeConfigDir,
  loadAppConfig,
  prepareAppClaudeConfig,
  saveAppConfig,
} from './settings.js'
import {
  applyProxyEnv,
  buildAgentEnv,
  decryptSecret,
  deleteConnection,
  probeProvider,
  publicConfig,
  saveConnection,
  setActiveModel,
} from './provider.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(__dirname, '..')
const DIST = path.join(ROOT, 'dist')
const TAVERN = path.join(ROOT, 'tavern')
if (process.argv.includes('--test-userdata')) {
  const testData = app.isPackaged
    ? path.join(os.tmpdir(), 'holo-claude-test-userdata')
    : path.join(ROOT, '.tmp-userdata')
  fs.mkdirSync(testData, { recursive: true })
  app.setPath('userData', testData)
}

const BOOT_SHOT = process.argv.includes('--boot-shot')
const LIVE_SHOT = process.argv.includes('--live-shot')
const SHOT = process.argv.includes('--shot') || BOOT_SHOT || LIVE_SHOT
const PROD = SHOT || process.argv.includes('--prod') || app.isPackaged
const THEME_ARG = process.argv.find((arg) => arg.startsWith('--theme='))
const FORCED_THEME = THEME_ARG ? THEME_ARG.slice('--theme='.length) : ''
const EXTRA_PARAMS = process.argv
  .filter((arg) => arg.startsWith('--param='))
  .map((arg) => arg.slice('--param='.length))
const SEED_PROVIDER = (() => {
  const arg = process.argv.find((value) => value.startsWith('--seed-provider='))
  const value = arg ? arg.slice('--seed-provider='.length) : ''
  return value === 'claude' || value === 'custom' ? value : ''
})()

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
])

app.setName('Holo Claude')
app.setAppUserModelId('com.holo.claude')

let win = null
let runner = null
let tray = null
let isQuitting = false
let trayPrompt = null

function loadTrayIcon() {
  const candidates = app.isPackaged
    ? [
        path.join(process.resourcesPath, 'icon.png'),
        path.join(process.resourcesPath, 'icon.ico'),
      ]
    : [path.join(ROOT, 'build', 'icon.png')]
  for (const candidate of candidates) {
    try {
      const image = nativeImage.createFromPath(candidate)
      if (!image.isEmpty()) {
        return image.resize({ width: 16, height: 16 })
      }
    } catch {
      /* try next */
    }
  }
  return nativeImage.createEmpty()
}

function showMainWindow() {
  if (!win || win.isDestroyed()) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function ensureTray() {
  if (tray) return tray
  const icon = loadTrayIcon()
  if (icon.isEmpty()) return null
  tray = new Tray(icon)
  tray.setToolTip('Holo · Claude Code')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '显示主窗口', click: showMainWindow },
      { type: 'separator' },
      {
        label: '退出 Holo Claude',
        click: () => {
          isQuitting = true
          app.quit()
        },
      },
    ]),
  )
  tray.on('click', showMainWindow)
  tray.on('double-click', showMainWindow)
  return tray
}

async function askTrayBehavior(reason) {
  if (!win || win.isDestroyed()) return 'window'
  if (trayPrompt) return trayPrompt
  const closing = reason === 'close'
  trayPrompt = dialog
    .showMessageBox(win, {
      type: 'question',
      title: 'Holo · Claude Code',
      message: closing
        ? '关闭窗口后继续在系统托盘运行？'
        : '最小化到系统托盘？',
      detail: '托盘图标在任务栏右下角，双击可以重新打开；右键可以退出。',
      buttons: closing
        ? ['收进托盘并继续运行', '退出应用']
        : ['收进托盘', '保持任务栏'],
      defaultId: 0,
      cancelId: closing ? 1 : 1,
      checkboxLabel: '记住我的选择',
      checkboxChecked: true,
    })
    .then((result) => {
      const choice = result.response === 0 ? 'tray' : 'window'
      if (result.checkboxChecked) {
        saveAppConfig(app, { trayBehavior: choice })
      }
      return choice
    })
    .finally(() => {
      trayPrompt = null
    })
  return trayPrompt
}

async function minimizeWindow() {
  if (!win || win.isDestroyed()) return
  const behavior = loadAppConfig(app).trayBehavior || 'ask'
  let choice = behavior
  if (choice === 'ask') choice = await askTrayBehavior('minimize')
  if (choice === 'tray' && ensureTray()) {
    win.hide()
  } else {
    win.minimize()
  }
}

const UPDATE_REPO = 'Violet-Evergarden-14/holo-theme-claude-ui'

function versionParts(value) {
  return String(value || '')
    .replace(/^v/i, '')
    .split(/[.+-]/)
    .slice(0, 3)
    .map((part) => Number.parseInt(part, 10) || 0)
}

function isNewerVersion(latest, current) {
  const a = versionParts(latest)
  const b = versionParts(current)
  for (let i = 0; i < 3; i += 1) {
    if (a[i] > b[i]) return true
    if (a[i] < b[i]) return false
  }
  return false
}

async function checkLatestFromReleasePage(current) {
  // GitHub's REST API allows only 60 unauthenticated requests per hour per
  // IP. Shared proxies can exhaust that quickly; the release page redirect
  // carries the tag and is not subject to the API quota.
  try {
    const response = await net.fetch(
      `https://github.com/${UPDATE_REPO}/releases/latest`,
      {
        headers: { 'User-Agent': 'holo-claude-desktop' },
        signal: AbortSignal.timeout(12000),
      },
    )
    if (!response.ok) return null
    let finalUrl = response.url || ''
    let tagMatch = /\/releases\/tag\/([^/?#]+)/.exec(finalUrl)
    if (!tagMatch) {
      const html = await response.text()
      const htmlMatch = /\/releases\/tag\/([^"'?#]+)/.exec(html)
      if (htmlMatch) {
        finalUrl = `https://github.com/${UPDATE_REPO}/releases/tag/${htmlMatch[1]}`
        tagMatch = htmlMatch
      }
    }
    if (!tagMatch) return null
    const latest = decodeURIComponent(tagMatch[1]).replace(/^v/i, '')
    if (!latest) return null
    return {
      ok: true,
      current,
      latest,
      hasUpdate: isNewerVersion(latest, current),
      name: `v${latest}`,
      notes: '',
      url: finalUrl,
      downloadUrl: finalUrl,
      publishedAt: '',
      fallback: 'release-page',
    }
  } catch {
    return null
  }
}

async function checkForUpdates() {
  const current = app.getVersion()
  try {
    const response = await net.fetch(
      `https://api.github.com/repos/${UPDATE_REPO}/releases/latest`,
      {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'holo-claude-desktop',
        },
        signal: AbortSignal.timeout(12000),
      },
    )
    if (!response.ok) {
      if (response.status === 403 || response.status === 429) {
        const fallback = await checkLatestFromReleasePage(current)
        if (fallback) return fallback
        return {
          ok: false,
          current,
          error: 'GitHub API 限流（403），请稍后再试',
        }
      }
      return {
        ok: false,
        current,
        error:
          response.status === 404
            ? '还没有发布版本'
            : `GitHub 返回 HTTP ${response.status}`,
      }
    }
    const release = await response.json()
    const latest = String(release.tag_name || release.name || '').replace(
      /^v/i,
      '',
    )
    if (!latest) {
      return { ok: false, current, error: '发布信息缺少版本号' }
    }
    const asset = Array.isArray(release.assets)
      ? release.assets.find((item) => /\.exe$/i.test(item.name || ''))
      : null
    return {
      ok: true,
      current,
      latest,
      hasUpdate: isNewerVersion(latest, current),
      name: release.name || `v${latest}`,
      notes: String(release.body || '').slice(0, 6000),
      url: release.html_url,
      downloadUrl: asset?.browser_download_url || release.html_url,
      downloadName: asset?.name || '',
      downloadSize: Number(asset?.size) || 0,
      canDownload: Boolean(
        asset &&
          /^https:\/\/github\.com\//i.test(asset.browser_download_url || ''),
      ),
      publishedAt: release.published_at || '',
    }
  } catch (error) {
    return {
      ok: false,
      current,
      error: String((error && error.message) || error),
    }
  }
}

let activeUpdateDownload = null

function updatesDir() {
  return path.join(app.getPath('userData'), 'updates')
}

async function downloadUpdate(payload = {}) {
  if (activeUpdateDownload) {
    return { ok: false, error: '已有更新正在下载' }
  }
  let url
  try {
    url = new URL(String(payload.url || ''))
  } catch {
    return { ok: false, error: '无效的更新地址' }
  }
  if (
    url.protocol !== 'https:' ||
    url.hostname !== 'github.com' ||
    !url.pathname.startsWith(`/${UPDATE_REPO}/releases/download/`) ||
    !/\.exe$/i.test(url.pathname)
  ) {
    return { ok: false, error: '更新地址不是本项目的安装包' }
  }
  const dir = updatesDir()
  fs.mkdirSync(dir, { recursive: true })
  const urlName = decodeURIComponent(path.basename(url.pathname))
  const version = String(payload.version || '').replace(/[^0-9A-Za-z._-]/g, '')
  const filename = /^[A-Za-z0-9._-]+\.exe$/i.test(urlName)
    ? urlName
    : `Holo-Claude-${version || 'update'}-Setup.exe`
  const filePath = path.join(dir, filename)
  const partPath = `${filePath}.part`
  try {
    fs.unlinkSync(partPath)
  } catch {
    /* ignore */
  }
  const controller = new AbortController()
  const state = { controller, cancelled: false, filePath, partPath }
  activeUpdateDownload = state
  const report = (extra) => {
    send('app:update-progress', {
      stage: 'downloading',
      name: filename,
      received: 0,
      total: 0,
      percent: 0,
      ...extra,
    })
  }
  report({ received: 0, total: Number(payload.size) || 0, percent: 0 })
  let stream = null
  try {
    const response = await net.fetch(url.href, {
      headers: { 'User-Agent': 'holo-claude-desktop' },
      redirect: 'follow',
      signal: controller.signal,
    })
    if (!response.ok || !response.body) {
      throw new Error(`下载失败：HTTP ${response.status}`)
    }
    const total =
      Number(response.headers.get('content-length')) ||
      Number(payload.size) ||
      0
    stream = fs.createWriteStream(partPath)
    const reader = response.body.getReader()
    let received = 0
    let lastSent = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value || !value.length) continue
      const chunk = Buffer.from(value)
      received += chunk.length
      await new Promise((resolve, reject) => {
        stream.write(chunk, (error) => (error ? reject(error) : resolve()))
      })
      const now = Date.now()
      if (now - lastSent > 180 || (total && received >= total)) {
        lastSent = now
        report({
          received,
          total,
          percent: total ? Math.min(100, (received / total) * 100) : 0,
        })
      }
    }
    await new Promise((resolve, reject) => {
      stream.once('error', reject)
      stream.end(resolve)
    })
    stream = null
    if (state.cancelled) throw new Error('已取消下载')
    try {
      fs.unlinkSync(filePath)
    } catch {
      /* no previous copy */
    }
    fs.renameSync(partPath, filePath)
    send('app:update-progress', {
      stage: 'done',
      name: filename,
      received,
      total: total || received,
      percent: 100,
      filePath,
    })
    return { ok: true, filePath, size: received, name: filename }
  } catch (error) {
    try {
      stream?.destroy()
    } catch {
      /* ignore */
    }
    for (const target of [partPath, state.cancelled ? filePath : '']) {
      if (!target) continue
      try {
        fs.unlinkSync(target)
      } catch {
        /* ignore */
      }
    }
    if (state.cancelled) {
      send('app:update-progress', { stage: 'cancelled' })
      return { ok: false, cancelled: true, error: '已取消下载' }
    }
    const message = String((error && error.message) || error)
    send('app:update-progress', { stage: 'error', error: message })
    return { ok: false, error: message }
  } finally {
    if (activeUpdateDownload === state) activeUpdateDownload = null
  }
}

function cancelUpdateDownload() {
  if (!activeUpdateDownload) return { ok: false }
  activeUpdateDownload.cancelled = true
  try {
    activeUpdateDownload.controller.abort()
  } catch {
    /* ignore */
  }
  return { ok: true }
}

function installDownloadedUpdate(filePath) {
  const dir = path.resolve(updatesDir())
  const resolved = path.resolve(String(filePath || ''))
  if (
    !resolved.startsWith(`${dir}${path.sep}`) ||
    !/\.exe$/i.test(resolved) ||
    !fs.existsSync(resolved)
  ) {
    return { ok: false, error: '安装包不存在或路径无效' }
  }
  try {
    const child = spawn(resolved, [], {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    })
    child.unref()
    setTimeout(() => {
      isQuitting = true
      app.quit()
    }, 600)
    return { ok: true }
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) }
  }
}

const terminals = new Map()

function terminalCwd(value) {
  try {
    if (typeof value === 'string' && path.isAbsolute(value)) {
      if (fs.statSync(value).isDirectory()) return value
    }
  } catch {
    /* fall through */
  }
  return os.homedir()
}

function terminalSize(value, fallback) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.max(20, Math.min(500, Math.trunc(number)))
}

function spawnTerminal(cwd, cols = 80, rows = 24) {
  const dir = terminalCwd(cwd)
  const env = { ...process.env, TERM: 'xterm-256color' }
  applyProxyEnv(env, loadAppConfig(app).proxy)
  const size = {
    cols: terminalSize(cols, 80),
    rows: terminalSize(rows, 24),
  }
  if (process.platform === 'win32') {
    return {
      dir,
      shell: 'powershell',
      proc: pty.spawn('powershell.exe', ['-NoLogo', '-NoProfile'], {
        name: 'xterm-256color',
        cwd: dir,
        env,
        ...size,
        useConpty: true,
      }),
    }
  }
  return {
    dir,
    shell: 'bash',
    proc: pty.spawn(process.env.SHELL || 'bash', ['-l'], {
      name: 'xterm-256color',
      cwd: dir,
      env,
      ...size,
    }),
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
}

/**
 * Serve a file with byte-range support. Chromium's media stack asks for
 * ranges; without them a <video> answers MEDIA_ELEMENT_ERROR: Format error.
 */
function serveFile(request, target) {
  const stat = fs.statSync(target)
  if (!stat.isFile()) throw new Error('not a file')
  const type =
    MIME[path.extname(target).toLowerCase()] || 'application/octet-stream'
  const headers = {
    'content-type': type,
    'accept-ranges': 'bytes',
    'cache-control': 'no-cache',
  }
  // The packaged renderer never needs remote scripts or frames. Dev mode is
  // served over http by Vite and does not go through this handler.
  if (type.startsWith('text/html')) {
    const isTavern = target.split(path.sep).includes('tavern')
    headers['content-security-policy'] = [
      "default-src 'self'",
      isTavern ? "script-src 'self' 'unsafe-inline'" : "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "media-src 'self' blob:",
      "font-src 'self' data:",
      isTavern ? "connect-src 'self' blob: data:" : "connect-src 'self'",
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; ')
  }
  const range = request.headers.get('range')
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim())
    if (match) {
      let start
      let end
      if (!match[1] && match[2]) {
        // Suffix range: bytes=-N means the last N bytes.
        const suffix = Number.parseInt(match[2], 10)
        if (!Number.isFinite(suffix) || suffix <= 0) {
          return new Response('Range Not Satisfiable', {
            status: 416,
            headers: { 'content-range': `bytes */${stat.size}` },
          })
        }
        start = Math.max(0, stat.size - suffix)
        end = stat.size - 1
      } else {
        start = match[1] ? Number.parseInt(match[1], 10) : 0
        end = match[2] ? Number.parseInt(match[2], 10) : stat.size - 1
      }
      if (
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        start < 0 ||
        start > end ||
        start >= stat.size
      ) {
        return new Response('Range Not Satisfiable', {
          status: 416,
          headers: { 'content-range': `bytes */${stat.size}` },
        })
      }
      end = Math.min(end, stat.size - 1)
      const stream = fs.createReadStream(target, { start, end })
      return new Response(Readable.toWeb(stream), {
        status: 206,
        headers: {
          ...headers,
          'content-length': String(end - start + 1),
          'content-range': `bytes ${start}-${end}/${stat.size}`,
        },
      })
    }
  }
  return new Response(Readable.toWeb(fs.createReadStream(target)), {
    status: 200,
    headers: { ...headers, 'content-length': String(stat.size) },
  })
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload)
}

function artifactDir() {
  return app.isPackaged ? app.getPath('userData') : ROOT
}

function sessionsDir() {
  return path.join(app.getPath('userData'), 'sessions')
}

function ensureSessionsDir() {
  fs.mkdirSync(sessionsDir(), { recursive: true })
}

function validId(id) {
  return typeof id === 'string' && /^[a-zA-Z0-9-]{6,80}$/.test(id)
}

function readSession(id) {
  if (!validId(id)) return null
  try {
    return JSON.parse(
      fs.readFileSync(path.join(sessionsDir(), `${id}.json`), 'utf8'),
    )
  } catch {
    return null
  }
}

async function writeSession(session) {
  if (!session || !validId(session.id)) throw new Error('无效的会话 ID')
  ensureSessionsDir()
  const file = path.join(sessionsDir(), `${session.id}.json`)
  const tmp = `${file}.tmp`
  // Session snapshots can contain inline images and reach several megabytes;
  // keep the disk write off the main thread so opening/deleting a chat never
  // stalls the window.
  await fs.promises.writeFile(tmp, JSON.stringify(session), 'utf8')
  await fs.promises.rename(tmp, file)
  return { ok: true }
}

function listSessions() {
  ensureSessionsDir()
  const out = []
  for (const name of fs.readdirSync(sessionsDir())) {
    if (!name.endsWith('.json')) continue
    const id = name.slice(0, -5)
    const session = readSession(id)
    if (!session || !Array.isArray(session.messages)) continue
    out.push({
      id: session.id,
      title: session.title || '未命名会话',
      cwd: session.cwd || '',
      updatedAt: session.updatedAt || 0,
      createdAt: session.createdAt || 0,
    })
  }
  out.sort((a, b) => b.updatedAt - a.updatedAt)
  return out
}

/**
 * Drives one real turn through the UI: types a prompt, clicks "allow" on the
 * permission dialog, waits for the answer, and saves a screenshot. Only used
 * by `electron . --live-shot`.
 */
async function runLiveShot() {
  const liveCwd = app.isPackaged
    ? fs.mkdtempSync(path.join(os.tmpdir(), 'holo-live-'))
    : ROOT
  const prompt =
    '用 Bash 执行 echo holo-live > .tmp-live.txt，然后读取这个文件，只告诉我内容。'
  try {
    await win.webContents.executeJavaScript(
      `window.__holoDebug.send(${JSON.stringify(prompt)}, ${JSON.stringify(liveCwd)})`,
    )
  } catch (error) {
    console.error('live send failed:', error)
  }

  for (let i = 0; i < 150; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 400))
    let state
    try {
      state = await win.webContents.executeJavaScript(`(() => {
        const panel = document.querySelector('.permission-card');
        if (panel) {
          const button = panel.querySelector('.btn.primary');
          if (button) button.click();
          return {
            permission: true,
            running: true,
            tools: document.querySelectorAll('.tool-card').length,
          };
        }
        return {
          permission: false,
          running: Boolean(document.querySelector('.status-dot.is-running')),
          tools: document.querySelectorAll('.tool-card').length,
          text: (document.querySelector('.assistant-content')?.innerText || '').slice(-200),
        };
      })()`)
    } catch (error) {
      console.error('live poll failed:', error)
      break
    }
    console.log('LIVE', JSON.stringify(state))
    if (!state.permission && !state.running && (state.tools > 0 || i > 40)) {
      await new Promise((resolve) => setTimeout(resolve, 1500))
      try {
        const image = await win.webContents.capturePage()
        const outDir = artifactDir()
        fs.mkdirSync(outDir, { recursive: true })
        const target = path.join(outDir, 'live-shot.png')
        fs.writeFileSync(target, image.toPNG())
        console.log('live screenshot written:', target)
      } catch (error) {
        console.error('live screenshot failed:', error)
      }
      break
    }
  }
  if (app.isPackaged) {
    try {
      fs.rmSync(liveCwd, { recursive: true, force: true })
    } catch {
      /* ignore */
    }
  }
  app.quit()
}

function createWindow() {
  const iconPath = path.join(ROOT, 'build', 'icon.png')
  const startConfig = loadAppConfig(app)
  const startDark =
    startConfig.theme === 'dark' ||
    (startConfig.theme === 'system' && nativeTheme.shouldUseDarkColors)
  win = new BrowserWindow({
    width: SHOT ? 1440 : 1280,
    height: SHOT ? 900 : 840,
    minWidth: 940,
    minHeight: 620,
    useContentSize: true,
    frame: false,
    show: false,
    backgroundColor: startDark ? '#15110C' : '#FBF7EF',
    title: 'Holo · Claude Code',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webviewTag: true,
      spellcheck: false,
    },
  })

  win.setMenuBarVisibility(false)
  Menu.setApplicationMenu(null)

  const params = []
  if (SHOT && !LIVE_SHOT) params.push('shot=1')
  if (LIVE_SHOT) params.push('debug=1')
  if (BOOT_SHOT) params.push('boot=1')
  if (FORCED_THEME) params.push(`theme=${encodeURIComponent(FORCED_THEME)}`)
  for (const extra of EXTRA_PARAMS) params.push(extra)
  const query = params.length > 0 ? `?${params.join('&')}` : ''
  if (PROD) {
    win.loadURL(`app://holo/index.html${query}`)
  } else {
    win.loadURL(`http://localhost:5173${query}`)
  }

  win.once('ready-to-show', () => {
    win.show()
    if (LIVE_SHOT) {
      setTimeout(() => {
        runLiveShot()
      }, 2000)
    } else if (SHOT) {
      setTimeout(async () => {
        try {
          const diag = await win.webContents.executeJavaScript(`(() => {
            const v = document.querySelector('.horo-scene-img');
            const layer = document.querySelector('#horo-scene-layer');
            const peek = document.querySelector('#horo-peek');
            const style = layer ? getComputedStyle(layer) : null;
            return {
              video: v ? {
                src: v.currentSrc,
                readyState: v.readyState,
                networkState: v.networkState,
                error: v.error ? { code: v.error.code, message: v.error.message } : null,
                paused: v.paused,
                w: v.videoWidth,
                h: v.videoHeight,
              } : null,
              layer: layer && style ? {
                rect: layer.getBoundingClientRect().toJSON(),
                display: style.display,
                zIndex: style.zIndex,
                opacity: style.opacity,
              } : null,
              peek: peek ? peek.getBoundingClientRect().toJSON() : null,
            };
          })()`)
          console.log('DIAG', JSON.stringify(diag))
          const image = await win.webContents.capturePage()
          const name = BOOT_SHOT
            ? 'boot-shot.png'
            : FORCED_THEME === 'light'
              ? 'shot-light.png'
              : EXTRA_PARAMS.length > 0
                ? `shot-${EXTRA_PARAMS[0].replace(/[^a-z0-9]+/gi, '-')}.png`
                : 'shot.png'
          const outDir = artifactDir()
          fs.mkdirSync(outDir, { recursive: true })
          const target = path.join(outDir, name)
          fs.writeFileSync(target, image.toPNG())
          console.log('screenshot written:', target)
        } catch (error) {
          console.error('screenshot failed:', error)
        }
        app.quit()
      }, BOOT_SHOT ? 10500 : 4200)
    }
  })

  // No page reloads: the agent process lives in main and a reload would leave
  // its stream orphaned in a fresh renderer.
  win.webContents.on('before-input-event', (event, input) => {
    const key = String(input.key || '').toLowerCase()
    if (
      input.type === 'keyDown' &&
      (key === 'f5' || (input.control && key === 'r'))
    ) {
      event.preventDefault()
    }
  })

  win.on('maximize', () => send('window:maximized', true))
  win.on('unmaximize', () => send('window:maximized', false))

  win.on('close', async (event) => {
    if (isQuitting) return
    const behavior = loadAppConfig(app).trayBehavior || 'ask'
    if (behavior === 'window') return
    event.preventDefault()
    let choice = behavior
    if (choice === 'ask') choice = await askTrayBehavior('close')
    if (choice === 'tray' && ensureTray()) {
      win.hide()
      return
    }
    isQuitting = true
    app.quit()
  })

  win.on('minimize', () => {
    if (loadAppConfig(app).trayBehavior === 'tray' && ensureTray()) {
      win.hide()
    }
  })

  win.on('closed', () => {
    win = null
    if (runner) runner.interrupt()
    for (const entry of terminals.values()) {
      try {
        entry.proc.kill()
      } catch {
        /* ignore */
      }
    }
    terminals.clear()
  })

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })

  // Same-origin reloads (Vite HMR) are fine; anything else is blocked so a
  // document link can never navigate the shell away from the app.
  win.webContents.on('will-navigate', (event, url) => {
    try {
      const target = new URL(url)
      // URL.origin is "null" for custom schemes, so comparing origins would
      // allow any app://host navigation. Compare protocol/host explicitly.
      if (PROD) {
        if (target.protocol === 'app:' && target.host === 'holo') return
      } else if (
        target.protocol === 'http:' &&
        (target.hostname === 'localhost' || target.hostname === '127.0.0.1') &&
        target.port === '5173'
      ) {
        return
      }
    } catch {
      /* fall through to blocking */
    }
    event.preventDefault()
  })

  // The embedded browser is untrusted remote content. Force node off even if
  // a compromised renderer tries to attach a privileged webview.
  win.webContents.on('will-attach-webview', (_event, prefs, params) => {
    delete prefs.preload
    prefs.nodeIntegration = false
    prefs.contextIsolation = true
    prefs.sandbox = true
    if (!/^https?:/i.test(params.src || '')) params.src = 'about:blank'
  })
}

app.on('web-contents-created', (_event, contents) => {
  if (contents.getType() !== 'webview') return
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  contents.on('will-navigate', (event, url) => {
    if (!/^https?:/i.test(url)) event.preventDefault()
  })
})

const WORKSPACE_SKIP = new Set([
  'node_modules',
  '.git',
  '.hg',
  '.svn',
  '.tmp-userdata',
  '.tmp-shots',
])

let workspaceWatcher = null
let workspaceWatcherCwd = ''
let workspaceWatchTimer = 0

/** Watch the active project so external creates/deletes/renames show up in
 * the file tree without the user having to re-expand folders. */
function ensureWorkspaceWatcher(cwd) {
  let root
  try {
    root = path.resolve(cwd)
    if (!fs.statSync(root).isDirectory()) return
  } catch {
    return
  }
  if (workspaceWatcher && workspaceWatcherCwd === root) return
  try {
    workspaceWatcher?.close()
  } catch {
    /* ignore */
  }
  workspaceWatcher = null
  workspaceWatcherCwd = root
  try {
    workspaceWatcher = fs.watch(root, { recursive: true }, (eventType, name) => {
      if (!name) return
      const parts = String(name).split(/[\\/]/)
      if (parts.some((part) => WORKSPACE_SKIP.has(part))) return
      global.clearTimeout(workspaceWatchTimer)
      workspaceWatchTimer = setTimeout(() => {
        send('workspace:changed', {
          cwd: root,
          filename: String(name),
          eventType,
        })
      }, 220)
    })
    workspaceWatcher.on('error', () => {
      try {
        workspaceWatcher?.close()
      } catch {
        /* ignore */
      }
      workspaceWatcher = null
    })
  } catch {
    workspaceWatcher = null
  }
}

function workspaceTarget(payload) {
  if (typeof payload?.cwd !== 'string' || !path.isAbsolute(payload.cwd)) {
    throw new Error('无效的工作目录')
  }
  const root = path.resolve(payload.cwd)
  const rel = payload.rel == null ? '' : String(payload.rel)
  const target = path.resolve(root, rel)
  const relative = path.relative(root, target)
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error('路径不在工作区内')
  }
  return { root, target }
}

function workspaceList(payload) {
  const { root, target } = workspaceTarget(payload)
  const stat = fs.statSync(target)
  if (!stat.isDirectory()) throw new Error('不是文件夹')
  const entries = fs
    .readdirSync(target, { withFileTypes: true })
    .filter((entry) => !WORKSPACE_SKIP.has(entry.name))
    .map((entry) => {
      const full = path.join(target, entry.name)
      let size = 0
      try {
        size = fs.statSync(full).size
      } catch {
        /* ignore */
      }
      return {
        name: entry.name,
        rel: path.relative(root, full).split(path.sep).join('/'),
        dir: entry.isDirectory(),
        size,
      }
    })
    .sort((a, b) => {
      if (a.dir !== b.dir) return a.dir ? -1 : 1
      return a.name.localeCompare(b.name, 'zh-CN')
    })
  return { ok: true, entries }
}

function decodeXml(value) {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

function psQuote(value) {
  return `'${String(value).replace(/'/g, "''")}'`
}

function runPowerShell(script, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const encoded = Buffer.from(script, 'utf16le').toString('base64')
    const child = spawn(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
      { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] },
    )
    let stderr = ''
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8')
    })
    const timer = setTimeout(() => {
      try {
        child.kill()
      } catch {
        /* ignore */
      }
      reject(new Error('PowerPoint 导出超时'))
    }, timeoutMs)
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('exit', (code) => {
      clearTimeout(timer)
      if (code === 0) resolve()
      else reject(new Error(stderr || `PowerPoint 导出失败（${code}）`))
    })
  })
}

/**
 * PowerPoint is the only reliable renderer for OMML equations and complex
 * layouts. When it is installed, export a temporary PDF and let the existing
 * PDF viewer display the slides; otherwise the caller falls back to
 * pptx-preview. Never fail opening the PPTX because export is unavailable.
 */
async function exportPptxPdfNow(buffer) {
  if (process.platform !== 'win32') return null
  const stem = `holo-pptx-${randomUUID()}`
  const input = path.join(os.tmpdir(), `${stem}.pptx`)
  const output = path.join(os.tmpdir(), `${stem}.pdf`)
  try {
    fs.writeFileSync(input, buffer)
    const script = `
$ErrorActionPreference = 'Stop'
$app = New-Object -ComObject PowerPoint.Application
try {
  try { $app.AutomationSecurity = 3 } catch {}
  $pres = $app.Presentations.Open(${psQuote(input)}, -1, 0, 0)
  try { $pres.SaveAs(${psQuote(output)}, 32) } finally { $pres.Close() }
} finally {
  $app.Quit()
  [System.Runtime.InteropServices.Marshal]::ReleaseComObject($app) | Out-Null
}
`
    await runPowerShell(script, 45000)
    if (!fs.existsSync(output)) return null
    return fs.readFileSync(output)
  } catch {
    return null
  } finally {
    try {
      fs.unlinkSync(input)
    } catch {
      /* ignore */
    }
    try {
      fs.unlinkSync(output)
    } catch {
      /* ignore */
    }
  }
}

const pptxPdfCache = new Map()
const pptxPdfPending = new Map()
let pptxExportChain = Promise.resolve()

/** PowerPoint COM is a single-instance server; never run two exports at once. */
function exportPptxPdf(buffer) {
  const run = () => exportPptxPdfNow(buffer)
  const next = pptxExportChain.then(run, run)
  pptxExportChain = next.catch(() => {})
  return next
}

function cachedPptxPdf(target, buffer) {
  let key = target
  try {
    const stat = fs.statSync(target)
    key = `${target}|${stat.size}|${stat.mtimeMs}`
  } catch {
    /* fall back to the path */
  }
  if (pptxPdfCache.has(key)) return Promise.resolve(pptxPdfCache.get(key))
  if (pptxPdfPending.has(key)) return pptxPdfPending.get(key)
  const task = exportPptxPdf(buffer)
    .then((pdf) => {
      if (pdf) {
        if (pptxPdfCache.size >= 3) {
          pptxPdfCache.delete(pptxPdfCache.keys().next().value)
        }
        pptxPdfCache.set(key, pdf)
      }
      return pdf
    })
    .finally(() => pptxPdfPending.delete(key))
  pptxPdfPending.set(key, task)
  return task
}

async function readOffice(target, ext, meta) {
  const buffer = fs.readFileSync(target)
  if (ext === '.docx') {
    const result = await mammoth.convertToHtml({ buffer })
    return {
      ok: true,
      ...meta,
      binary: false,
      office: { kind: 'docx', html: result.value, editable: true },
    }
  }
  if (ext === '.xlsx' || ext === '.xls') {
    const workbook = XLSX.read(buffer, { type: 'buffer' })
    const MAX_ROWS = 300
    const MAX_COLS = 40
    const sheets = workbook.SheetNames.map((name) => {
      const sheet = workbook.Sheets[name]
      // SheetJS expands every row/column in !ref. A sheet declaring A1:XFD2000
      // would otherwise allocate millions of cells before we truncate it.
      const used = XLSX.utils.decode_range((sheet && sheet['!ref']) || 'A1')
      const totalRows = used.e.r + 1
      const totalCols = used.e.c + 1
      const endRow = Math.min(used.e.r, MAX_ROWS - 1)
      const endCol = Math.min(used.e.c, MAX_COLS - 1)
      const clipped = XLSX.utils.encode_range({
        s: { r: 0, c: 0 },
        e: { r: endRow, c: endCol },
      })
      const rawRows = XLSX.utils.sheet_to_json(sheet, {
        header: 1,
        raw: true,
        defval: '',
        blankrows: true,
        range: clipped,
      })
      const colCount = Math.min(MAX_COLS, totalCols)
      const rows = []
      const types = []
      for (let r = 0; r < rawRows.length && r < MAX_ROWS; r += 1) {
        const source = Array.isArray(rawRows[r]) ? rawRows[r] : []
        const displayRow = []
        const typeRow = []
        for (let c = 0; c < colCount; c += 1) {
          const value = source[c]
          if (value === null || value === undefined || value === '') {
            displayRow.push('')
            typeRow.push('empty')
          } else if (value instanceof Date) {
            displayRow.push(value.toISOString().slice(0, 10))
            typeRow.push('date')
          } else {
            displayRow.push(String(value))
            typeRow.push(
              typeof value === 'number'
                ? 'number'
                : typeof value === 'boolean'
                  ? 'boolean'
                  : 'string',
            )
          }
        }
        rows.push(displayRow)
        types.push(typeRow)
      }
      return {
        name,
        rows,
        types,
        rowCount: totalRows,
        colCount,
        truncated: totalRows > MAX_ROWS || totalCols > MAX_COLS,
      }
    })
    return {
      ok: true,
      ...meta,
      binary: false,
      office: { kind: 'xlsx', sheets, editable: true },
    }
  }
  if (ext === '.pptx') {
    const zip = await JSZip.loadAsync(buffer)
    const names = Object.keys(zip.files)
      .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
      .sort((a, b) => {
        const an = Number((a.match(/(\d+)\.xml$/) || [])[1] || 0)
        const bn = Number((b.match(/(\d+)\.xml$/) || [])[1] || 0)
        return an - bn
      })
    const slides = []
    let hasMath = false
    for (const name of names) {
      const xml = await zip.file(name).async('string')
      if (/<m:oMath\b|<a14:m\b/.test(xml)) hasMath = true
      const paragraphs = [...xml.matchAll(/<a:p\b[\s\S]*?<\/a:p>/g)].map(
        (paragraph) =>
          [...paragraph[0].matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)]
            .map((match) => decodeXml(match[1]))
            .join(''),
      )
      slides.push({
        name,
        paragraphs,
        title: paragraphs.find((text) => text.trim()) || '',
      })
    }
    // OMML equations are not supported by pptx-preview. If PowerPoint is
    // available, export a temporary PDF so equations and layout stay intact.
    const pdf = hasMath ? await cachedPptxPdf(target, buffer) : null
    return {
      ok: true,
      ...meta,
      binary: false,
      office: {
        kind: 'pptx',
        slides,
        editable: true,
        hasMath,
        ...(pdf
          ? { pdfBase64: pdf.toString('base64') }
          : {
              // Fallback renderer needs the original package.
              data: buffer.toString('base64'),
            }),
      },
    }
  }
  throw new Error('暂不支持这种 Office 格式')
}

function escapeXmlText(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

async function saveOffice(payload) {
  const { target } = workspaceTarget(payload)
  const stat = fs.statSync(target)
  if (!stat.isFile()) throw new Error('不是文件')
  if (stat.size > 60 * 1024 * 1024) throw new Error('Office 文件过大')
  const ext = path.extname(target).toLowerCase()

  if (payload.kind === 'docx') {
    if (ext !== '.docx') throw new Error('文件类型不匹配')
    const html = String(payload.html || '')
    if (!html.trim()) throw new Error('内容为空')
    if (html.length > 8 * 1024 * 1024) throw new Error('内容过大')
    const { default: HTMLtoDOCX } = await import('html-to-docx')
    const buffer = await HTMLtoDOCX(html, null, {
      title: path.basename(target, ext),
      creator: 'Holo Claude',
    })
    fs.writeFileSync(target, buffer)
    return { ok: true, size: buffer.length }
  }

  if (payload.kind === 'xlsx') {
    if (ext !== '.xlsx' && ext !== '.xls') throw new Error('文件类型不匹配')
    const workbook = XLSX.read(fs.readFileSync(target), {
      type: 'buffer',
      cellStyles: true,
    })
    for (const sheetEdit of Array.isArray(payload.sheets) ? payload.sheets : []) {
      const name = String(sheetEdit.name || '')
      if (!Object.prototype.hasOwnProperty.call(workbook.Sheets, name)) continue
      const sheet = workbook.Sheets[name]
      if (!sheet) continue
      for (const cell of Array.isArray(sheetEdit.cells) ? sheetEdit.cells : []) {
        const addr = String(cell.addr || '')
        if (!/^[A-Z]{1,3}[1-9]\d*$/.test(addr)) continue
        const value = cell.value
        if (value === '' || value === null || value === undefined) {
          delete sheet[addr]
        } else {
          // Keep the cell's style/number format instead of replacing the
          // whole object; remove formula/rich-text/cached display fields.
          const base = { ...(sheet[addr] || {}) }
          delete base.f
          delete base.F
          delete base.w
          delete base.h
          if (typeof value === 'number' && Number.isFinite(value)) {
            sheet[addr] = { ...base, t: 'n', v: value }
          } else if (typeof value === 'boolean') {
            sheet[addr] = { ...base, t: 'b', v: value }
          } else {
            delete base.r
            sheet[addr] = { ...base, t: 's', v: String(value) }
          }
        }
        const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1')
        const ref = XLSX.utils.decode_cell(addr)
        if (ref.r > range.e.r) range.e.r = ref.r
        if (ref.c > range.e.c) range.e.c = ref.c
        sheet['!ref'] = XLSX.utils.encode_range(range)
      }
    }
    const buffer = XLSX.write(workbook, {
      type: 'buffer',
      bookType: ext === '.xls' ? 'biff8' : 'xlsx',
      cellStyles: true,
    })
    fs.writeFileSync(target, buffer)
    return { ok: true, size: buffer.length }
  }

  if (payload.kind === 'pptx') {
    if (ext !== '.pptx') throw new Error('文件类型不匹配')
    const zip = await JSZip.loadAsync(fs.readFileSync(target))
    for (const edit of Array.isArray(payload.slides) ? payload.slides : []) {
      const name = String(edit.name || '')
      if (!/^ppt\/slides\/slide\d+\.xml$/.test(name)) continue
      const file = zip.file(name)
      if (!file) continue
      let xml = await file.async('string')
      const replacements = Array.isArray(edit.paragraphs)
        ? edit.paragraphs
        : []
      let index = 0
      xml = xml.replace(/<a:p\b[\s\S]*?<\/a:p>/g, (paragraph) => {
        const value = replacements[index]
        index += 1
        if (value === undefined) return paragraph
        const text = escapeXmlText(value)
        let first = true
        const next = paragraph.replace(
          /<a:t(\s[^>]*)?>([\s\S]*?)<\/a:t>/g,
          (_whole, attrs) => {
            if (first) {
              first = false
              return `<a:t${attrs || ''}>${text}</a:t>`
            }
            return `<a:t${attrs || ''}></a:t>`
          },
        )
        if (first) {
          return next.replace(
            /<\/a:p>$/,
            `<a:r><a:t>${text}</a:t></a:r></a:p>`,
          )
        }
        return next
      })
      zip.file(name, xml)
    }
    const buffer = await zip.generateAsync({
      type: 'nodebuffer',
      compression: 'DEFLATE',
    })
    fs.writeFileSync(target, buffer)
    return { ok: true, size: buffer.length }
  }

  throw new Error('不支持保存这种 Office 格式')
}

async function workspaceRead(payload) {
  const { root, target } = workspaceTarget(payload)
  const stat = fs.statSync(target)
  if (!stat.isFile()) throw new Error('不是文件')
  const rel = path.relative(root, target).split(path.sep).join('/')
  const ext = path.extname(target).toLowerCase()
  const meta = {
    rel,
    name: path.basename(target),
    size: stat.size,
  }
  const officeExt = ['.docx', '.xlsx', '.xls', '.pptx']
  if (officeExt.includes(ext)) {
    if (stat.size > 30 * 1024 * 1024) {
      throw new Error('Office 文件过大（超过 30 MB）')
    }
    return readOffice(target, ext, meta)
  }
  if (ext === '.pdf' && stat.size <= 40 * 1024 * 1024) {
    return {
      ok: true,
      ...meta,
      binary: true,
      pdf: true,
      pdfBase64: fs.readFileSync(target).toString('base64'),
    }
  }
  const imageExt = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg']
  if (imageExt.includes(ext) && stat.size <= 3 * 1024 * 1024) {
    const data = fs.readFileSync(target).toString('base64')
    return {
      ok: true,
      ...meta,
      binary: true,
      image: true,
      dataUrl: `data:${MIME[ext] || 'application/octet-stream'};base64,${data}`,
    }
  }
  // Read normal text files whole so they can be edited/saved. Only very
  // large files get a 200 KB read-only preview.
  const TEXT_LIMIT = 4 * 1024 * 1024
  const previewSize = Math.min(
    stat.size,
    stat.size <= TEXT_LIMIT ? stat.size : 200 * 1024,
  )
  let slice = Buffer.alloc(0)
  if (previewSize > 0) {
    const fd = fs.openSync(target, 'r')
    try {
      slice = Buffer.alloc(previewSize)
      let offset = 0
      while (offset < previewSize) {
        const read = fs.readSync(fd, slice, offset, previewSize - offset, offset)
        if (read <= 0) break
        offset += read
      }
      if (offset < previewSize) slice = slice.subarray(0, offset)
    } finally {
      fs.closeSync(fd)
    }
  }
  const binary = slice.includes(0)
  return {
    ok: true,
    ...meta,
    binary,
    content: binary ? '' : slice.toString('utf8'),
    truncated: stat.size > slice.length,
  }
}

async function workspaceOpen(payload) {
  const { target } = workspaceTarget(payload)
  const stat = fs.statSync(target)
  if (stat.isDirectory()) {
    shell.showItemInFolder(target)
    return { ok: true }
  }
  const error = await shell.openPath(target)
  return { ok: error === '', error }
}

function registerIpc() {
  ipcMain.handle('app:get-config', () => {
    let version = '0.1.0'
    try {
      version = JSON.parse(
        fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'),
      ).version
    } catch {
      /* ignore */
    }
    return {
      ...publicConfig(app),
      version,
      platform: process.platform,
    }
  })

  ipcMain.handle('app:set-config', (_event, patch) => {
    saveAppConfig(app, patch && typeof patch === 'object' ? patch : {})
    return publicConfig(app)
  })

  ipcMain.handle('connections:save', (_event, payload) =>
    saveConnection(app, payload && typeof payload === 'object' ? payload : {}),
  )
  ipcMain.handle('connections:delete', (_event, id) =>
    deleteConnection(app, typeof id === 'string' ? id : ''),
  )
  ipcMain.handle('connections:set-active', (_event, payload) =>
    setActiveModel(app, payload && typeof payload === 'object' ? payload : {}),
  )

  ipcMain.handle('provider:probe', async (_event, payload) => {
    const input = payload && typeof payload === 'object' ? payload : {}
    const config = loadAppConfig(app)
    const connection = (config.connections || []).find(
      (item) => item.id === input.connectionId,
    )
    const token =
      typeof input.token === 'string' && input.token.trim()
        ? input.token.trim()
        : decryptSecret(
            connection?.tokenEnc || config.provider?.tokenEnc || '',
          )
    try {
      return await probeProvider({
        baseUrl:
          input.baseUrl || connection?.baseUrl || config.provider?.baseUrl,
        token,
        model: input.model || config.selectedModel || config.provider?.model,
      })
    } catch (error) {
      return {
        ok: false,
        models: [],
        error: String((error && error.message) || error),
      }
    }
  })

  ipcMain.handle('app:pick-folder', async () => {
    const config = loadAppConfig(app)
    const result = await dialog.showOpenDialog(win, {
      title: '选择 Claude Code 的工作目录',
      defaultPath: config.lastCwd || os.homedir(),
      properties: ['openDirectory', 'createDirectory'],
    })
    if (result.canceled || result.filePaths.length === 0) return null
    const picked = result.filePaths[0]
    saveAppConfig(app, { lastCwd: picked })
    return picked
  })

  ipcMain.handle('app:check-updates', () => checkForUpdates())

  ipcMain.handle('app:download-update', (_event, payload) =>
    downloadUpdate(payload && typeof payload === 'object' ? payload : {}),
  )

  ipcMain.handle('app:cancel-update-download', () => cancelUpdateDownload())

  ipcMain.handle('app:install-update', (_event, payload) =>
    installDownloadedUpdate(payload && payload.filePath),
  )

  ipcMain.handle('app:open-external', async (_event, url) => {
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return false
    try {
      await shell.openExternal(url)
      return true
    } catch {
      return false
    }
  })

  ipcMain.handle('app:open-path', async (_event, target) => {
    if (typeof target !== 'string' || target.length === 0) return false
    const error = await shell.openPath(target)
    return error === ''
  })

  ipcMain.handle('app:open-claude-dir', async () => {
    const error = await shell.openPath(claudeConfigDir())
    return error === ''
  })

  ipcMain.handle('sessions:list', () => listSessions())
  ipcMain.handle('sessions:get', (_event, id) => readSession(id))
  ipcMain.handle('sessions:save', (_event, session) => writeSession(session))
  ipcMain.handle('sessions:delete', (_event, id) => {
    if (!validId(id)) return { ok: false }
    try {
      fs.unlinkSync(path.join(sessionsDir(), `${id}.json`))
      return { ok: true }
    } catch {
      return { ok: false }
    }
  })

  ipcMain.handle('workspace:list', (_event, payload) => {
    try {
      const result = workspaceList(payload)
      if (payload && typeof payload.cwd === 'string') {
        ensureWorkspaceWatcher(payload.cwd)
      }
      return result
    } catch (error) {
      return { ok: false, error: String((error && error.message) || error) }
    }
  })

  ipcMain.handle('workspace:read', async (_event, payload) => {
    try {
      return await workspaceRead(payload)
    } catch (error) {
      return { ok: false, error: String((error && error.message) || error) }
    }
  })

  ipcMain.handle('workspace:open', async (_event, payload) => {
    try {
      return await workspaceOpen(payload)
    } catch (error) {
      return { ok: false, error: String((error && error.message) || error) }
    }
  })

  ipcMain.handle('workspace:rename', async (_event, payload) => {
    try {
      const { root, target } = workspaceTarget(payload)
      if (target === root) throw new Error('不能重命名工作区根目录')
      const name = String(payload.name || '').trim()
      if (!name) throw new Error('名称不能为空')
      if (name === '.' || name === '..' || /[\\/:*?"<>|]/.test(name)) {
        throw new Error('名称包含非法字符')
      }
      const destination = path.join(path.dirname(target), name)
      const relative = path.relative(root, destination)
      if (relative.startsWith('..') || path.isAbsolute(relative)) {
        throw new Error('目标不在工作区内')
      }
      const samePath =
        destination.toLowerCase() === target.toLowerCase()
      if (!samePath && fs.existsSync(destination)) {
        throw new Error('同名文件或文件夹已存在')
      }
      fs.renameSync(target, destination)
      return {
        ok: true,
        rel: path.relative(root, destination).split(path.sep).join('/'),
      }
    } catch (error) {
      return { ok: false, error: String((error && error.message) || error) }
    }
  })

  ipcMain.handle('workspace:pick', async (_event, payload) => {
    try {
      const cwd = terminalCwd(payload && payload.cwd)
      const result = await dialog.showOpenDialog(win, {
        title: '打开项目文件',
        defaultPath: cwd,
        properties: ['openFile'],
      })
      if (result.canceled || result.filePaths.length === 0) {
        return { ok: false, canceled: true }
      }
      const relative = path.relative(path.resolve(cwd), result.filePaths[0])
      if (relative.startsWith('..') || path.isAbsolute(relative)) {
        return { ok: false, error: '文件不在当前项目内' }
      }
      return { ok: true, rel: relative.split(path.sep).join('/') }
    } catch (error) {
      return { ok: false, error: String((error && error.message) || error) }
    }
  })

  ipcMain.handle('office:save', async (_event, payload) => {
    try {
      return await saveOffice(payload)
    } catch (error) {
      return { ok: false, error: String((error && error.message) || error) }
    }
  })

  ipcMain.handle('workspace:write', (_event, payload) => {
    try {
      const { target } = workspaceTarget(payload)
      const stat = fs.statSync(target)
      if (!stat.isFile()) throw new Error('不是文件')
      if (typeof payload.content !== 'string') throw new Error('无效内容')
      if (payload.content.length > 8 * 1024 * 1024) {
        throw new Error('文件过大，暂不支持编辑（上限 8 MB）')
      }
      fs.writeFileSync(target, payload.content, 'utf8')
      return { ok: true, size: Buffer.byteLength(payload.content, 'utf8') }
    } catch (error) {
      return { ok: false, error: String((error && error.message) || error) }
    }
  })

  ipcMain.handle('clipboard:read', () => clipboard.readText())

  ipcMain.handle('clipboard:write', (_event, text) => {
    clipboard.writeText(String(text ?? ''))
    return { ok: true }
  })

  ipcMain.handle('clipboard:read-image', () => {
    try {
      const image = clipboard.readImage()
      if (!image || image.isEmpty()) return null
      const png = image.toPNG()
      // A 4K screenshot can exceed 8 MB before compression; the renderer
      // downscales it before sending, so only reject truly pathological data.
      if (!png.length || png.length > 48 * 1024 * 1024) return null
      return {
        dataUrl: `data:image/png;base64,${png.toString('base64')}`,
        mediaType: 'image/png',
        name: '粘贴的图片.png',
        size: png.length,
      }
    } catch {
      return null
    }
  })

  ipcMain.handle('terminal:start', (_event, payload) => {
    try {
      const { proc, dir, shell } = spawnTerminal(
        payload && payload.cwd,
        payload && payload.cols,
        payload && payload.rows,
      )
      const id = randomUUID()
      const entry = { proc, shell, attached: false, buffer: [] }
      terminals.set(id, entry)
      proc.onData((data) => {
        if (entry.attached) {
          send('terminal:data', { id, data })
        } else {
          entry.buffer.push(data)
          if (entry.buffer.length > 200) entry.buffer.shift()
        }
      })
      proc.onExit(({ exitCode }) => {
        terminals.delete(id)
        send('terminal:exit', { id, code: exitCode })
      })
      return { ok: true, id, cwd: dir, shell }
    } catch (error) {
      return { ok: false, error: String((error && error.message) || error) }
    }
  })

  ipcMain.handle('terminal:attach', (_event, payload) => {
    const entry = terminals.get(payload && payload.id)
    if (!entry) return { ok: false }
    entry.attached = true
    if (entry.buffer.length) {
      send('terminal:data', {
        id: payload.id,
        data: entry.buffer.join(''),
      })
      entry.buffer = []
    }
    return { ok: true, shell: entry.shell }
  })

  ipcMain.handle('terminal:write', (_event, payload) => {
    const entry = terminals.get(payload && payload.id)
    if (!entry) return { ok: false }
    entry.proc.write(String(payload.data ?? ''))
    return { ok: true }
  })

  ipcMain.handle('terminal:resize', (_event, payload) => {
    const entry = terminals.get(payload && payload.id)
    if (!entry) return { ok: false }
    try {
      entry.proc.resize(
        terminalSize(payload && payload.cols, 80),
        terminalSize(payload && payload.rows, 24),
      )
      return { ok: true }
    } catch (error) {
      return { ok: false, error: String((error && error.message) || error) }
    }
  })

  ipcMain.handle('terminal:stop', (_event, payload) => {
    const id = payload && payload.id
    const entry = terminals.get(id)
    if (!entry) return { ok: true }
    terminals.delete(id)
    try {
      entry.proc.kill()
    } catch {
      /* already gone */
    }
    return { ok: true }
  })

  ipcMain.handle('agent:send', async (_event, payload) => {
    if (!payload || typeof payload !== 'object') {
      return { ok: false, error: '无效的请求' }
    }
    const provider = buildAgentEnv(app)
    if (!provider.configured) {
      throw new Error('尚未配置模型接入，请先在设置里选择来源')
    }
    const config = loadAppConfig(app)
    if (
      provider.source === 'custom' &&
      !String(provider.env.ANTHROPIC_MODEL || '').trim()
    ) {
      throw new Error('当前模型来源还没有可用模型，请先在设置里选择模型')
    }
    applyProxyEnv(provider.env, config.proxy)
    const effort = ['low', 'medium', 'high', 'xhigh', 'max'].includes(
      config.effort,
    )
      ? config.effort
      : undefined
    const model = String(config.selectedModel || '').trim() || undefined
    const permissionMode = ['default', 'acceptEdits', 'plan', 'auto'].includes(
      config.permissionMode,
    )
      ? config.permissionMode
      : 'default'
    const imageTypes = new Set([
      'image/png',
      'image/jpeg',
      'image/webp',
      'image/gif',
    ])
    const images = Array.isArray(payload.images)
      ? payload.images
          .filter(
            (image) =>
              image &&
              imageTypes.has(image.mediaType) &&
              typeof image.data === 'string' &&
              image.data.length > 0 &&
              image.data.length <= 20 * 1024 * 1024,
          )
          .slice(0, 4)
          .map((image) => ({
            mediaType: image.mediaType,
            data: image.data,
          }))
      : []
    try {
      await runner.send({
        prompt: String(payload.prompt || ''),
        images,
        cwd: payload.cwd,
        sdkSessionId: payload.sdkSessionId || null,
        model: model || null,
        permissionMode,
        effort,
        ultracode: Boolean(config.ultracode),
        env: provider.env,
        settingSources: provider.settingSources,
        steer: Boolean(payload.steer),
      })
    } catch (error) {
      const message = String((error && error.message) || error)
      send('agent:event', { kind: 'error', message })
      send('agent:event', { kind: 'status', running: false })
      return { ok: false, error: message }
    }
    return { ok: true, runId: runner.runId }
  })

  ipcMain.handle('agent:compact', async (_event, payload) => {
    if (!runner) return { ok: false, error: '引擎还没有启动' }
    if (runner.running) {
      return { ok: false, error: '当前正在生成，请等这一轮结束后再释放上下文' }
    }
    const sdkSessionId = String((payload && payload.sdkSessionId) || '')
    if (!sdkSessionId) {
      return { ok: false, error: '当前会话还没有可压缩的上下文' }
    }
    try {
      const provider = buildAgentEnv(app)
      if (!provider.configured) {
        return { ok: false, error: '尚未配置模型接入，请先在设置里选择来源' }
      }
      const config = loadAppConfig(app)
      if (
        provider.source === 'custom' &&
        !String(provider.env.ANTHROPIC_MODEL || '').trim()
      ) {
        return {
          ok: false,
          error: '当前模型来源还没有可用模型，请先在设置里选择模型',
        }
      }
      applyProxyEnv(provider.env, config.proxy)
      const effort = ['low', 'medium', 'high', 'xhigh', 'max'].includes(
        config.effort,
      )
        ? config.effort
        : undefined
      const model = String(config.selectedModel || '').trim() || undefined
      const permissionMode = ['default', 'acceptEdits', 'plan', 'auto'].includes(
        config.permissionMode,
      )
        ? config.permissionMode
        : 'default'
      await runner.send({
        prompt: '/compact',
        cwd: (payload && payload.cwd) || config.lastCwd,
        sdkSessionId,
        model: model || null,
        permissionMode,
        effort,
        ultracode: Boolean(config.ultracode),
        env: provider.env,
        settingSources: provider.settingSources,
        command: true,
      })
      return { ok: true }
    } catch (error) {
      return { ok: false, error: String((error && error.message) || error) }
    }
  })

  ipcMain.handle('agent:interrupt', () => {
    if (runner) runner.interrupt()
    return { ok: true }
  })

  ipcMain.handle('agent:new-session', () => {
    if (runner) runner.reset()
    return { ok: true }
  })

  ipcMain.handle('agent:permission-response', (_event, payload) => {
    if (!payload || typeof payload.id !== 'string') return { ok: false }
    return runner.respondPermission(payload.id, payload.decision)
  })

  ipcMain.on('window:minimize', () => {
    minimizeWindow().catch(() => {
      if (win && !win.isDestroyed()) win.minimize()
    })
  })
  ipcMain.on('window:maximize', () => {
    if (!win) return
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
  })
  ipcMain.on('window:close', () => win && win.close())
}

app.whenReady().then(() => {
  // Registered in dev too, so the embedded tavern iframe can load the same
  // local page/assets while Vite serves the shell over http.
  protocol.handle('app', async (request) => {
    try {
      const url = new URL(request.url)
      let pathname = decodeURIComponent(url.pathname)
      if (!pathname || pathname === '/') pathname = '/index.html'
      if (pathname.startsWith('/tavern/')) {
        const target = path.normalize(
          path.join(TAVERN, pathname.slice('/tavern/'.length)),
        )
        const relative = path.relative(TAVERN, target)
        if (relative.startsWith('..') || path.isAbsolute(relative)) {
          return new Response('Forbidden', { status: 403 })
        }
        return serveFile(request, target)
      }
      const target = path.normalize(path.join(DIST, pathname))
      const relative = path.relative(DIST, target)
      if (relative.startsWith('..') || path.isAbsolute(relative)) {
        return new Response('Forbidden', { status: 403 })
      }
      return serveFile(request, target)
    } catch {
      try {
        return serveFile(request, path.join(DIST, 'index.html'))
      } catch {
        return new Response('Not found', { status: 404 })
      }
    }
  })

  try {
    prepareAppClaudeConfig(app)
  } catch (error) {
    console.error('prepare config failed:', error)
  }
  runner = new AgentRunner((event) => send('agent:event', event))
  registerIpc()
  if (process.argv.includes('--test-userdata')) {
    // Isolated profiles used by the screenshot / live tests can opt into a
    // provider; the live test defaults to the local Claude Code config.
    const seed = LIVE_SHOT ? 'claude' : SEED_PROVIDER
    if (seed === 'claude') {
      try {
        setActiveModel(app, { connectionId: 'claude', model: '' })
      } catch {
        /* ignore */
      }
    } else if (seed === 'custom') {
      try {
        const cfg = loadAppConfig(app)
        const connection = (cfg.connections || [])[0]
        if (connection) {
          setActiveModel(app, {
            connectionId: connection.id,
            model: connection.models?.[0] || '',
          })
        }
      } catch {
        /* ignore */
      }
    }
  }
  createWindow()

  app.on('activate', () => {
    if (!win) createWindow()
    else showMainWindow()
  })
})

app.on('before-quit', () => {
  isQuitting = true
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

process.on('uncaughtException', (error) => {
  console.error('uncaught:', error)
})

// Keep `net` referenced so Electron's tree-shaking keeps the module loaded.
void net
