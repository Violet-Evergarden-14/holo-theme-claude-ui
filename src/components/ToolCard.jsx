import { useEffect, useMemo, useState } from 'react'
import { diffLines } from 'diff'
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Loader2,
} from 'lucide-react'
import { prettyJson, toolMeta, toolSummary } from '../lib/tools.js'

function buildDiff(oldText, newText) {
  const parts = diffLines(oldText || '', newText || '')
  const rows = []
  let number = 1
  for (const part of parts) {
    const lines = part.value.split('\n')
    if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
    for (const line of lines) {
      rows.push({
        type: part.added ? 'add' : part.removed ? 'del' : 'ctx',
        sign: part.added ? '+' : part.removed ? '-' : ' ',
        text: line,
        number: number++,
      })
      if (rows.length >= 500) return rows
    }
  }
  return rows
}

function DiffView({ oldText, newText }) {
  const rows = useMemo(() => buildDiff(oldText, newText), [oldText, newText])
  return (
    <pre className="diff">
      {rows.map((row, index) => (
        <div key={index} className={`diff-line diff-${row.type}`}>
          <span className="diff-n">{row.number}</span>
          <span className="diff-sign">{row.sign}</span>
          <span className="diff-text">{row.text || ' '}</span>
        </div>
      ))}
      {rows.length >= 500 ? (
        <div className="diff-more">… diff 已截断</div>
      ) : null}
    </pre>
  )
}

function KeyValues({ rows }) {
  const visible = rows.filter(([, value]) => value !== undefined && value !== null && value !== '')
  if (visible.length === 0) return null
  return (
    <div className="tool-kv">
      {visible.map(([key, value]) => (
        <div key={key} className="tool-kv-row">
          <span>{key}</span>
          <b>{String(value)}</b>
        </div>
      ))}
    </div>
  )
}

function InputBody({ block }) {
  const input = block.input || {}
  const name = block.name

  if (name === 'Read') {
    return (
      <div className="tool-section">
        <KeyValues
          rows={[
            ['文件', input.file_path],
            ['起始行', input.offset],
            ['行数', input.limit],
          ]}
        />
      </div>
    )
  }

  if (name === 'Glob') {
    return (
      <div className="tool-section">
        <KeyValues
          rows={[
            ['模式', input.pattern],
            ['目录', input.path],
          ]}
        />
      </div>
    )
  }

  if (name === 'Grep') {
    return (
      <div className="tool-section">
        <KeyValues
          rows={[
            ['模式', input.pattern],
            ['目录', input.path],
            ['过滤', input.glob],
          ]}
        />
      </div>
    )
  }

  if (name === 'WebFetch') {
    return (
      <div className="tool-section">
        <KeyValues
          rows={[
            ['地址', input.url],
            ['要求', input.prompt],
          ]}
        />
      </div>
    )
  }

  if (name === 'WebSearch') {
    return (
      <div className="tool-section">
        <KeyValues rows={[['查询', input.query]]} />
      </div>
    )
  }

  if (name === 'Task' || name === 'Agent') {
    return (
      <div className="tool-section">
        <KeyValues
          rows={[
            ['任务', input.description],
            ['类型', input.subagent_type],
          ]}
        />
        {typeof input.prompt === 'string' ? (
          <pre className="tool-code">{input.prompt}</pre>
        ) : null}
      </div>
    )
  }

  if (name === 'Edit' && typeof input.old_string === 'string') {
    return (
      <div className="tool-section">
        <div className="tool-file">{input.file_path}</div>
        <DiffView oldText={input.old_string} newText={input.new_string} />
      </div>
    )
  }

  if (name === 'MultiEdit' && Array.isArray(input.edits)) {
    return (
      <div className="tool-section">
        <div className="tool-file">{input.file_path}</div>
        {input.edits.map((edit, index) => (
          <div key={index} className="tool-edit">
            <div className="tool-edit-label">修改 {index + 1}</div>
            <DiffView
              oldText={edit.old_string}
              newText={edit.new_string}
            />
          </div>
        ))}
      </div>
    )
  }

  if (name === 'Write' && typeof input.content === 'string') {
    return (
      <div className="tool-section">
        <div className="tool-file">{input.file_path}</div>
        <pre className="tool-code">{input.content}</pre>
      </div>
    )
  }

  if (
    (name === 'Bash' ||
      name === 'PowerShell' ||
      name === 'Cmd' ||
      name === 'Shell') &&
    typeof input.command === 'string'
  ) {
    return (
      <div className="tool-section">
        {input.description ? (
          <div className="tool-desc">{input.description}</div>
        ) : null}
        <pre className="tool-code tool-command">
          <span className="prompt-sign">$</span> {input.command}
        </pre>
      </div>
    )
  }

  return (
    <div className="tool-section">
      <pre className="tool-code">{prettyJson(input)}</pre>
    </div>
  )
}

export default function ToolCard({ block }) {
  const meta = toolMeta(block.name)
  const summary = toolSummary(block.name, block.input)
  const [open, setOpen] = useState(
    block.status === 'running' || block.isError === true,
  )
  const [touched, setTouched] = useState(false)

  useEffect(() => {
    if (touched) return
    if (block.status === 'ok') setOpen(false)
    if (block.status === 'error') setOpen(true)
  }, [block.status, touched])

  const status =
    block.status === 'error'
      ? 'error'
      : block.status === 'ok'
        ? 'ok'
        : 'running'

  return (
    <div className={`tool-card tool-${status}`}>
      <button
        type="button"
        className="tool-head"
        onClick={() => {
          setTouched(true)
          setOpen((value) => !value)
        }}
      >
        <span className="tool-label" data-horo-kind={meta.kind}>
          {meta.label}
        </span>
        <span className="tool-summary" title={summary}>
          {summary || block.name}
        </span>
        <span className="tool-state">
          {status === 'running' ? (
            <Loader2 size={13} className="spin" />
          ) : status === 'error' ? (
            <AlertTriangle size={13} />
          ) : (
            <Check size={13} />
          )}
        </span>
        <span className="tool-chevron">
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </span>
      </button>

      {open ? (
        <div className="tool-body">
          <InputBody block={block} />
          {block.result !== null && block.result !== undefined ? (
            <div className="tool-section">
              <div className="tool-section-label">
                {block.isError ? '错误输出' : '输出'}
              </div>
              <pre
                className={`tool-result${block.isError ? ' is-error' : ''}`}
              >
                {String(block.result) || '(无输出)'}
              </pre>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
