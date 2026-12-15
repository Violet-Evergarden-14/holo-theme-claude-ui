import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

/** Where Claude Code keeps its user configuration. */
export function claudeConfigDir() {
  return process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')
}

/** A private Claude config for this app, so its sessions never mix with the CLI/plugin. */
export function appClaudeConfigDir(app) {
  return path.join(app.getPath('userData'), 'claude-config')
}

/**
 * Copy a settings file without the Anthropic credentials in its env block.
 * Auth is passed to the child process explicitly, so the app's private config
 * never needs a second plaintext copy of the user's token.
 */
function copySettingsWithoutCredentials(source, target) {
  try {
    const raw = JSON.parse(fs.readFileSync(source, 'utf8'))
    if (raw && raw.env && typeof raw.env === 'object') {
      for (const key of Object.keys(raw.env)) {
        if (key.startsWith('ANTHROPIC_')) delete raw.env[key]
      }
      if (Object.keys(raw.env).length === 0) delete raw.env
    }
    fs.writeFileSync(target, JSON.stringify(raw, null, 2))
  } catch {
    /* the file may not exist or be malformed; leave it out */
  }
}

/**
 * Keep the app's global Claude config minimal: MCP servers, plugins and
 * marketplace registrations are useful, while the user's projects, history
 * and account metadata stay out of the app's private config dir.
 */
function syncMinimalGlobalConfig(real, target) {
  try {
    // ~/.claude.json is the CLI's global config; real is ~/.claude.
    const source = JSON.parse(
      fs.readFileSync(path.join(os.homedir(), '.claude.json'), 'utf8'),
    )
    let appGlobal = {}
    try {
      appGlobal = JSON.parse(fs.readFileSync(target, 'utf8'))
    } catch {
      /* first launch */
    }
    const merged = { ...appGlobal, hasCompletedOnboarding: true }
    for (const key of [
      'mcpServers',
      'enabledPlugins',
      'extraKnownMarketplaces',
      'additionalMarketplaces',
    ]) {
      if (source[key] !== undefined) merged[key] = source[key]
    }
    fs.writeFileSync(target, JSON.stringify(merged, null, 2))
  } catch {
    /* no global config to mirror */
  }
}

export function prepareAppClaudeConfig(app) {
  const dir = appClaudeConfigDir(app)
  fs.mkdirSync(dir, { recursive: true })
  const real = claudeConfigDir()

  for (const name of ['settings.json', 'settings.local.json']) {
    copySettingsWithoutCredentials(path.join(real, name), path.join(dir, name))
  }
  try {
    fs.copyFileSync(path.join(real, 'CLAUDE.md'), path.join(dir, 'CLAUDE.md'))
  } catch {
    /* the file may not exist */
  }
  syncMinimalGlobalConfig(real, path.join(dir, '.claude.json'))

  for (const name of [
    'skills',
    'agents',
    'hooks',
    'plugins',
    'commands',
    'output-styles',
    'rules',
    'themes',
    'workflows',
    'routines',
  ]) {
    const source = path.join(real, name)
    const target = path.join(dir, name)
    if (!fs.existsSync(source) || fs.existsSync(target)) continue
    try {
      fs.symlinkSync(source, target, 'junction')
    } catch {
      /* some dirs may not be linkable; ignore */
    }
  }
  return dir
}

/** Environment overrides Claude Code itself would read from settings.json. */
export function readClaudeEnv() {
  const file = path.join(claudeConfigDir(), 'settings.json')
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
    const env = {}
    for (const [key, value] of Object.entries(raw.env ?? {})) {
      if (typeof value === 'string') env[key] = value
    }
    return env
  } catch {
    return {}
  }
}

/** A token-free summary the renderer is allowed to see. */
export function readClaudeSummary() {
  const env = readClaudeEnv()
  const baseUrl = env.ANTHROPIC_BASE_URL || process.env.ANTHROPIC_BASE_URL || ''
  let host = ''
  try {
    host = new URL(baseUrl).host
  } catch {
    host = baseUrl
  }
  return {
    model:
      env.ANTHROPIC_MODEL ||
      process.env.ANTHROPIC_MODEL ||
      'Claude Code 默认模型',
    host,
    hasAuth: Boolean(
      env.ANTHROPIC_AUTH_TOKEN ||
        env.ANTHROPIC_API_KEY ||
        process.env.ANTHROPIC_AUTH_TOKEN ||
        process.env.ANTHROPIC_API_KEY,
    ),
  }
}

export function configFile(app) {
  return path.join(app.getPath('userData'), 'config.json')
}

export function loadAppConfig(app) {
  const defaults = {
    theme: 'light',
    boot: true,
    bootSound: false,
    // A GUI app has no terminal cwd. Home is writable and far safer than the
    // System32 directory a Start-menu shortcut usually gets.
    lastCwd: os.homedir(),
    sidebarWidth: 268,
    // Named custom API connections. Claude Code config itself is the virtual
    // connection id "claude"; "none" means no model source.
    connections: [],
    activeConnectionId: 'none',
    selectedModel: '',
    permissionMode: 'default', // default | acceptEdits | plan | auto
    effort: 'max', // default | low | medium | high | xhigh | max
    ultracode: false,
    // Chat and workspace are separate panes.
    workspaceOpen: false,
    workspaceWidth: 420,
    // Claude Code's own HTTP requests (WebFetch's domain check in particular)
    // do not use the Windows system proxy; this env is applied to its child.
    proxy: {
      enabled: false,
      url: '',
    },
    // 'ask' | 'tray' | 'window'
    trayBehavior: 'ask',
    autoCheckUpdates: true,
  }
  try {
    const raw = JSON.parse(fs.readFileSync(configFile(app), 'utf8'))
    const lastCwd =
      typeof raw.lastCwd === 'string' && raw.lastCwd.trim()
        ? raw.lastCwd
        : defaults.lastCwd

    // Migrate the pre-connection config: the old single custom provider
    // becomes a named connection so its URL/key/models are not lost.
    let connections = Array.isArray(raw.connections)
      ? raw.connections.filter(
          (item) =>
            item &&
            typeof item.id === 'string' &&
            typeof item.baseUrl === 'string' &&
            item.baseUrl.trim(),
        )
      : []
    const legacyProvider = raw.provider || {}
    if (!connections.length && legacyProvider.baseUrl) {
      connections = [
        {
          id: 'legacy-connection',
          name: '已保存的自定义 API',
          baseUrl: legacyProvider.baseUrl,
          tokenEnc: legacyProvider.tokenEnc || '',
          models: Array.isArray(legacyProvider.models)
            ? legacyProvider.models
            : legacyProvider.model
              ? [legacyProvider.model]
              : [],
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      ]
    }
    let activeConnectionId =
      typeof raw.activeConnectionId === 'string' ? raw.activeConnectionId : ''
    if (!activeConnectionId) {
      if (raw.apiSource === 'custom' && connections.length) {
        activeConnectionId = connections[0].id
      } else if (raw.apiSource === 'none') {
        activeConnectionId = 'none'
      } else {
        activeConnectionId = 'claude'
      }
    }
    if (
      activeConnectionId !== 'claude' &&
      activeConnectionId !== 'none' &&
      !connections.some((item) => item.id === activeConnectionId)
    ) {
      activeConnectionId =
        connections[0]?.id || (raw.apiSource === 'none' ? 'none' : 'claude')
    }
    const selectedModel =
      typeof raw.selectedModel === 'string'
        ? raw.selectedModel
        : raw.apiSource === 'custom'
          ? legacyProvider.model || ''
          : ''

    const {
      provider: _legacyProvider,
      apiSource: _legacySource,
      modelChoice: _legacyChoice,
      customModel: _legacyCustomModel,
      ...rest
    } = raw
    return {
      ...defaults,
      ...rest,
      lastCwd,
      connections,
      activeConnectionId,
      selectedModel,
    }
  } catch {
    return defaults
  }
}

export function saveAppConfig(app, patch) {
  const next = { ...loadAppConfig(app), ...patch }
  fs.mkdirSync(app.getPath('userData'), { recursive: true })
  fs.writeFileSync(configFile(app), JSON.stringify(next, null, 2), 'utf8')
  return next
}
