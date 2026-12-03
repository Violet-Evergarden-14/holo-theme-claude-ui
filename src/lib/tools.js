const META = {
  Read: ['读取', 'read'],
  LS: ['读取', 'read'],
  Glob: ['搜索', 'read'],
  Grep: ['搜索', 'read'],
  WebFetch: ['搜索', 'read'],
  WebSearch: ['搜索', 'read'],
  Bash: ['运行命令', 'run'],
  PowerShell: ['运行命令', 'run'],
  Cmd: ['运行命令', 'run'],
  Shell: ['运行命令', 'run'],
  BashOutput: ['运行命令', 'run'],
  KillShell: ['运行命令', 'run'],
  Edit: ['写入', 'write'],
  MultiEdit: ['写入', 'write'],
  Write: ['写入', 'write'],
  NotebookEdit: ['写入', 'write'],
  Task: ['工具调用', 'tool'],
  Agent: ['工具调用', 'tool'],
  TodoWrite: ['工具调用', 'tool'],
  ExitPlanMode: ['工具调用', 'tool'],
}

export function toolMeta(name) {
  const [label, kind] = META[name] || ['工具调用', 'tool']
  return { label, kind }
}

export function toolSummary(name, input) {
  if (!input || typeof input !== 'object') return ''
  const pick = (key) => (typeof input[key] === 'string' ? input[key] : '')
  let text = ''
  switch (name) {
    case 'Bash':
    case 'PowerShell':
    case 'Cmd':
    case 'Shell':
      text = pick('command')
      break
    case 'Read':
    case 'Write':
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit':
      text = pick('file_path')
      break
    case 'Glob':
      text = pick('pattern')
      break
    case 'Grep':
      text = [pick('pattern'), pick('path')].filter(Boolean).join('  ·  ')
      break
    case 'Task':
    case 'Agent':
      text = pick('description') || pick('prompt')
      break
    case 'WebFetch':
      text = pick('url')
      break
    case 'WebSearch':
      text = pick('query')
      break
    default: {
      const first = Object.values(input).find(
        (value) => typeof value === 'string' && value.length > 0,
      )
      text = first || ''
    }
  }
  text = text.replace(/\s+/g, ' ').trim()
  return text.length > 140 ? `${text.slice(0, 140)}…` : text
}

export function resultText(block) {
  if (block === null || block === undefined) return ''
  if (typeof block === 'string') return block
  if (Array.isArray(block)) {
    return block
      .map((part) => {
        if (typeof part === 'string') return part
        if (part && part.type === 'text') return part.text || ''
        if (part && part.type === 'image') return '[图片]'
        return ''
      })
      .filter(Boolean)
      .join('\n')
  }
  return String(block)
}

export function prettyJson(value) {
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

export function basename(target) {
  if (!target) return ''
  return target.split(/[\\/]/).filter(Boolean).pop() || target
}
