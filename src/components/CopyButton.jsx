import { useEffect, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'

export function textFromChildren(node) {
  if (node === null || node === undefined) return ''
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node)
  }
  if (Array.isArray(node)) return node.map(textFromChildren).join('')
  if (node.props) return textFromChildren(node.props.children)
  return ''
}

export default function CopyButton({
  text,
  title = '复制',
  className = '',
  size = 13,
  disabled = false,
}) {
  const [copied, setCopied] = useState(false)
  const timer = useRef(0)

  useEffect(
    () => () => {
      window.clearTimeout(timer.current)
    },
    [],
  )

  const copy = async () => {
    if (disabled) return
    const value = typeof text === 'function' ? text() : text
    if (!value) return
    try {
      if (window.holo && typeof window.holo.writeClipboard === 'function') {
        await window.holo.writeClipboard(String(value))
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(String(value))
      } else {
        return
      }
      setCopied(true)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(false), 1400)
    } catch {
      /* clipboard unavailable */
    }
  }

  return (
    <button
      type="button"
      className={`copy-btn${copied ? ' is-copied' : ''}${
        className ? ` ${className}` : ''
      }`}
      title={copied ? '已复制' : title}
      aria-label={title}
      disabled={disabled}
      onClick={copy}
    >
      {copied ? <Check size={size} /> : <Copy size={size} />}
    </button>
  )
}
