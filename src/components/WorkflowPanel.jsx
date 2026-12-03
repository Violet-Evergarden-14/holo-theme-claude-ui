import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Bot,
  CheckCircle2,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Circle,
  CircleDashed,
  LoaderCircle,
  Workflow as WorkflowIcon,
  Wrench,
  XCircle,
} from 'lucide-react'
import { toolInputText, toolSummary } from '../lib/workflow.js'

const KIND_LABEL = {
  agent: 'AGENT',
  workflow: 'WORKFLOW',
  shell: 'SHELL',
  task: 'TASK',
  tool: 'TOOL',
}

function statusOf(value) {
  if (value === 'ok' || value === 'error' || value === 'stopped' || value === 'paused') {
    return value
  }
  return 'running'
}

function stateLabel(status) {
  if (status === 'ok') return '已完成'
  if (status === 'error') return '失败'
  if (status === 'stopped') return '已停止'
  if (status === 'paused') return '暂停'
  if (status === 'pending') return '等待'
  return '进行中'
}

function StatusIcon({ status, size = 12 }) {
  if (status === 'running') {
    return <LoaderCircle size={size} className="wfx-spin" />
  }
  if (status === 'error') return <XCircle size={size} />
  if (status === 'ok') return <CheckCircle2 size={size} />
  if (status === 'stopped' || status === 'paused') {
    return <CircleDashed size={size} />
  }
  return <Circle size={size} />
}

function formatDuration(ms) {
  if (!ms) return ''
  if (ms < 1000) return '<1s'
  if (ms < 60_000) return `${Math.round(ms / 1000)}s`
  return `${(ms / 60_000).toFixed(1)}m`
}

function countTasks(tasks) {
  let total = 0
  let done = 0
  for (const task of tasks || []) {
    total += 1
    if (
      task.status === 'ok' ||
      task.status === 'error' ||
      task.status === 'stopped'
    ) {
      done += 1
    }
    const child = countTasks(task.children)
    total += child.total
    done += child.done
  }
  return { total, done }
}

function hasRunningChild(task) {
  return (task.children || []).some(
    (child) => child.status === 'running' || hasRunningChild(child),
  )
}

function taskIsOpen(task, openMap) {
  if (Object.prototype.hasOwnProperty.call(openMap, task.id)) {
    return Boolean(openMap[task.id])
  }
  return task.status === 'running' || hasRunningChild(task)
}

function findCurrentTask(tasks) {
  for (const task of tasks || []) {
    if (task.status === 'running') {
      return findCurrentTask(task.children) || task
    }
  }
  return null
}

function stepKey(step) {
  return `stage:${step.id || step.key}`
}

function groupPhases(tasks) {
  const groups = []
  for (const task of tasks || []) {
    const name = task.workflowName || ''
    const key = name || '__tasks__'
    let group = groups.find((item) => item.key === key)
    if (!group) {
      group = { key, name: name || '子任务', tasks: [] }
      groups.push(group)
    }
    group.tasks.push(task)
  }
  return groups
}

function groupStatus(tasks) {
  const count = countTasks(tasks)
  if (tasks.some((task) => task.status === 'running' || hasRunningChild(task))) {
    return { status: 'running', ...count }
  }
  if (tasks.some((task) => task.status === 'error')) {
    return { status: 'error', ...count }
  }
  if (count.total && count.done >= count.total) {
    return { status: 'ok', ...count }
  }
  return { status: 'running', ...count }
}

function AgentCard({ agent }) {
  const status = agent.done ? (agent.isError ? 'error' : 'ok') : 'running'
  const tools = agent.tools || []
  return (
    <div className={`wfx-agent is-${status}`}>
      <div className="wfx-agent-head">
        <span className="wfx-agent-icon">
          <Bot size={12} />
        </span>
        <b>子 agent {agent.index + 1}</b>
        <span className={`wfx-pill is-${status}`}>{stateLabel(status)}</span>
      </div>
      <p className={`wfx-agent-text${agent.text ? '' : ' is-muted'}`}>
        {agent.text || '正在处理…'}
      </p>
      {tools.length ? (
        <div className="wfx-agent-tools">
          {tools.slice(-6).map((tool, index) => (
            <span key={`${tool.toolId || tool.name}-${index}`}>
              {tool.name}
            </span>
          ))}
        </div>
      ) : null}
      {agent.entries && agent.entries.length ? (
        <details className="wfx-detail">
          <summary>子任务记录</summary>
          <pre className="wfx-detail-body">
            {agent.entries
              .map((entry) => {
                if (entry.type === 'assistant') {
                  return (entry.blocks || [])
                    .map((block) =>
                      block.type === 'tool'
                        ? `${block.toolName} ${toolSummary(block.input)}`
                        : block.text || '',
                    )
                    .filter(Boolean)
                    .join('\n')
                }
                if (entry.type === 'tool_result') {
                  return (entry.results || [])
                    .map((result) => result.content)
                    .join('\n')
                }
                if (entry.type === 'done') return entry.isError ? '失败' : '完成'
                return ''
              })
              .filter(Boolean)
              .join('\n\n')
              .slice(0, 8000)}
          </pre>
        </details>
      ) : null}
    </div>
  )
}

function TaskDetail({
  task,
  agents,
  openMap,
  onToggle,
  currentId,
  currentRef,
  showDescription = true,
}) {
  const children = task.children || []
  const agent = (agents || []).find(
    (item) => item.parentId && item.parentId === task.toolUseId,
  )
  const tools = agent?.tools || []
  return (
    <div className="wfx-task-body">
      {showDescription && task.description && task.description !== task.label ? (
        <p className="wfx-desc">{task.description}</p>
      ) : null}
      {task.error ? <p className="wfx-error">{task.error}</p> : null}

      {tools.length ? (
        <div className="wfx-tool-list">
          {tools.slice(-10).map((tool, index) => (
            <div
              className="wfx-tool-row"
              key={`${tool.toolId || tool.name}-${index}`}
            >
              <Wrench size={9} />
              <b>{tool.name}</b>
              {toolSummary(tool.input) ? (
                <span>{toolSummary(tool.input)}</span>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      {children.length ? (
        <div className="wfx-children">
          {children.map((child) => (
            <TaskNode
              key={child.id}
              task={child}
              agents={agents}
              openMap={openMap}
              onToggle={onToggle}
              currentId={currentId}
              currentRef={currentRef}
            />
          ))}
        </div>
      ) : null}

      {task.prompt ? (
        <details className="wfx-detail">
          <summary>任务说明</summary>
          <pre className="wfx-detail-body">{task.prompt.slice(0, 4000)}</pre>
        </details>
      ) : null}
    </div>
  )
}

function TaskNode({
  task,
  agents,
  openMap,
  onToggle,
  currentId,
  currentRef,
}) {
  const status = statusOf(task.status)
  const open = taskIsOpen(task, openMap)
  const isCurrent = task.id === currentId
  const children = task.children || []
  const childCount = countTasks(children)
  const usage = task.usage || {}
  const duration = task.durationMs || usage.duration_ms

  return (
    <div
      className={`wfx-task is-${status}${isCurrent ? ' is-current' : ''}`}
      ref={isCurrent ? currentRef : undefined}
    >
      <button
        type="button"
        className="wfx-task-head"
        aria-expanded={open}
        onClick={() => onToggle(task.id, !open)}
      >
        <ChevronRight
          size={10}
          className={`wfx-caret${open ? ' is-open' : ''}`}
        />
        <span className={`wfx-task-icon is-${status}`}>
          <StatusIcon status={status} size={12} />
        </span>
        <b className="wfx-task-title">
          {task.label || task.description || '任务'}
        </b>
        {task.kind ? (
          <span className={`wfx-kind is-${task.kind}`}>
            {KIND_LABEL[task.kind] || task.kind}
          </span>
        ) : null}
        {task.isBackgrounded ? <span className="wfx-kind">后台</span> : null}
        <span className={`wfx-pill is-${status}`}>{stateLabel(status)}</span>
      </button>

      {task.summary || task.lastToolName ? (
        <p className="wfx-task-line">
          {task.summary || `最近使用 ${task.lastToolName}`}
        </p>
      ) : null}

      <div className="wfx-task-meta">
        {task.lastToolName && task.summary ? (
          <span>{task.lastToolName}</span>
        ) : null}
        {usage.tool_uses ? <span>{usage.tool_uses} 次工具</span> : null}
        {duration ? <span>{formatDuration(duration)}</span> : null}
        {childCount.total ? (
          <span>
            {childCount.done}/{childCount.total} 子任务
          </span>
        ) : null}
      </div>

      {open ? (
        <TaskDetail
          task={task}
          agents={agents}
          openMap={openMap}
          onToggle={onToggle}
          currentId={currentId}
          currentRef={currentRef}
        />
      ) : null}
    </div>
  )
}

function PhaseCard({
  group,
  index,
  agents,
  openMap,
  onToggle,
  currentId,
  currentRef,
}) {
  const { status, total, done } = groupStatus(group.tasks)
  const percent = total ? Math.round((done / total) * 100) : 0
  const single = group.tasks.length === 1 ? group.tasks[0] : null
  const singleOpen = single ? taskIsOpen(single, openMap) : false
  const isCurrent = Boolean(single && single.id === currentId)
  const childCount = single ? countTasks(single.children) : null
  const usage = (single && single.usage) || {}
  const duration = single
    ? single.durationMs || usage.duration_ms
    : 0

  return (
    <section
      className={`wfx-phase is-${status}${isCurrent ? ' is-current' : ''}`}
      ref={isCurrent ? currentRef : undefined}
    >
      <div className="wfx-phase-head">
        <span className="wfx-phase-no">
          {String(index + 1).padStart(2, '0')}
        </span>
        {single ? (
          <button
            type="button"
            className="wfx-phase-toggle"
            aria-expanded={singleOpen}
            onClick={() => onToggle(single.id, !singleOpen)}
          >
            <ChevronRight
              size={10}
              className={`wfx-caret${singleOpen ? ' is-open' : ''}`}
            />
            <b>{group.name}</b>
            {single.kind ? (
              <span className={`wfx-kind is-${single.kind}`}>
                {KIND_LABEL[single.kind] || single.kind}
              </span>
            ) : null}
            <span className={`wfx-pill is-${status}`}>
              {stateLabel(status)}
            </span>
          </button>
        ) : (
          <>
            <div className="wfx-phase-name">
              <b>{group.name}</b>
              <small>
                {done}/{total} 完成
              </small>
            </div>
            <span className={`wfx-pill is-${status}`}>
              {stateLabel(status)}
            </span>
          </>
        )}
      </div>

      <div className="wfx-phase-track" aria-hidden="true">
        <span style={{ width: `${percent}%` }} />
      </div>

      {single ? (
        <>
          {single.description && single.description !== single.label ? (
            <p className="wfx-desc wfx-phase-desc">{single.description}</p>
          ) : null}
          {single.summary || single.lastToolName ? (
            <p className="wfx-task-line">
              {single.summary || `最近使用 ${single.lastToolName}`}
            </p>
          ) : null}
          <div className="wfx-task-meta">
            {single.lastToolName && single.summary ? (
              <span>{single.lastToolName}</span>
            ) : null}
            {usage.tool_uses ? <span>{usage.tool_uses} 次工具</span> : null}
            {duration ? <span>{formatDuration(duration)}</span> : null}
            {childCount?.total ? (
              <span>
                {childCount.done}/{childCount.total} 子任务
              </span>
            ) : null}
          </div>
          {singleOpen ? (
            <TaskDetail
              task={single}
              agents={agents}
              openMap={openMap}
              onToggle={onToggle}
              currentId={currentId}
              currentRef={currentRef}
              showDescription={false}
            />
          ) : null}
        </>
      ) : (
        <div className="wfx-phase-tasks">
          {group.tasks.map((task) => (
            <TaskNode
              key={task.id}
              task={task}
              agents={agents}
              openMap={openMap}
              onToggle={onToggle}
              currentId={currentId}
              currentRef={currentRef}
            />
          ))}
        </div>
      )}
    </section>
  )
}

function StepNode({
  step,
  agents,
  openMap,
  onToggle,
  currentId,
  currentRef,
  focus,
  embedded = false,
}) {
  const baseStatus = statusOf(step.isError ? 'error' : step.status)
  const key = stepKey(step)
  const tasks = step.tasks || []
  const stepAgents = agents.filter(
    (agent) => agent.parentStep && agent.parentStep.id === step.id,
  )
  const groups = groupPhases(tasks)
  const taskState = tasks.length ? groupStatus(tasks) : null
  // A Workflow tool call can return before its background tasks finish; the
  // stage keeps "running" until the phases it started are done.
  const status =
    baseStatus === 'error'
      ? 'error'
      : taskState && taskState.status === 'running'
        ? 'running'
        : baseStatus === 'running'
          ? 'running'
          : taskState
            ? taskState.status
            : baseStatus
  const explicit = Object.prototype.hasOwnProperty.call(openMap, key)
  const anyRunning =
    status === 'running' ||
    tasks.some((task) => task.status === 'running' || hasRunningChild(task))
  const open = explicit ? Boolean(openMap[key]) : anyRunning
  const detail = [step.input ? toolInputText(step.input) : '', step.result || '']
    .filter(Boolean)
    .join('\n\n')
  const counts = countTasks(tasks)
  const showGroups =
    groups.length > 1 || (groups.length === 1 && groups[0].key !== '__tasks__')

  return (
    <section
      className={`wfx-stage is-${status}${focus ? ' is-current' : ''}${
        embedded ? ' is-embedded' : ''
      }`}
      ref={focus ? currentRef : undefined}
    >
      <span className={`wfx-node is-${status}`} aria-hidden="true">
        <StatusIcon status={status} size={12} />
      </span>
      <div className="wfx-stage-main">
        <button
          type="button"
          className="wfx-stage-head"
          aria-expanded={open}
          onClick={() => onToggle(key, !open)}
        >
          <ChevronRight
            size={10}
            className={`wfx-caret${open ? ' is-open' : ''}`}
          />
          <b>{step.name}</b>
          {step.summary ? (
            <span className="wfx-stage-summary">{step.summary}</span>
          ) : null}
          {counts.total ? (
            <span className="wfx-stage-count">
              {counts.done}/{counts.total}
            </span>
          ) : null}
          <span className={`wfx-pill is-${status}`}>{stateLabel(status)}</span>
        </button>

        {open ? (
          <div className="wfx-stage-body">
            {tasks.length ? (
              showGroups ? (
                groups.map((group, index) => (
                  <PhaseCard
                    key={group.key}
                    group={group}
                    index={index}
                    agents={agents}
                    openMap={openMap}
                    onToggle={onToggle}
                    currentId={currentId}
                    currentRef={currentRef}
                  />
                ))
              ) : (
                <div className="wfx-phase-tasks is-bare">
                  {groups[0].tasks.map((task) => (
                    <TaskNode
                      key={task.id}
                      task={task}
                      agents={agents}
                      openMap={openMap}
                      onToggle={onToggle}
                      currentId={currentId}
                      currentRef={currentRef}
                    />
                  ))}
                </div>
              )
            ) : stepAgents.length ? (
              stepAgents.map((agent) => (
                <AgentCard key={agent.key} agent={agent} />
              ))
            ) : null}

            {detail && !tasks.length ? (
              <details className="wfx-detail">
                <summary>输入与输出</summary>
                <pre className="wfx-detail-body">{detail.slice(0, 8000)}</pre>
              </details>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  )
}

function planStatus(group) {
  if (group.steps.some((step) => step.status === 'running')) return 'running'
  if (group.steps.some((step) => step.isError)) return 'error'
  if (group.status === 'completed') return 'ok'
  if (group.status === 'in_progress') return 'running'
  return 'pending'
}

function PlanStage({
  group,
  agents,
  openMap,
  onToggle,
  currentId,
  currentRef,
}) {
  const status = planStatus(group)
  const explicit = Object.prototype.hasOwnProperty.call(openMap, group.id)
  const open = explicit ? Boolean(openMap[group.id]) : status === 'running'
  const isCurrent = status === 'running'
  const steps = group.steps || []
  const done = steps.filter((step) => step.status !== 'running').length
  const title =
    group.status === 'in_progress' && group.activeForm
      ? group.activeForm
      : group.content

  return (
    <section
      className={`wfx-plan-stage is-${status}${isCurrent ? ' is-current' : ''}`}
      ref={isCurrent ? currentRef : undefined}
    >
      <button
        type="button"
        className="wfx-plan-stage-head"
        aria-expanded={open}
        onClick={() => onToggle(group.id, !open)}
      >
        <ChevronRight
          size={11}
          className={`wfx-caret${open ? ' is-open' : ''}`}
        />
        <span className={`wfx-task-icon is-${status}`}>
          <StatusIcon status={status} size={12} />
        </span>
        <b>{title}</b>
        {steps.length ? (
          <span className="wfx-plan-stage-count">
            {done}/{steps.length} 个过程
          </span>
        ) : null}
        <span className={`wfx-pill is-${status}`}>{stateLabel(status)}</span>
      </button>

      {open ? (
        <div className="wfx-plan-stage-body">
          {steps.length ? (
            steps.map((step) => (
              <StepNode
                key={step.id || step.key}
                step={step}
                agents={agents}
                openMap={openMap}
                onToggle={onToggle}
                currentId={currentId}
                currentRef={currentRef}
                focus={false}
                embedded
              />
            ))
          ) : (
            <p className="wfx-plan-empty">
              {status === 'pending' ? '还没开始这一步' : '暂无过程记录'}
            </p>
          )}
        </div>
      ) : null}
    </section>
  )
}

export default function WorkflowPanel({ workflow }) {
  const bodyRef = useRef(null)
  const currentRef = useRef(null)
  const stickRef = useRef(true)
  const steps = workflow?.steps || []
  const plan = workflow?.plan || []
  const planGroups = workflow?.planGroups || []
  const stepGroups = workflow?.stepGroups || []
  const fallbackGrouping = Boolean(workflow?.fallbackGrouping)
  const unassignedSteps = workflow?.unassignedSteps || []
  const agents = workflow?.agents || []
  const tasks = workflow?.tasks || []
  const orphanTasks = workflow?.orphanTasks || []
  const orphanAgents = agents.filter((agent) => !agent.parentStep)

  const currentTask = findCurrentTask(tasks) || findCurrentTask(orphanTasks)
  const currentId = currentTask?.id || null
  const runningStep = [...steps]
    .reverse()
    .find((step) => step.status === 'running')
  const focusKey = currentId ? null : runningStep ? stepKey(runningStep) : null
  const total = workflow?.taskTotal || workflow?.stepTotal || 0
  const done = workflow?.taskTotal
    ? workflow?.taskDone || 0
    : workflow?.stepDone || 0
  const percent = total ? Math.round((done / total) * 100) : 0
  const active = Boolean(workflow?.active || workflow?.running)
  const hasContent =
    steps.length > 0 ||
    plan.length > 0 ||
    agents.length > 0 ||
    tasks.length > 0 ||
    workflow?.running ||
    workflow?.active

  const [openMap, setOpenMap] = useState({})
  const allIds = useMemo(() => {
    const ids = [
      ...planGroups.map((group) => group.id),
      ...stepGroups.map((group) => group.id),
      ...steps.map((step) => stepKey(step)),
    ]
    const collect = (nodes) => {
      for (const task of nodes || []) {
        ids.push(task.id)
        collect(task.children)
      }
    }
    collect([...tasks, ...orphanTasks])
    return ids
  }, [steps, planGroups, stepGroups, tasks, orphanTasks])

  const toggle = (id, open) => {
    setOpenMap((prev) => ({ ...prev, [id]: open }))
  }
  const setAll = (open) => {
    setOpenMap(Object.fromEntries(allIds.map((id) => [id, open])))
  }

  const onScroll = () => {
    const body = bodyRef.current
    if (!body) return
    stickRef.current =
      body.scrollHeight - body.scrollTop - body.clientHeight < 48
  }

  // Follow the running subtask only while the reader is at the bottom;
  // scrolling up pauses following, returning to the bottom resumes it.
  useEffect(() => {
    if (!stickRef.current) return
    const body = bodyRef.current
    const node = currentRef.current
    if (!body || !node) return
    const bodyRect = body.getBoundingClientRect()
    const nodeRect = node.getBoundingClientRect()
    const top = nodeRect.top - bodyRect.top + body.scrollTop
    const bottom = top + nodeRect.height
    if (
      top < body.scrollTop + 4 ||
      bottom > body.scrollTop + body.clientHeight - 4
    ) {
      body.scrollTop = Math.max(0, top - 14)
    }
  }, [
    currentId,
    focusKey,
    workflow?.current,
    workflow?.taskDone,
    workflow?.taskTotal,
    steps.length,
  ])

  return (
    <div className="wfx-panel">
      <header className="wfx-head">
        <div className="wfx-head-main">
          <span className="wfx-head-icon">
            <WorkflowIcon size={13} />
          </span>
          <div className="wfx-head-title">
            <b>工作流</b>
            <span className={`wfx-state${active ? ' is-running' : ''}`}>
              {active ? '运行中' : hasContent ? '已结束' : '空闲'}
            </span>
          </div>
        </div>
        <div className="wfx-head-tools">
          {total ? (
            <span className="wfx-head-count">
              {done}/{total}
            </span>
          ) : null}
          {allIds.length ? (
            <>
              <button
                type="button"
                className="wfx-tool"
                title="全部展开"
                aria-label="全部展开"
                onClick={() => setAll(true)}
              >
                <ChevronsUpDown size={12} />
              </button>
              <button
                type="button"
                className="wfx-tool"
                title="全部收起"
                aria-label="全部收起"
                onClick={() => setAll(false)}
              >
                <ChevronsDownUp size={12} />
              </button>
            </>
          ) : null}
        </div>
      </header>
      <div className="wfx-progress" aria-hidden="true">
        <span style={{ width: `${percent}%` }} />
      </div>

      <div className="wfx-body" ref={bodyRef} onScroll={onScroll}>
        {workflow?.current ? (
          <div className={`wfx-now${active ? ' is-running' : ''}`}>
            <span className="wfx-now-orb">
              <StatusIcon status={active ? 'running' : 'ok'} size={13} />
            </span>
            <div className="wfx-now-text">
              <span>{active ? '正在执行' : '最近动作'}</span>
              <b>{workflow.current}</b>
            </div>
            {total ? (
              <span className="wfx-now-count">
                {done}/{total}
              </span>
            ) : null}
          </div>
        ) : null}

        {planGroups.length ? (
          <div className="wfx-plan-flow">
            {planGroups.map((group) => (
              <PlanStage
                key={group.id}
                group={group}
                agents={agents}
                openMap={openMap}
                onToggle={toggle}
                currentId={currentId}
                currentRef={currentRef}
              />
            ))}
            {unassignedSteps.length ? (
              <section className="wfx-extra">
                <div className="wfx-label">未归入计划的过程</div>
                {unassignedSteps.map((step) => (
                  <StepNode
                    key={step.id || step.key}
                    step={step}
                    agents={agents}
                    openMap={openMap}
                    onToggle={toggle}
                    currentId={currentId}
                    currentRef={currentRef}
                    focus={false}
                    embedded
                  />
                ))}
              </section>
            ) : null}
          </div>
        ) : stepGroups.length ? (
          <div className="wfx-plan-flow">
            {fallbackGrouping ? (
              <div className="wfx-fallback-note">
                模型没有提供 TodoWrite 计划，这里按工具/文件归组。展开可以看到每条命令和修改。
              </div>
            ) : null}
            {stepGroups.map((group) => (
              <PlanStage
                key={group.id}
                group={group}
                agents={agents}
                openMap={openMap}
                onToggle={toggle}
                currentId={currentId}
                currentRef={currentRef}
              />
            ))}
          </div>
        ) : (
          <div className="wfx-timeline">
            {steps.map((step) => (
              <StepNode
                key={step.id || step.key}
                step={step}
                agents={agents}
                openMap={openMap}
                onToggle={toggle}
                currentId={currentId}
                currentRef={currentRef}
                focus={focusKey === stepKey(step)}
              />
            ))}
          </div>
        )}

        {orphanTasks.length ? (
          <section className="wfx-extra">
            <div className="wfx-label">后台任务</div>
            <div className="wfx-phase-tasks is-bare">
              {orphanTasks.map((task) => (
                <TaskNode
                  key={task.id}
                  task={task}
                  agents={agents}
                  openMap={openMap}
                  onToggle={toggle}
                  currentId={currentId}
                  currentRef={currentRef}
                />
              ))}
            </div>
          </section>
        ) : null}

        {orphanAgents.length ? (
          <section className="wfx-extra">
            <div className="wfx-label">子 agent</div>
            {orphanAgents.map((agent) => (
              <AgentCard key={agent.key} agent={agent} />
            ))}
          </section>
        ) : null}

        {!hasContent ? (
          <div className="wfx-empty">
            <span className="wfx-empty-orb">
              <WorkflowIcon size={15} />
            </span>
            <b>还没有工作流</b>
            <p>
              开始一轮对话后，工具步骤、计划、子 agent 和 Workflow
              的进展会显示在这里。
            </p>
          </div>
        ) : null}
      </div>
    </div>
  )
}
