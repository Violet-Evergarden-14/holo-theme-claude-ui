import { randomUUID } from 'node:crypto'
import { safeStorage } from 'electron'
import {
  appClaudeConfigDir,
  loadAppConfig,
  readClaudeEnv,
  readClaudeSummary,
  saveAppConfig,
} from './settings.js'

const ANTHROPIC_KEYS = [
  'ANTHROPIC_BASE_URL',
  'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_MODEL',
  'ANTHROPIC_DEFAULT_OPUS_MODEL',
  'ANTHROPIC_DEFAULT_SONNET_MODEL',
  'ANTHROPIC_DEFAULT_HAIKU_MODEL',
]

/**
 * When the app is launched from another Claude Code surface (VS Code
 * extension, terminal CLI, an agent harness), the child process inherits
 * session/IDE plumbing that would attach it to that outer surface. Delete
 * those markers so the app's engine only ever uses its own CLAUDE_CONFIG_DIR.
 */
const HARNESS_KEYS = [
  'CLAUDECODE',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_CODE_SSE_PORT',
  'CLAUDE_CODE_PROJECT_DIR_NAME',
  'CLAUDE_CODE_SESSION_ACCESS_TOKEN',
  'CLAUDE_CODE_HOST_SESSION_ID',
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_CODE_MESSAGING_SOCKET',
  'CLAUDE_CODE_MESSAGING_TOKEN',
  'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_SECURESTORAGE_CONFIG_DIR',
  'AI_AGENT',
  'CLAUDE_AGENT_SDK_VERSION',
]

function isolatedEnv(base, isolatedConfig, keepAnthropic = false) {
  const env = { ...base }
  for (const key of HARNESS_KEYS) delete env[key]
  if (!keepAnthropic) {
    for (const key of ANTHROPIC_KEYS) delete env[key]
  }
  env.CLAUDE_CONFIG_DIR = isolatedConfig
  return env
}

function hostOf(value) {
  if (!value) return ''
  try {
    return new URL(value).host
  } catch {
    return value
  }
}

function claudeConnection() {
  const claude = readClaudeSummary()
  const env = readClaudeEnv()
  const models = [
    ...new Set(
      [
        env.ANTHROPIC_MODEL,
        claude.model,
        env.ANTHROPIC_DEFAULT_OPUS_MODEL,
        env.ANTHROPIC_DEFAULT_SONNET_MODEL,
        env.ANTHROPIC_DEFAULT_HAIKU_MODEL,
      ].filter((value) => typeof value === 'string' && value.trim()),
    ),
  ]
  return {
    id: 'claude',
    kind: 'claude',
    name: 'Claude Code 配置',
    host: claude.host,
    baseUrl: '',
    models,
    hasToken: claude.hasAuth,
  }
}

/** All selectable model sources: the built-in Claude Code config plus saved
 * custom connections. Tokens never leave the main process. */
export function connectionSummaries(config) {
  const custom = (config?.connections || []).map((connection) => ({
    id: connection.id,
    kind: 'custom',
    name:
      connection.name ||
      hostOf(connection.baseUrl) ||
      '自定义 API',
    host: hostOf(connection.baseUrl),
    baseUrl: connection.baseUrl || '',
    models: Array.isArray(connection.models) ? connection.models.slice(0, 500) : [],
    hasToken: Boolean(connection.tokenEnc),
  }))
  return [claudeConnection(), ...custom]
}

function activeConnection(config) {
  if (!config) return null
  if (config.activeConnectionId === 'claude') return claudeConnection()
  if (config.activeConnectionId === 'none') return null
  const found = (config.connections || []).find(
    (connection) => connection.id === config.activeConnectionId,
  )
  if (!found) return null
  return {
    id: found.id,
    kind: 'custom',
    name: found.name || hostOf(found.baseUrl) || '自定义 API',
    host: hostOf(found.baseUrl),
    baseUrl: found.baseUrl || '',
    models: Array.isArray(found.models) ? found.models : [],
    hasToken: Boolean(found.tokenEnc),
  }
}

export function encryptSecret(text) {
  if (!text) return ''
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('当前系统不支持安全存储，Token 无法加密保存')
  }
  return `enc:${safeStorage.encryptString(text).toString('base64')}`
}

export function decryptSecret(value) {
  if (!value || !value.startsWith('enc:')) return ''
  try {
    return safeStorage.decryptString(Buffer.from(value.slice(4), 'base64'))
  } catch {
    return ''
  }
}

/**
 * Token-free description of the selected provider. Custom tokens are only
 * reported as a boolean; the ciphertext never leaves the main process.
 */
export function providerSummary(config) {
  const cfg = config || {}
  const claude = readClaudeSummary()
  const connections = connectionSummaries(cfg)
  const activeId =
    cfg.activeConnectionId === 'claude' ||
    cfg.activeConnectionId === 'none' ||
    connections.some((item) => item.id === cfg.activeConnectionId)
      ? cfg.activeConnectionId
      : connections[0]?.id || 'none'
  const active = connections.find((item) => item.id === activeId) || null
  const selectedModel = String(cfg.selectedModel || '').trim()
  const chosen = selectedModel || active?.models?.[0] || ''
  const claudeConnectionInfo = connections.find((item) => item.id === 'claude')

  if (activeId === 'none') {
    return {
      source: 'none',
      model: '未配置模型',
      host: '',
      baseUrl: '',
      hasAuth: false,
      hasToken: false,
      configured: false,
      claude,
      connections,
      activeConnectionId: 'none',
      selectedModel: '',
      activeName: '',
      models: [],
    }
  }

  if (!active || active.kind === 'claude') {
    const claudeModels = claudeConnectionInfo?.models || []
    return {
      source: 'claude',
      model: chosen || claude.model || '未配置模型',
      host: claude.host,
      baseUrl: '',
      hasAuth: claude.hasAuth,
      hasToken: false,
      configured: claude.hasAuth,
      claude,
      connections,
      activeConnectionId: active?.id || 'claude',
      selectedModel: chosen,
      activeName: claudeConnectionInfo?.name || 'Claude Code 配置',
      models: claudeModels,
    }
  }

  return {
    source: 'custom',
    model: chosen || active.models[0] || '未指定模型',
    host: active.host,
    baseUrl: active.baseUrl,
    hasAuth: active.hasToken,
    hasToken: active.hasToken,
    configured: Boolean(active.baseUrl && active.hasToken),
    claude,
    connections,
    activeConnectionId: active.id,
    selectedModel: chosen,
    activeName: active.name,
    models: active.models,
  }
}

/** Config safe to send to the renderer: no ciphertext, no plaintext token. */
export function publicConfig(app) {
  const config = loadAppConfig(app)
  // `connections` in the on-disk config contains tokenEnc; only the
  // token-free summary under `provider.connections` may reach the renderer.
  const { provider, connections, ...rest } = config
  return {
    ...rest,
    provider: providerSummary(config),
    claude: readClaudeSummary(),
  }
}

/**
 * Claude Code's WebFetch performs a local domain-safety check before it
 * fetches anything. That request comes from the child process, so it only
 * uses HTTP(S)_PROXY from the environment — Windows' system proxy setting is
 * invisible to it. Apply the user's explicit proxy here.
 */
export function applyProxyEnv(env, proxy) {
  if (!env || !proxy || !proxy.enabled) return env
  const url = String(proxy.url || '').trim()
  if (!/^https?:\/\//i.test(url)) return env
  for (const key of [
    'HTTP_PROXY',
    'HTTPS_PROXY',
    'ALL_PROXY',
    'http_proxy',
    'https_proxy',
    'all_proxy',
  ]) {
    env[key] = url
  }
  const noProxy = [env.NO_PROXY || env.no_proxy, 'localhost', '127.0.0.1', '::1']
    .filter(Boolean)
    .join(',')
  env.NO_PROXY = noProxy
  env.no_proxy = noProxy
  return env
}

/**
 * Build the child-process environment for the agent.
 *
 * - none:   strip every Anthropic variable and disable the user settings source.
 * - claude: use ~/.claude/settings.json exactly as the Claude Code CLI would.
 * - custom: strip ambient Anthropic variables, then apply the saved provider.
 *           The 'user' settings source is intentionally not loaded, otherwise
 *           its `env` block would override the custom endpoint.
 */
export function buildAgentEnv(app) {
  const config = loadAppConfig(app)
  const active = activeConnection(config)
  const isolatedConfig = appClaudeConfigDir(app)
  const stripped = isolatedEnv(process.env, isolatedConfig)

  if (!active) {
    return {
      env: stripped,
      settingSources: ['project', 'local'],
      configured: false,
      source: 'none',
      connectionId: 'none',
    }
  }

  if (active.kind === 'claude') {
    const env = isolatedEnv(
      { ...process.env, ...readClaudeEnv() },
      isolatedConfig,
      true,
    )
    const selected = String(config.selectedModel || '').trim()
    if (selected) env.ANTHROPIC_MODEL = selected
    return {
      env,
      settingSources: ['user', 'project', 'local'],
      configured: Boolean(readClaudeSummary().hasAuth),
      source: 'claude',
      connectionId: 'claude',
    }
  }

  const settingsEnv = readClaudeEnv()
  for (const key of ANTHROPIC_KEYS) delete settingsEnv[key]
  const env = isolatedEnv({ ...process.env, ...settingsEnv }, isolatedConfig)
  env.ANTHROPIC_BASE_URL = active.baseUrl
  const token = decryptSecret(
    (config.connections || []).find((item) => item.id === active.id)?.tokenEnc,
  )
  if (token) env.ANTHROPIC_AUTH_TOKEN = token
  const selected = String(config.selectedModel || '').trim()
  const model = selected || active.models[0] || ''
  if (model) {
    env.ANTHROPIC_MODEL = model
    env.ANTHROPIC_DEFAULT_OPUS_MODEL = model
    env.ANTHROPIC_DEFAULT_SONNET_MODEL = model
    env.ANTHROPIC_DEFAULT_HAIKU_MODEL = model
  }
  return {
    env,
    settingSources: ['project', 'local'],
    configured: Boolean(active.baseUrl && token),
    source: 'custom',
    connectionId: active.id,
  }
}

function normalizeBaseUrl(raw) {
  const value = String(raw || '').trim().replace(/\/+$/, '')
  let url
  try {
    url = new URL(value)
  } catch {
    throw new Error('Base URL 格式不正确')
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('Base URL 只支持 http/https')
  }
  return value
}

function extractModelIds(payload) {
  const list = Array.isArray(payload)
    ? payload
    : payload?.data || payload?.models || payload?.result || []
  const ids = []
  for (const item of Array.isArray(list) ? list : []) {
    if (typeof item === 'string') ids.push(item)
    else if (item && typeof item === 'object') {
      ids.push(item.id || item.name || item.model || item.slug)
    }
  }
  const unique = [...new Set(ids.filter(Boolean).map(String))]
  // Gateways often expose image-generation and embedding endpoints next to
  // chat models. Keep the picker focused; fall back to the raw list only if
  // the filter would remove everything.
  const nonChat =
    /(embedding|embed-|rerank|whisper|tts|speech|moderation|seedream|dall-e|stable-diffusion|sdxl|flux)/i
  const chat = unique.filter((id) => !nonChat.test(id))
  return (chat.length ? chat : unique).slice(0, 500)
}

/**
 * Validate a custom endpoint and discover its model list. Runs in the main
 * process so the token never reaches page JavaScript and CORS is irrelevant.
 * The test is deliberately small: models endpoint + one-token message.
 */
export async function probeProvider({ baseUrl, token, model }) {
  const base = normalizeBaseUrl(baseUrl)
  if (!token) throw new Error('请填写 API Key')
  const headers = {
    'content-type': 'application/json',
    authorization: `Bearer ${token}`,
    'x-api-key': token,
    'api-key': token,
    'anthropic-version': '2023-06-01',
  }
  const modelsUrls = /\/v1$/i.test(base)
    ? [`${base}/models`]
    : [`${base}/v1/models`, `${base}/models`]

  let models = []
  let modelsError = ''
  for (const url of modelsUrls) {
    try {
      const response = await fetch(url, {
        headers,
        signal: AbortSignal.timeout(15000),
      })
      if (!response.ok) {
        modelsError = `HTTP ${response.status}`
        continue
      }
      models = extractModelIds(await response.json())
      if (models.length) break
    } catch (error) {
      modelsError = String((error && error.message) || error)
    }
  }

  // Only spend a message when the caller already named a model. If we only
  // have the model list, the models endpoint itself has already validated
  // the URL/key; picking an arbitrary model could fail on quota or access
  // rules and look like a broken connection.
  const testedModel = String(model || '').trim()
  let inference = null
  if (testedModel) {
    const messagesUrl = /\/v1$/i.test(base)
      ? `${base}/messages`
      : `${base}/v1/messages`
    try {
      const response = await fetch(messagesUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: testedModel,
          max_tokens: 4,
          messages: [{ role: 'user', content: 'ping' }],
        }),
        signal: AbortSignal.timeout(20000),
      })
      const text = await response.text()
      inference = {
        ok: response.ok,
        status: response.status,
        error: response.ok ? '' : text.slice(0, 300),
      }
    } catch (error) {
      inference = {
        ok: false,
        status: 0,
        error: String((error && error.message) || error),
      }
    }
  }

  const ok = models.length > 0 || Boolean(inference && inference.ok)
  return {
    ok,
    baseUrl: base,
    models,
    testedModel,
    inference,
    error: ok
      ? ''
      : inference && inference.error
        ? `模型检测失败：${inference.error}`
        : modelsError
          ? `模型列表不可用：${modelsError}`
          : '没有发现可用模型，请确认 Base URL 和 Key',
  }
}

function cleanModels(models) {
  if (!Array.isArray(models)) return []
  return [
    ...new Set(
      models
        .filter((item) => typeof item === 'string' && item.trim())
        .map((item) => item.trim()),
    ),
  ].slice(0, 500)
}

/** Create or update a named custom connection. The token is encrypted here;
 * the renderer only ever receives `hasToken`. */
export function saveConnection(app, payload = {}) {
  const config = loadAppConfig(app)
  let baseUrl
  try {
    baseUrl = normalizeBaseUrl(payload.baseUrl)
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) }
  }
  const id =
    typeof payload.id === 'string' && /^[a-zA-Z0-9-]{6,80}$/.test(payload.id)
      ? payload.id
      : `conn-${randomUUID()}`
  const existing = (config.connections || []).find((item) => item.id === id)
  let tokenEnc = existing?.tokenEnc || ''
  if (payload.clearToken) tokenEnc = ''
  if (typeof payload.token === 'string' && payload.token.trim()) {
    try {
      tokenEnc = encryptSecret(payload.token.trim())
    } catch (error) {
      return { ok: false, error: String((error && error.message) || error) }
    }
  }
  const models = cleanModels(payload.models)
  const connection = {
    id,
    name:
      String(payload.name || '').trim() ||
      hostOf(baseUrl) ||
      '自定义 API',
    baseUrl,
    tokenEnc,
    models,
    createdAt: existing?.createdAt || Date.now(),
    updatedAt: Date.now(),
  }
  const connections = [
    ...(config.connections || []).filter((item) => item.id !== id),
    connection,
  ]
  const selectedModel =
    (typeof payload.model === 'string' && payload.model.trim()) ||
    (models.includes(config.selectedModel) ? config.selectedModel : '') ||
    models[0] ||
    ''
  saveAppConfig(app, {
    connections,
    activeConnectionId: id,
    selectedModel,
  })
  return { ok: true, config: publicConfig(app) }
}

export function deleteConnection(app, id) {
  const config = loadAppConfig(app)
  const connections = (config.connections || []).filter(
    (item) => item.id !== id,
  )
  if (connections.length === (config.connections || []).length) {
    return { ok: false, error: '连接不存在' }
  }
  const active = config.activeConnectionId === id
  saveAppConfig(app, {
    connections,
    activeConnectionId: active ? 'claude' : config.activeConnectionId,
    selectedModel: active ? '' : config.selectedModel,
  })
  return { ok: true, config: publicConfig(app) }
}

export function setActiveModel(app, payload = {}) {
  const config = loadAppConfig(app)
  const connectionId = payload.connectionId
  if (
    connectionId !== 'claude' &&
    connectionId !== 'none' &&
    !(config.connections || []).some((item) => item.id === connectionId)
  ) {
    return { ok: false, error: '模型来源不存在' }
  }
  const model =
    typeof payload.model === 'string' ? payload.model.trim() : ''
  if (!model && connectionId !== 'none' && connectionId !== 'claude') {
    return { ok: false, error: '请选择模型' }
  }
  saveAppConfig(app, {
    activeConnectionId: connectionId,
    selectedModel: connectionId === 'none' ? '' : model,
  })
  return { ok: true, config: publicConfig(app) }
}
