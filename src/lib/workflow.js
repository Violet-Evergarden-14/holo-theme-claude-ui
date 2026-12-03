/** Turn the current conversation run into a small workflow model for the
 * right-hand "工作流" panel. No extra agent data is needed for the main steps;
 * child-agent events are supplied separately by the renderer. */

const PLAN_TOOLS = /^(TodoWrite|TodoRead)$/i

export function toolSummary(input) {
  if (!input) return ''
  if (typeof input === 'string') return input
  const value =
    input.command ||
    input.file_path ||
    input.path ||
    input.description ||
    input.prompt ||
    input.script ||
    input.query ||
    input.url ||
    input.pattern ||
    input.notebook_path ||
    input.content ||
    ''
  const text = String(value).replace(/\s+/g, ' ').trim()
  return text.length > 96 ? `${text.slice(0, 96)}…` : text
}

export function toolInputText(input) {
  if (input === null || input === undefined) return ''
  if (typeof input === 'string') return input
  try {
    return JSON.stringify(input, null, 2)
  } catch {
    return String(input)
  }
}

function isPlanTool(name) {
  return PLAN_TOOLS.test(name || '')
}

function enrichAgent(agent, index, steps) {
  const entries = agent.entries || []
  let text = ''
  let done = false
  let isError = false
  const tools = []
  for (const entry of entries) {
    if (entry.type === 'assistant') {
      for (const block of entry.blocks || []) {
        if (
          (block.type === 'text' || block.type === 'thinking') &&
          block.text
        ) {
          text = block.text
        }
        if (block.type === 'tool') {
          tools.push({
            name: block.toolName || 'Tool',
            input: block.input,
            toolId: block.toolId,
          })
        }
      }
    }
    if (entry.type === 'tool_result') {
      // Child tool status is displayed by the tool cards in the transcript;
      // the workflow panel keeps the child's own summary. Mark no error here.
    }
    if (entry.type === 'done') {
      done = true
      isError = Boolean(entry.isError)
    }
  }
  const parentStep = steps.find((step) => step.toolId === agent.parentId)
  if (parentStep && parentStep.status !== 'running') {
    done = true
  }
  return {
    ...agent,
    index,
    text: text.trim(),
    done,
    isError,
    tools,
    parentStep,
  }
}

function stepGroupKey(step) {
  const target = step.input?.file_path || step.input?.notebook_path
  if (target) return `${step.name || 'Tool'}:${target}`
  if (/^(PowerShell|Bash)$/i.test(step.name || '')) return 'command'
  return step.name || 'tool'
}

function stepGroupLabel(key, steps) {
  const first = steps[0] || {}
  const target = first.input?.file_path || first.input?.notebook_path
  if (target) {
    const name = String(target).split(/[\\/]/).pop()
    if (/^(Read)$/i.test(first.name || '')) return `读取 ${name}`
    if (/^(Edit|MultiEdit|Write|NotebookEdit)$/i.test(first.name || '')) {
      return `修改 ${name}`
    }
    return `${first.name || '工具'} ${name}`
  }
  if (key === 'command') return '运行命令'
  return first.name || '工具'
}

function groupConsecutiveSteps(steps) {
  const groups = []
  let currentKey = null
  for (const step of steps) {
    const key = stepGroupKey(step)
    if (!groups.length || key !== currentKey) {
      const stepsInGroup = [step]
      groups.push({
        key,
        content: stepGroupLabel(key, stepsInGroup),
        steps: stepsInGroup,
      })
      currentKey = key
    } else {
      groups[groups.length - 1].steps.push(step)
    }
  }
  return groups.map((group, index) => {
    const running = group.steps.some((step) => step.status === 'running')
    return {
      id: `step-group:${index}`,
      content: group.content,
      activeForm: group.content,
      status: running ? 'in_progress' : 'completed',
      steps: group.steps,
    }
  })
}

export function buildWorkflow(session, agents, tasks) {
  const messages = (session && session.messages) || []
  let start = 0
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].role === 'user') {
      start = i
      break
    }
  }
  const run = messages.slice(start)
  const steps = []
  let plan = []
  // Which TodoWrite item was in progress when each tool ran. The SDK does not
  // label tool calls with plan ids, so we reconstruct the grouping from the
  // TodoWrite snapshots and the order of the steps.
  let activePlanItem = ''
  for (const message of run) {
    if (message.role !== 'assistant') continue
    for (const block of message.blocks || []) {
      if (block.type !== 'tool') continue
      if (isPlanTool(block.name)) {
        const todos =
          block.input && Array.isArray(block.input.todos)
            ? block.input.todos
            : null
        if (todos) {
          plan = todos
          const active = todos.find((item) => item.status === 'in_progress')
          if (active) {
            activePlanItem = active.content || active.activeForm || ''
          } else if (!activePlanItem) {
            const pending = todos.find((item) => item.status === 'pending')
            activePlanItem = pending?.content || pending?.activeForm || ''
          }
        }
        continue
      }
      steps.push({
        id: block.toolId || block.key,
        key: block.key,
        toolId: block.toolId,
        name: block.name || '工具',
        summary: toolSummary(block.input),
        input: block.input,
        result: block.result,
        status: block.status || (block.done ? 'ok' : 'running'),
        isError: Boolean(block.isError),
        ts: message.ts,
        planItem: activePlanItem,
        tasks: [],
      })
    }
  }

  const taskList = Object.values(tasks || {}).filter(
    (task) => task && !task.ambient,
  )
  const byId = new Map(taskList.map((task) => [task.id, task]))
  const childrenMap = new Map()
  for (const task of taskList) {
    if (task.parentTaskId && byId.has(task.parentTaskId)) {
      if (!childrenMap.has(task.parentTaskId)) {
        childrenMap.set(task.parentTaskId, [])
      }
      childrenMap.get(task.parentTaskId).push(task)
    }
  }
  const buildTask = (task) => ({
    ...task,
    label: taskLabel(task),
    kind: taskKind(task),
    children: (childrenMap.get(task.id) || []).map(buildTask),
  })
  const taskRoots = taskList
    .filter((task) => !task.parentTaskId || !byId.has(task.parentTaskId))
    .map(buildTask)

  for (const step of steps) {
    step.tasks = taskRoots.filter((task) => task.toolUseId === step.toolId)
    if (!step.tasks.length && step.name === 'Workflow') {
      step.tasks = taskRoots.filter((task) => taskKind(task) === 'workflow')
    }
  }
  const assigned = new Set()
  const markAssigned = (task) => {
    assigned.add(task.id)
    for (const child of task.children || []) markAssigned(child)
  }
  for (const step of steps) for (const task of step.tasks) markAssigned(task)
  const orphanTasks = taskRoots.filter((task) => !assigned.has(task.id))

  const stepTotal = steps.length
  const stepDone = steps.filter((step) => step.status !== 'running').length
  const taskTotal = taskList.length
  const taskDone = taskList.filter(
    (task) => task.status === 'ok' || task.status === 'error' || task.status === 'stopped',
  ).length
  const total = taskTotal > 0 ? taskTotal : stepTotal
  const done = taskTotal > 0 ? taskDone : stepDone

  const runningStep = [...steps]
    .reverse()
    .find((step) => step.status === 'running')
  const running = Boolean(session && session.running)
  const childAgents = (agents || []).map((agent, index) =>
    enrichAgent(agent, index, steps),
  )
  const runningAgent = childAgents.find((agent) => !agent.done)
  const runningTask = taskList
    .filter((task) => task.status === 'running')
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0]
  const current = runningTask
    ? runningTask.summary ||
      runningTask.description ||
      taskLabel(runningTask)
    : runningStep
      ? runningStep.summary || runningStep.name
      : runningAgent
        ? '子 agent 执行中'
        : running
          ? '思考中'
          : ''
  const taskRunning = taskList.some((task) => task.status === 'running')
  const stepRunning = steps.some((step) => step.status === 'running')
  const active = running || taskRunning || Boolean(stepRunning)
  const planDone = plan.filter((item) => item.status === 'completed').length
  const planGroups =
    plan.length > 0
      ? plan.map((item, index) => {
          const content =
            item.content || item.activeForm || `步骤 ${index + 1}`
          return {
            id: `plan:${index}`,
            content,
            activeForm: item.activeForm || '',
            status: item.status || 'pending',
            steps: steps.filter((step) => step.planItem === content),
          }
        })
      : []
  const unassignedSteps =
    planGroups.length > 0
      ? steps.filter(
          (step) =>
            !planGroups.some((group) => group.content === step.planItem),
        )
      : []
  const stepGroups =
    planGroups.length === 0 ? groupConsecutiveSteps(steps) : []
  return {
    steps,
    plan,
    planGroups,
    stepGroups,
    fallbackGrouping: planGroups.length === 0 && stepGroups.length > 0,
    unassignedSteps,
    agents: childAgents,
    tasks: taskRoots,
    orphanTasks,
    total,
    done,
    stepTotal,
    stepDone,
    taskTotal,
    taskDone,
    planDone,
    planTotal: plan.length,
    running,
    active,
    current,
    hasWorkflow:
      total > 0 ||
      childAgents.length > 0 ||
      plan.length > 0 ||
      running,
  }
}

/** Merge one child-run event into the workflow's agent list. */
export function mergeSubagent(agents, event) {
  if (!event) return agents
  const key = event.subagentId || event.parentId || event.uuid || 'subagent'
  const index = agents.findIndex((agent) => agent.key === key)
  const base =
    index >= 0
      ? agents[index]
      : {
          key,
          parentId: event.parentId || null,
          startedAt: Date.now(),
          entries: [],
        }
  const entries = [...(base.entries || [])]
  if (event.type === 'init') {
    entries.push({ type: 'init', ts: Date.now() })
  } else if (event.type === 'assistant') {
    entries.push({
      type: 'assistant',
      blocks: event.content || [],
      ts: Date.now(),
      uuid: event.uuid || null,
    })
  } else if (event.type === 'tool_result') {
    entries.push({
      type: 'tool_result',
      results: event.toolResults || [],
      ts: Date.now(),
    })
  } else if (event.type === 'done') {
    entries.push({
      type: 'done',
      isError: Boolean(event.isError),
      ts: Date.now(),
    })
  }
  const nextEntry = {
    ...base,
    parentId: event.parentId || base.parentId,
    entries: entries.slice(-80),
    updatedAt: Date.now(),
  }
  if (index >= 0) {
    const next = [...agents]
    next[index] = nextEntry
    return next
  }
  return [...agents, nextEntry]
}

function normalizeTaskStatus(status) {
  if (status === 'completed') return 'ok'
  if (status === 'failed') return 'error'
  if (status === 'stopped' || status === 'killed') return 'stopped'
  if (status === 'paused') return 'paused'
  return 'running'
}

/** Merge task_started / task_progress / task_updated / task_notification. */
export function mergeTask(tasks, event) {
  if (!event || !event.taskId) return tasks
  const id = event.taskId
  const base = tasks[id] || {
    id,
    taskId: id,
    runId: event.taskRunId || null,
    parentTaskId: event.parentTaskId || null,
    toolUseId: event.toolUseId || null,
    taskType: event.taskType || null,
    workflowName: event.workflowName || null,
    description: event.description || null,
    subagentType: event.subagentType || null,
    status: 'running',
    summary: '',
    lastToolName: '',
    usage: null,
    startedAt: Date.now(),
  }
  const next = { ...base }
  if (event.taskRunId) next.runId = event.taskRunId
  if (event.toolUseId) next.toolUseId = event.toolUseId
  if (event.parentTaskId) next.parentTaskId = event.parentTaskId
  if (event.taskType) next.taskType = event.taskType
  if (event.workflowName) next.workflowName = event.workflowName
  if (event.description) next.description = event.description
  if (event.subagentType) next.subagentType = event.subagentType
  if (event.prompt) next.prompt = event.prompt
  if (event.isBackgrounded) next.isBackgrounded = true
  if (event.skipTranscript) next.skipTranscript = true
  if (event.ambient) next.ambient = true
  if (event.usage) next.usage = event.usage
  if (event.lastToolName) next.lastToolName = event.lastToolName
  if (event.summary) next.summary = event.summary

  if (event.subtype === 'task_started') {
    next.status = 'running'
  } else if (event.subtype === 'task_progress') {
    if (next.status !== 'ok' && next.status !== 'error' && next.status !== 'stopped') {
      next.status = 'running'
    }
  } else if (event.subtype === 'task_updated') {
    const patch = event.patch || {}
    if (patch.status) next.status = normalizeTaskStatus(patch.status)
    if (patch.error) next.error = patch.error
    if (patch.description) next.description = patch.description
    if (patch.is_backgrounded !== undefined) {
      next.isBackgrounded = Boolean(patch.is_backgrounded)
    }
  } else if (event.subtype === 'task_notification') {
    next.status = normalizeTaskStatus(event.status)
    if (event.summary) next.summary = event.summary
    if (event.durationMs != null) next.durationMs = event.durationMs
    if (event.outputFile) next.outputFile = event.outputFile
    if (event.reason) next.reason = event.reason
  }
  next.updatedAt = Date.now()
  return { ...tasks, [id]: next }
}

export function taskLabel(task) {
  if (task.workflowName) return task.workflowName
  if (task.description) return task.description
  if (task.subagentType) return task.subagentType
  if (task.taskType) return task.taskType.replace(/^local_/, '')
  return '任务'
}

export function taskKind(task) {
  const type = String(task.taskType || '').replace(/^local_/, '')
  if (type === 'agent') return 'agent'
  if (type === 'workflow') return 'workflow'
  if (type === 'bash') return 'shell'
  return type || 'task'
}
