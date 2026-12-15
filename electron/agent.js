import { query } from '@anthropic-ai/claude-agent-sdk'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { readClaudeEnv } from './settings.js'

const require = createRequire(import.meta.url)

/**
 * The SDK ships the Claude Code engine as a native executable in a
 * platform-specific package. Resolve it ourselves so a packaged build can
 * point at the unpacked copy (app.asar.unpacked) instead of a path inside
 * the asar, which the OS cannot execute.
 */
function resolveClaudeBinary() {
  const binary = process.platform === 'win32' ? 'claude.exe' : 'claude'
  const id = `@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/${binary}`
  try {
    let resolved = require.resolve(id)
    if (resolved.includes(`app.asar${path.sep}`)) {
      resolved = resolved.replace(
        `app.asar${path.sep}`,
        `app.asar.unpacked${path.sep}`,
      )
    }
    return fs.existsSync(resolved) ? resolved : null
  } catch {
    return null
  }
}

const CLAUDE_BINARY = resolveClaudeBinary()

/** How long to wait for the model itself before reporting a stalled turn.
 * Tool execution is excluded: the timer is only armed while waiting for a
 * model response, not while a shell command or editor is running.
 * WebSearch/WebFetch results can be very large, so the wait after a tool
 * result is longer than the initial request. */
const MODEL_TIMEOUT_MS = 180_000
const MODEL_TOOL_TIMEOUT_MS = 300_000

/** Compact the engine conversation well before the model's 1M hard limit. */
const AUTO_COMPACT_WINDOW = 900_000

const HOST_NOTE =
  'Host note: this desktop client runs on Windows, where Claude Code names its ' +
  'command tool PowerShell. Treat PowerShell as the Bash equivalent. Do not ' +
  'tell the user that Bash is unavailable; run the equivalent PowerShell ' +
  'command, and mention a syntax difference only when it materially matters.'

/**
 * One Claude Code conversation, driven through the official Agent SDK.
 *
 * The SDK spawns the same engine the CLI uses, so the system prompt, tools,
 * skills, hooks, agents and DeepSeek endpoint all stay exactly as configured
 * in ~/.claude. This class only normalises its message stream for the UI.
 */
export class AgentRunner {
  constructor(emit) {
    this.emitRaw = emit
    this.runId = 0
    // Every event carries the run it belongs to, so a renderer that has
    // switched conversations can ignore late events from an interrupted run.
    this.emit = (event) => this.emitRaw({ ...event, runId: this.runId })
    this.current = null
    this.input = null
    this.running = false
    this.pendingTurns = 0
    this.sessionId = null
    this.pending = new Map()
    this.sessionAllowed = new Set()
    this.watchdog = null
    this.watchdogSeq = 0
    this.timedOut = false
    this.sawContent = false
    this.pendingTools = new Set()
    this.settling = null
    this.resolveSettle = null
    this.settleTimer = null
  }

  reset() {
    this.interrupt()
    this.sessionId = null
    this.sessionAllowed.clear()
  }

  clearWatchdog() {
    if (this.watchdog) {
      clearTimeout(this.watchdog)
      this.watchdog = null
    }
  }

  clearSettleTimer() {
    if (this.settleTimer) {
      clearTimeout(this.settleTimer)
      this.settleTimer = null
    }
  }

  /**
   * Keep the old query in a "settling" state after a timeout/stop so the next
   * user message waits for the engine to actually finish instead of racing it.
   */
  beginSettle(q) {
    if (this.settling) return
    this.settling = new Promise((resolve) => {
      this.resolveSettle = resolve
    })
    this.clearSettleTimer()
    this.settleTimer = setTimeout(() => {
      if (this.current !== q) return
      this.current = null
      this.input = null
      this.running = false
      this.pendingTurns = 0
      this.pendingTools.clear()
      if (this.timedOut) {
        this.emit({
          kind: 'notice',
          text: '上一轮超时已中断，引擎已完成收尾，可以继续发送。',
        })
      }
      this.emit({ kind: 'status', running: false })
      this.denyPending('本轮已结束')
      this.finishSettle()
    }, 5000)
  }

  finishSettle() {
    this.clearSettleTimer()
    const resolve = this.resolveSettle
    this.resolveSettle = null
    this.settling = null
    if (resolve) resolve()
  }

  /**
   * Arm a model-response timeout. It is cleared as soon as the model starts
   * producing a block, and re-armed after a tool result, when the engine is
   * waiting on the model again. A silent invalid model or unreachable
   * endpoint would otherwise leave the renderer spinning forever.
   */
  armWatchdog(q, timeoutMs = MODEL_TIMEOUT_MS) {
    this.clearWatchdog()
    const seq = ++this.watchdogSeq
    const input = this.input
    const seconds = Math.round(timeoutMs / 1000)
    this.watchdog = setTimeout(() => {
      if (this.current !== q || this.watchdogSeq !== seq) return
      this.watchdog = null
      this.timedOut = true
      this.emit({
        kind: 'error',
        message:
          `模型超过 ${seconds} 秒没有返回内容。请检查模型名称、API 地址、Key 和网络，` +
          '然后在设置里重新选择模型。',
      })
      try {
        if (q && typeof q.interrupt === 'function') q.interrupt()
      } catch {
        /* ignore */
      }
      try {
        input?.close()
      } catch {
        /* ignore */
      }
      this.pendingTurns = 0
      this.pendingTools.clear()
      this.denyPending('模型没有响应，本轮已结束')
      this.beginSettle(q)
    }, timeoutMs)
  }

  async send({
    prompt,
    cwd,
    sdkSessionId,
    model,
    permissionMode,
    effort,
    ultracode,
    env: providedEnv,
    settingSources,
    steer = false,
    command = false,
    images = [],
  }) {
    const hasImages = Array.isArray(images) && images.length > 0
    // An image on its own is a complete turn. Silently returning here would
    // leave the renderer's optimistic "running" state spinning forever, so a
    // genuinely empty message is reported as an error instead.
    if ((!prompt || !prompt.trim()) && !hasImages) {
      throw new Error('消息为空：请输入文字或添加图片')
    }
    // Let a timed-out/stopped query finish exiting before starting the next
    // one; starting immediately made the engine busy and caused "继续" to
    // stall on the same session.
    if (this.settling) await this.settling
    if (this.running) {
      if (steer) {
        this.steer(prompt, images)
        return
      }
      throw new Error('上一条消息还在生成中')
    }

    this.running = true
    this.interrupted = false
    this.timedOut = false
    this.sawContent = false
    this.compactCommand = Boolean(command)
    this.sawCompactBoundary = false
    this.pendingTools.clear()
    this.clearWatchdog()
    this.pendingTurns = 1
    this.runId += 1
    this.emit({ kind: 'status', running: true })

    const env = providedEnv || { ...process.env, ...readClaudeEnv() }
    const sources = Array.isArray(settingSources)
      ? settingSources
      : ['user', 'project', 'local']
    const options = {
      cwd,
      env,
      includePartialMessages: true,
      systemPrompt:
        process.platform === 'win32'
          ? {
              type: 'preset',
              preset: 'claude_code',
              append: HOST_NOTE,
            }
          : { type: 'preset', preset: 'claude_code' },
      settingSources: sources,
      canUseTool: (toolName, input, ctx) => this.askPermission(toolName, input, ctx),
    }
    // Only resume an explicitly stored conversation. Falling back to
    // this.sessionId would silently resume the previous conversation when
    // the user starts a new one.
    if (sdkSessionId) options.resume = sdkSessionId
    if (model) options.model = model
    if (permissionMode) options.permissionMode = permissionMode
    if (effort) options.effort = effort
    options.settings = {
      // The engine does not know every third-party model's context window.
      // Keep compaction inside the 1M window used by this app.
      autoCompactEnabled: true,
      autoCompactWindow: AUTO_COMPACT_WINDOW,
      ...(ultracode ? { ultracode: true } : {}),
    }
    if (CLAUDE_BINARY) options.pathToClaudeCodeExecutable = CLAUDE_BINARY

    // Streaming input keeps the query open across several user messages, so a
    // message typed while the model is working can be handed to it after the
    // current step instead of interrupting the whole turn.
    const input = createInputStream()
    this.input = input
    input.push(makeUserMessage(prompt, 'now', images))

    let q
    try {
      q = query({ prompt: input.stream, options })
    } catch (error) {
      input.close()
      this.input = null
      this.pendingTurns = 0
      this.running = false
      this.emit({ kind: 'status', running: false })
      throw error
    }
    this.current = q
    this.consume(q)
    this.armWatchdog(q)
  }

  /** Queue a user message for the running query at the next step. */
  steer(prompt, images = []) {
    if (!this.running || !this.input) {
      throw new Error('当前没有正在生成的会话')
    }
    this.input.push(makeUserMessage(prompt, 'next', images))
    this.emit({ kind: 'status', running: true })
  }

  async consume(q) {
    try {
      for await (const message of q) {
        if (this.current !== q) break
        this.handle(message)
      }
    } catch (error) {
      if (this.current !== q) return
      // The watchdog already reported a clearer error for this case.
      if (this.timedOut) return
      if (this.interrupted) {
        this.emit({ kind: 'notice', text: '已停止生成。' })
      } else {
        this.emit({
          kind: 'error',
          message: String((error && error.message) || error),
        })
      }
    } finally {
      if (this.current !== q) return
      this.clearWatchdog()
      this.clearSettleTimer()
      this.current = null
      this.input = null
      this.running = false
      this.pendingTurns = 0
      this.pendingTools.clear()
      if (this.timedOut) {
        this.emit({
          kind: 'notice',
          text: '上一轮超时已中断，引擎已完成收尾，可以继续发送。',
        })
      }
      this.emit({ kind: 'status', running: false })
      this.denyPending('本轮已结束')
      this.finishSettle()
    }
  }

  handle(message) {
    if (!message || typeof message !== 'object') return
    if (this.timedOut) return
    if (
      message.type === 'system' &&
      (message.subtype === 'task_started' ||
        message.subtype === 'task_progress' ||
        message.subtype === 'task_updated' ||
        message.subtype === 'task_notification')
    ) {
      this.handleTask(message)
      return
    }
    // Internals of a Task/Agent/Workflow sub-run do not go into the main
    // transcript, but the workflow panel needs to see them.
    if (message.parent_tool_use_id) {
      this.handleSubagent(message, message.parent_tool_use_id)
      return
    }

    switch (message.type) {
      case 'system':
        if (message.subtype === 'init') {
          this.sessionId = message.session_id
          this.emit({
            kind: 'init',
            sessionId: message.session_id,
            model: message.model,
          })
        } else if (message.subtype === 'status') {
          if (message.status === 'compacting') {
            // Compaction is a model call too; a 60s no-output watchdog would
            // abort a legitimate 1M-token summary.
            this.clearWatchdog()
            this.emit({ kind: 'compacting', active: true })
          } else if (message.compact_result) {
            this.emit({
              kind: 'compacting',
              active: false,
              result: message.compact_result,
              error: message.compact_error || '',
            })
          }
        } else if (message.subtype === 'compact_boundary') {
          this.sawCompactBoundary = true
          this.clearWatchdog()
          this.emit({ kind: 'compact' })
          this.emit({ kind: 'compacting', active: false, result: 'success' })
        } else if (
          message.subtype === 'task_started' ||
          message.subtype === 'task_progress' ||
          message.subtype === 'task_updated' ||
          message.subtype === 'task_notification'
        ) {
          // Workflow phases, subagents, background shells and monitors all
          // report through task_* system messages. Forward enough detail for
          // the workflow panel to explain what the AI is doing.
          this.emit({
            kind: 'workflow_task',
            subtype: message.subtype,
            taskId: message.task_id || null,
            taskRunId: message.run_id || null,
            toolUseId: message.tool_use_id || null,
            description: message.description || null,
            subagentType: message.subagent_type || null,
            taskType: message.task_type || null,
            workflowName: message.workflow_name || null,
            parentTaskId: message.parent_task_id || null,
            prompt: message.prompt || null,
            isBackgrounded: Boolean(message.is_backgrounded),
            skipTranscript: Boolean(message.skip_transcript),
            ambient: Boolean(message.ambient),
            usage: message.usage || null,
            lastToolName: message.last_tool_name || null,
            summary: message.summary || null,
            patch: message.patch || null,
            status: message.status || null,
            reason: message.reason || null,
            durationMs: message.duration_ms || null,
            outputFile: message.output_file || null,
          })
        }
        return

      case 'stream_event':
        if (message.event?.type === 'message_start') {
          this.sawContent = false
          this.clearWatchdog()
        } else if (message.event?.type === 'content_block_start') {
          this.sawContent = true
          this.clearWatchdog()
          const block = message.event.content_block || {}
          if (block.type === 'tool_use' && block.id) {
            this.pendingTools.add(block.id)
          }
        }
        this.handleStream(message.event)
        return

      case 'assistant': {
        const content = message.message && message.message.content
        if (Array.isArray(content) && content.length > 0) {
          this.sawContent = true
          for (const block of content) {
            if (block && block.type === 'tool_use' && block.id) {
              this.pendingTools.add(block.id)
            }
          }
        }
        this.clearWatchdog()
        this.handleAssistant(message)
        return
      }

      case 'user': {
        const content = message.message && message.message.content
        const toolResults = Array.isArray(content)
          ? content.filter((block) => block.type === 'tool_result')
          : []
        for (const block of toolResults) {
          if (block.tool_use_id) this.pendingTools.delete(block.tool_use_id)
        }
        this.handleUser(message)
        // Wait for every parallel tool call to return before arming the
        // model-response watchdog; a partial result used to start the timer
        // while other tools were still running.
        if (toolResults.length) {
          if (this.pendingTools.size === 0) {
            this.armWatchdog(this.current, MODEL_TOOL_TIMEOUT_MS)
          } else {
            this.clearWatchdog()
          }
        }
        return
      }

      case 'result': {
        this.clearWatchdog()
        this.pendingTools.clear()
        if (message.session_id) this.sessionId = message.session_id
        this.pendingTurns = Math.max(0, this.pendingTurns - 1)
        const stillRunning = this.pendingTurns > 0 && !this.interrupted
        const emptyResponse =
          !stillRunning &&
          !this.interrupted &&
          !message.is_error &&
          !this.sawContent &&
          !this.compactCommand
        this.running = stillRunning
        this.emit({
          kind: 'result',
          sessionId: message.session_id,
          subtype: message.subtype,
          result: message.result,
          costUsd: message.total_cost_usd,
          durationMs: message.duration_ms,
          // `usage` is per-turn and main-agent-only. `modelUsage` is the
          // running total for the whole query (subagents and compaction
          // included), which is what the status bar should show.
          usage: usageFromModelUsage(message.modelUsage) || message.usage,
          // An interrupted turn reports as an error result from the engine;
          // don't turn that into a red card in the transcript.
          isError: Boolean(message.is_error) && !this.interrupted,
        })
        if (emptyResponse) {
          this.emit({
            kind: 'error',
            message:
              '模型没有返回任何内容。请检查当前模型是否可用，或在设置里换一个模型重试。',
          })
        }
        if (
          this.compactCommand &&
          !this.sawCompactBoundary &&
          !message.is_error &&
          !this.interrupted
        ) {
          this.emit({
            kind: 'error',
            message:
              '当前引擎没有执行上下文压缩。请稍后重试，或检查模型是否支持总结调用。',
          })
        }
        this.emit({ kind: 'compacting', active: false })
        // A queued steering message means another turn is coming; keep the
        // composer in "running" mode across the intermediate result.
        if (stillRunning) {
          this.emit({ kind: 'status', running: true })
          this.armWatchdog(this.current)
        } else {
          this.emit({ kind: 'status', running: false })
          if (this.input) this.input.close()
        }
        return
      }

      default:
        return
    }
  }

  handleStream(event) {
    if (!event) return
    switch (event.type) {
      case 'message_start':
        this.emit({ kind: 'message_start' })
        return

      case 'content_block_start': {
        const block = event.content_block || {}
        this.emit({
          kind: 'block_start',
          index: event.index,
          blockType: block.type,
          toolId: block.id,
          toolName: block.name,
        })
        return
      }

      case 'content_block_delta': {
        const delta = event.delta || {}
        if (delta.type === 'text_delta') {
          this.emit({ kind: 'block_delta', index: event.index, text: delta.text })
        } else if (delta.type === 'thinking_delta') {
          this.emit({
            kind: 'block_delta',
            index: event.index,
            text: delta.thinking,
            thinking: true,
          })
        } else if (delta.type === 'input_json_delta') {
          this.emit({
            kind: 'block_input',
            index: event.index,
            json: delta.partial_json,
          })
        }
        return
      }

      case 'content_block_stop':
        this.emit({ kind: 'block_stop', index: event.index })
        return

      default:
        return
    }
  }

  handleAssistant(message) {
    const content = message.message && message.message.content
    if (!Array.isArray(content)) return
    // Snapshot fallback: if this endpoint ever stops emitting partial events,
    // the renderer fills an empty turn from this. With partials it is ignored.
    this.emit({
      kind: 'assistant_snapshot',
      content: normalizeContent(content),
    })
  }

  /**
   * Keep child-run activity out of the transcript but make it available to
   * the workflow panel. Each event carries its parent tool id and, when the
   * engine provides one, the child session id.
   */
  handleTask(message) {
    this.emit({
      kind: 'workflow_task',
      subtype: message.subtype,
      taskId: message.task_id || null,
      taskRunId: message.run_id || null,
      toolUseId: message.tool_use_id || null,
      description: message.description || null,
      subagentType: message.subagent_type || null,
      taskType: message.task_type || null,
      workflowName: message.workflow_name || null,
      parentTaskId: message.parent_task_id || null,
      prompt: message.prompt || null,
      isBackgrounded: Boolean(message.is_backgrounded),
      skipTranscript: Boolean(message.skip_transcript),
      ambient: Boolean(message.ambient),
      usage: message.usage || null,
      lastToolName: message.last_tool_name || null,
      summary: message.summary || null,
      patch: message.patch || null,
      status: message.status || null,
      reason: message.reason || null,
      durationMs: message.duration_ms || null,
      outputFile: message.output_file || null,
    })
  }

  handleSubagent(message, parentId) {
    const subagentId =
      message.session_id && message.session_id !== this.sessionId
        ? message.session_id
        : parentId
    const base = {
      kind: 'subagent',
      parentId,
      subagentId,
      uuid: message.uuid || null,
    }
    if (message.type === 'system' && message.subtype === 'init') {
      this.emit({ ...base, type: 'init' })
      return
    }
    if (message.type === 'assistant') {
      const content = message.message && message.message.content
      if (!Array.isArray(content)) return
      this.emit({ ...base, type: 'assistant', content: normalizeContent(content) })
      return
    }
    if (message.type === 'user') {
      const content = message.message && message.message.content
      if (!Array.isArray(content)) return
      const toolResults = content
        .filter((block) => block.type === 'tool_result')
        .map((block) => ({
          toolUseId: block.tool_use_id,
          content: toolResultText(block.content),
          isError: Boolean(block.is_error),
        }))
      if (toolResults.length) {
        this.emit({ ...base, type: 'tool_result', toolResults })
      }
      return
    }
    if (message.type === 'result') {
      this.emit({
        ...base,
        type: 'done',
        isError: Boolean(message.is_error),
      })
    }
  }

  handleUser(message) {
    const content = message.message && message.message.content
    if (!Array.isArray(content)) return
    for (const block of content) {
      if (block.type !== 'tool_result') continue
      const images = Array.isArray(block.content)
        ? block.content.filter((item) => item && item.type === 'image')
        : []
      const missingImage = images.some(
        (item) => !item.source || !item.source.data,
      )
      this.emit({
        kind: 'tool_result',
        toolUseId: block.tool_use_id,
        content: toolResultText(block.content),
        images: images.length,
        isError: Boolean(block.is_error) || missingImage,
      })
    }
  }

  askPermission(toolName, input, ctx) {
    if (this.sessionAllowed.has(toolName)) {
      return Promise.resolve({ behavior: 'allow', updatedInput: input })
    }
    const id = randomUUID()
    return new Promise((resolve) => {
      const entry = {
        id,
        toolName,
        input,
        resolve,
        signal: ctx && ctx.signal,
        onAbort: null,
      }
      if (entry.signal) {
        entry.onAbort = () => {
          if (this.pending.delete(id)) {
            resolve({ behavior: 'deny', message: '调用已取消' })
          }
        }
        entry.signal.addEventListener('abort', entry.onAbort, { once: true })
      }
      this.pending.set(id, entry)
      this.emit({ kind: 'permission', id, toolName, input })
    })
  }

  respondPermission(id, decision) {
    const entry = this.pending.get(id)
    if (!entry) return { ok: false }
    this.pending.delete(id)
    if (entry.signal && entry.onAbort) {
      entry.signal.removeEventListener('abort', entry.onAbort)
    }
    if (decision === 'allow-session') {
      this.sessionAllowed.add(entry.toolName)
    }
    if (decision === 'deny') {
      entry.resolve({ behavior: 'deny', message: '用户拒绝了这次工具调用' })
    } else {
      entry.resolve({ behavior: 'allow', updatedInput: entry.input })
    }
    return { ok: true }
  }

  denyPending(reason) {
    for (const [id, entry] of this.pending) {
      this.pending.delete(id)
      entry.resolve({ behavior: 'deny', message: reason })
    }
  }

  interrupt() {
    const q = this.current
    this.interrupted = true
    this.pendingTurns = 0
    this.running = false
    this.pendingTools.clear()
    this.clearWatchdog()
    try {
      if (q && typeof q.interrupt === 'function') {
        q.interrupt()
      }
    } catch {
      /* the loop's finally block does the bookkeeping */
    }
    try {
      this.input?.close()
    } catch {
      /* ignore */
    }
    this.denyPending('用户中断了本轮')
    if (q) this.beginSettle(q)
    this.emit({ kind: 'status', running: false })
  }

}

function usageFromModelUsage(modelUsage) {
  if (!modelUsage || typeof modelUsage !== 'object') return null
  const entries = Object.values(modelUsage)
  if (!entries.length) return null
  const total = {
    input_tokens: 0,
    output_tokens: 0,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0,
    output_tokens_details: { thinking_tokens: 0 },
  }
  for (const item of entries) {
    if (!item || typeof item !== 'object') continue
    total.input_tokens += Number(item.inputTokens) || 0
    total.output_tokens += Number(item.outputTokens) || 0
    total.cache_creation_input_tokens +=
      Number(item.cacheCreationInputTokens) || 0
    total.cache_read_input_tokens += Number(item.cacheReadInputTokens) || 0
    total.output_tokens_details.thinking_tokens +=
      Number(item.thinkingTokens) || 0
  }
  return total
}

function normalizeContent(content) {
  return content.map((block) => {
    if (block.type === 'text') return { type: 'text', text: block.text }
    if (block.type === 'thinking') return { type: 'thinking', text: block.thinking }
    if (block.type === 'tool_use') {
      return {
        type: 'tool',
        toolId: block.id,
        toolName: block.name,
        input: block.input,
      }
    }
    return { type: block.type }
  })
}

function makeUserMessage(text, priority, images = []) {
  const pictures = Array.isArray(images) ? images.filter(Boolean) : []
  const content = []
  if (text) content.push({ type: 'text', text })
  for (const image of pictures) {
    if (!image || !image.mediaType || !image.data) continue
    content.push({
      type: 'image',
      source: {
        type: 'base64',
        media_type: image.mediaType,
        data: image.data,
      },
    })
  }
  return {
    type: 'user',
    message: {
      role: 'user',
      content: pictures.length ? content : text,
    },
    parent_tool_use_id: null,
    priority,
  }
}

function createInputStream() {
  const queue = []
  let closed = false
  let wake = null
  const stream = (async function* () {
    while (true) {
      if (queue.length) {
        yield queue.shift()
        continue
      }
      if (closed) return
      await new Promise((resolve) => {
        wake = resolve
      })
    }
  })()
  return {
    stream,
    push(message) {
      if (closed) return
      queue.push(message)
      if (wake) {
        const resume = wake
        wake = null
        resume()
      }
    },
    close() {
      closed = true
      if (wake) {
        const resume = wake
        wake = null
        resume()
      }
    },
  }
}

function formatImageBytes(value) {
  const bytes = Number(value) || 0
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function toolResultText(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  if (!content.length) return '[空结果]'
  return content
    .map((block) => {
      if (!block || typeof block !== 'object') return ''
      if (block.type === 'text') return block.text || ''
      if (block.type === 'image') {
        const data = block.source?.data
        if (typeof data !== 'string' || !data.length) {
          return '[图片输出失败：没有图片数据]'
        }
        const bytes = Math.floor((data.length * 3) / 4)
        const kind = block.source?.media_type || 'image'
        return `[图片已读取 · ${kind} · ${formatImageBytes(bytes)}]`
      }
      return `[${block.type || '内容'}]`
    })
    .filter(Boolean)
    .join('\n')
}
