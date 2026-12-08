import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import {
  ArrowUpRight,
  ChevronRight,
  Eraser,
  Sparkles,
  Square,
  Workflow,
} from 'lucide-react'
import ToolCard from './ToolCard.jsx'
import ConversationFlow from './ConversationFlow.jsx'
import CopyButton, { textFromChildren } from './CopyButton.jsx'
import tavern from '../assets/holo/tavern.webp'
import userAvatar from '../assets/holo/avatar.jpg'
import assistantAvatar from '../assets/holo/holo-q.png'

function CodeBlock({ node, children, ...props }) {
  const preRef = useRef(null)
  const topRef = useRef(0)
  // Streaming re-renders the markdown tree on every chunk. Keep a reader's
  // position inside a code block instead of snapping back to the top.
  useLayoutEffect(() => {
    const pre = preRef.current
    if (pre && Math.abs(pre.scrollTop - topRef.current) > 0.5) {
      pre.scrollTop = topRef.current
    }
  })
  return (
    <div className="md-code-block">
      <CopyButton
        className="md-code-copy"
        title="复制代码"
        size={12}
        text={() => textFromChildren(children)}
      />
      <pre
        {...props}
        ref={preRef}
        onScroll={(event) => {
          topRef.current = event.currentTarget.scrollTop
        }}
      >
        {children}
      </pre>
    </div>
  )
}

function Markdown({ text }) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[
          remarkGfm,
          [remarkMath, { singleDollarTextMath: true }],
        ]}
        rehypePlugins={[
          [rehypeKatex, { throwOnError: false, strict: false }],
        ]}
        components={{
          a({ href, children, ...props }) {
            return (
              <a
                {...props}
                href={href}
                onClick={(event) => {
                  event.preventDefault()
                  if (href) window.open(href, '_blank')
                }}
              >
                {children}
                <ArrowUpRight size={11} className="md-link-icon" />
              </a>
            )
          },
          pre: CodeBlock,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  )
}

function ThinkingBlock({ text, done }) {
  const [open, setOpen] = useState(!done)
  const touched = useRef(false)
  const bodyRef = useRef(null)
  const stickRef = useRef(true)
  const lastTopRef = useRef(0)
  const programmaticRef = useRef(0)
  const userAtRef = useRef(0)
  const pointerRef = useRef(false)

  useEffect(() => {
    if (touched.current) return
    setOpen(!done)
  }, [done])

  // While expanded and still generating, follow the newest thinking text.
  // Scrolling up inside the block stops following; returning to the bottom
  // re-enables it, matching the web/plugin behavior.
  useEffect(() => {
    if (!open || done) return
    const body = bodyRef.current
    if (body && stickRef.current) {
      body.scrollTop = body.scrollHeight
      lastTopRef.current = body.scrollTop
      programmaticRef.current = Date.now()
    }
  }, [text, open, done])

  if (!text) return null
  return (
    <div className={`thinking${open ? ' is-open' : ''}`}>
      <button
        type="button"
        className="thinking-head"
        onClick={() => {
          touched.current = true
          setOpen((value) => {
            const next = !value
            if (next) stickRef.current = true
            return next
          })
        }}
        aria-expanded={open}
      >
        <ChevronRight
          size={12}
          className={`thinking-chevron${open ? ' is-open' : ''}`}
        />
        <Sparkles size={13} />
        <span data-horo-kind="think">思考过程</span>
        {done ? <span className="thinking-state">已完成</span> : null}
      </button>
      {open ? (
        <div
          className="thinking-body"
          ref={bodyRef}
          onWheel={(event) => {
            userAtRef.current = Date.now()
            if (event.deltaY < 0) stickRef.current = false
          }}
          onPointerDown={() => {
            pointerRef.current = true
            userAtRef.current = Date.now()
          }}
          onPointerUp={() => {
            pointerRef.current = false
          }}
          onPointerLeave={() => {
            pointerRef.current = false
          }}
          onScroll={(event) => {
            const body = event.currentTarget
            const top = body.scrollTop
            const userRecent =
              pointerRef.current || Date.now() - userAtRef.current < 300
            if (!userRecent && Date.now() - programmaticRef.current < 100) {
              lastTopRef.current = top
              return
            }
            const distance =
              body.scrollHeight - top - body.clientHeight
            // Content growth can move the bottom away without any user
            // action. Only an actual upward scroll should stop following.
            if (distance < 24) stickRef.current = true
            else if (top < lastTopRef.current - 1) stickRef.current = false
            lastTopRef.current = top
          }}
        >
          {text}
        </div>
      ) : null}
    </div>
  )
}

function messageText(message) {
  return (message.blocks || [])
    .filter((block) => block.type === 'text' && block.text)
    .map((block) => block.text)
    .join('\n\n')
}

function conversationMarkdown(messages) {
  return (messages || [])
    .map((message) => {
      const text = messageText(message)
      if (!text) return ''
      return `## ${message.role === 'user' ? '用户' : '助手'}\n\n${text}`
    })
    .filter(Boolean)
    .join('\n\n---\n\n')
}

function Typing() {
  return (
    <div className="typing" aria-label="正在生成">
      <span />
      <span />
      <span />
    </div>
  )
}

function AssistantMessage({ message }) {
  const blocks = message.blocks || []
  const hasContent = blocks.length > 0
  const copyText = messageText(message)

  return (
    <div className="turn turn-assistant">
      <img
        className="message-avatar assistant-avatar"
        src={assistantAvatar}
        alt=""
        draggable={false}
      />
      <div className="assistant-content">
        {blocks.map((block) => {
          if (block.type === 'text') {
            if (!block.text) return null
            return <Markdown key={block.key} text={block.text} />
          }
          if (block.type === 'thinking') {
            return (
              <ThinkingBlock
                key={block.key}
                text={block.text}
                done={block.done}
              />
            )
          }
          if (block.type === 'tool') {
            return <ToolCard key={block.key} block={block} />
          }
          if (block.type === 'notice') {
            return (
              <div key={block.key} className="notice">
                {block.text}
              </div>
            )
          }
          if (block.type === 'error') {
            return (
              <div key={block.key} className="error-card">
                {block.text}
              </div>
            )
          }
          return null
        })}

        {message.streaming && !hasContent ? <Typing /> : null}
        {message.streaming && hasContent ? (
          <span className="stream-caret" aria-hidden="true" />
        ) : null}
        {copyText ? (
          <div className="msg-actions">
            <CopyButton
              className="msg-copy"
              title="复制这条回复"
              size={12}
              text={copyText}
            />
          </div>
        ) : null}
      </div>
    </div>
  )
}

function UserMessage({ message, registerRef }) {
  const text = (message.blocks || [])
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('\n')
  const images = (message.blocks || []).filter(
    (block) => block.type === 'image' && block.dataUrl,
  )
  return (
    <div
      className="turn turn-user"
      ref={(node) => registerRef?.(message.id, node)}
    >
      <div className="user-bubble">
        {text ? <div className="user-bubble-text">{text}</div> : null}
        {images.length ? (
          <div className="user-images">
            {images.map((image) => (
              <img
                key={image.key || image.dataUrl.slice(-24)}
                src={image.dataUrl}
                alt={image.name || '图片'}
              />
            ))}
          </div>
        ) : null}
      </div>
      {text ? (
        <div className="msg-actions user-actions">
          <CopyButton
            className="msg-copy"
            title="复制这条消息"
            size={12}
            text={text}
          />
        </div>
      ) : null}
      <img
        className="message-avatar"
        src={userAvatar}
        alt=""
        draggable={false}
      />
    </div>
  )
}

function EmptyState({
  onQuick,
  configured,
  provider,
  claude,
  onConfigure,
  onUseClaude,
  onOpenTavern,
}) {
  const prompts = [
    '看看这个项目是做什么的',
    '帮我找出刚才改动里的 bug',
    '给我的模块补一组测试',
  ]

  return (
    <div className="empty">
      <div className="empty-mark">H</div>
      <h1 className="empty-title">炉火正暖，麦香刚好。坐下来，慢慢说。</h1>
      <p className="empty-sub">
        {configured
          ? 'Claude Code 内核，外部模型驱动。选一个工作目录，然后直接开口。'
          : '默认不读取任何 API。先选择模型来源，再开始。'}
      </p>

      <button
        type="button"
        className="tavern-card"
        style={{ backgroundImage: `url(${tavern})` }}
        title="点击进入赫萝的黄昏酒馆"
        onClick={onOpenTavern}
      >
        <div className="tavern-copy">
          <span>HOLO&apos;S TWILIGHT TAVERN</span>
          <b>赫萝的黄昏酒馆</b>
          <small>麦香、苹果，和一段关于「初次相遇」的故事。</small>
          <em>点击推门进入</em>
        </div>
      </button>

      {configured ? (
        <div className="empty-provider is-ready">
          <span className="provider-dot" />
          <span>
            模型 · {provider?.model}
            {provider?.host ? ` · ${provider.host}` : ''}
          </span>
        </div>
      ) : (
        <div className="empty-provider">
          <div className="empty-provider-title">还没有接入模型</div>
          <div className="empty-provider-actions">
            {claude?.hasAuth ? (
              <button
                type="button"
                className="btn primary"
                onClick={onUseClaude}
              >
                使用 Claude Code 配置
              </button>
            ) : null}
            <button type="button" className="btn ghost" onClick={onConfigure}>
              手动配置
            </button>
          </div>
          <div className="empty-provider-note">
            {claude?.hasAuth
              ? `检测到 ${claude.model}${claude.host ? `（${claude.host}）` : ''}`
              : '安装包不包含任何凭据；请选择现有配置或填写自定义 API。'}
          </div>
        </div>
      )}

      <div className="empty-prompts">
        {prompts.map((prompt) => (
          <button
            key={prompt}
            type="button"
            className="empty-prompt"
            onClick={() => onQuick(prompt)}
          >
            {prompt}
          </button>
        ))}
      </div>
      <p className="empty-hint">
        输入框上沿的她会跟着你：打字时凑近，生成时盯着看，闲着会打瞌睡。
      </p>
    </div>
  )
}

export default function Chat({
  sessionId,
  messages,
  running,
  configured,
  provider,
  claude,
  onConfigure,
  onUseClaude,
  onQuick,
  onOpenTavern,
  workflow,
  onOpenWorkflow,
  onDropFiles,
  onStop,
  compacting = false,
  onCompact,
}) {
  const scrollRef = useRef(null)
  const innerRef = useRef(null)
  const stickRef = useRef(true)
  const lastTopRef = useRef(0)
  const programmaticRef = useRef(0)
  const userAtRef = useRef(0)
  const pointerRef = useRef(false)
  const wasRunningRef = useRef(false)
  const messageRefs = useRef(new Map())
  const flowManualRef = useRef('')
  const userMessages = useMemo(
    () => (messages || []).filter((message) => message.role === 'user'),
    [messages],
  )
  const userMessagesRef = useRef(userMessages)
  const [flowActive, setFlowActive] = useState(null)

  useEffect(() => {
    userMessagesRef.current = userMessages
  }, [userMessages])

  const registerMessageRef = useCallback((id, node) => {
    if (node) messageRefs.current.set(id, node)
    else messageRefs.current.delete(id)
  }, [])

  const updateFlowActive = useCallback(() => {
    const box = scrollRef.current
    if (!box) return
    const boxRect = box.getBoundingClientRect()
    const manual = flowManualRef.current
      ? messageRefs.current.get(flowManualRef.current)
      : null
    if (manual) {
      const rect = manual.getBoundingClientRect()
      // Keep the clicked turn highlighted while it is visible. A short
      // conversation cannot always scroll a late turn to the very top.
      if (rect.bottom > boxRect.top && rect.top < boxRect.bottom) return
      flowManualRef.current = ''
    }
    const threshold = boxRect.top + 72
    let active = null
    for (const message of userMessagesRef.current) {
      const node = messageRefs.current.get(message.id)
      if (node && node.getBoundingClientRect().top <= threshold) {
        active = message.id
      }
    }
    setFlowActive(active || userMessagesRef.current[0]?.id || null)
  }, [])

  const jumpToFlow = useCallback((id) => {
    const box = scrollRef.current
    const node = messageRefs.current.get(id)
    if (!box || !node) return
    stickRef.current = false
    flowManualRef.current = id
    const boxRect = box.getBoundingClientRect()
    const nodeRect = node.getBoundingClientRect()
    box.scrollTo({
      top: Math.max(0, box.scrollTop + nodeRect.top - boxRect.top - 18),
      behavior: 'smooth',
    })
    setFlowActive(id)
  }, [])

  // Opening a conversation starts at the top of its history so the beginning
  // of the transcript is visible. The live run below re-enables follow.
  useLayoutEffect(() => {
    const box = scrollRef.current
    if (!box) return
    box.scrollTop = 0
    lastTopRef.current = 0
    stickRef.current = false
    wasRunningRef.current = false
    flowManualRef.current = ''
  }, [sessionId])

  useEffect(() => {
    const frame = requestAnimationFrame(updateFlowActive)
    return () => cancelAnimationFrame(frame)
  }, [sessionId, userMessages.length, updateFlowActive])

  useEffect(() => {
    const box = scrollRef.current
    if (!box) return
    // Only a new run (false -> true) forces following; scrolling up during a
    // run must not be undone by every incoming chunk.
    if (running && !wasRunningRef.current) {
      stickRef.current = true
      flowManualRef.current = ''
    }
    wasRunningRef.current = running
    // A chunk can arrive in the same frame as a wheel/pointer gesture. Give
    // the reader a moment before auto-follow resumes, otherwise the scroll
    // they just made is immediately undone.
    if (stickRef.current && Date.now() - userAtRef.current > 180) {
      box.scrollTop = box.scrollHeight
      lastTopRef.current = box.scrollTop
      programmaticRef.current = Date.now()
    }
  }, [messages, running])

  // Keep following the bottom when blocks expand/collapse (thinking, tool
  // cards), not only when the message object changes.
  useEffect(() => {
    const box = scrollRef.current
    const inner = innerRef.current
    if (!box || !inner) return
    const follow = () => {
      if (!stickRef.current) return
      if (Date.now() - userAtRef.current <= 180) return
      box.scrollTop = box.scrollHeight
      lastTopRef.current = box.scrollTop
      programmaticRef.current = Date.now()
    }
    const observer = new ResizeObserver(follow)
    observer.observe(inner)
    observer.observe(box)
    return () => observer.disconnect()
  }, [])

  const onScroll = () => {
    const box = scrollRef.current
    if (!box) return
    const top = box.scrollTop
    const userRecent =
      pointerRef.current || Date.now() - userAtRef.current < 300
    if (!userRecent && Date.now() - programmaticRef.current < 100) {
      lastTopRef.current = top
      return
    }
    const distance = box.scrollHeight - top - box.clientHeight
    // Content growing under a programmatic follow can briefly look like the
    // reader is far from the bottom. Treat only a real upward movement as
    // "stop following"; only being essentially at the bottom resumes.
    if (distance < 8) stickRef.current = true
    else if (top < lastTopRef.current - 2) stickRef.current = false
    lastTopRef.current = top
    updateFlowActive()
  }

  const onDragOver = (event) => {
    const types = Array.from(event.dataTransfer?.types || [])
    if (!types.includes('Files')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }

  const onDrop = (event) => {
    const files = Array.from(event.dataTransfer?.files || [])
    if (!files.length) return
    event.preventDefault()
    onDropFiles?.(files)
  }

  return (
    <div className="chat" onDragOver={onDragOver} onDrop={onDrop}>
      <div
        className="chat_scroll"
        ref={scrollRef}
        onScroll={onScroll}
        onWheel={(event) => {
          userAtRef.current = Date.now()
          flowManualRef.current = ''
          if (event.deltaY < 0) stickRef.current = false
        }}
        onPointerDown={() => {
          pointerRef.current = true
          userAtRef.current = Date.now()
          flowManualRef.current = ''
        }}
        onPointerUp={() => {
          pointerRef.current = false
        }}
        onPointerLeave={() => {
          pointerRef.current = false
        }}
      >
        <div className="chat_inner" ref={innerRef}>
          {messages.length === 0 ? (
            <EmptyState
              onQuick={onQuick}
              configured={configured}
              provider={provider}
              claude={claude}
              onConfigure={onConfigure}
              onUseClaude={onUseClaude}
              onOpenTavern={onOpenTavern}
            />
          ) : (
            messages.map((message) =>
              message.role === 'user' ? (
                <UserMessage
                  key={message.id}
                  message={message}
                  registerRef={registerMessageRef}
                />
              ) : (
                <AssistantMessage key={message.id} message={message} />
              ),
            )
          )}
          {running ? <div className="chat-bottom-spacer" /> : null}
        </div>
      </div>

      <div className="chat_status">
        <span className="status-left">
          <span
            className={`status-dot${running || compacting ? ' is-running' : ''}`}
            aria-hidden="true"
          />
          {compacting ? '压缩上下文中…' : running ? '生成中…' : '就绪'}
        </span>
        {running ? (
          <button
            type="button"
            className="status-stop"
            title="停止当前生成"
            onClick={onStop}
          >
            <Square size={9} fill="currentColor" />
            停止
          </button>
        ) : null}
        {!running && !compacting && messages.length > 0 ? (
          <button
            type="button"
            className="status-compact"
            title="总结前文并释放上下文（保留最近对话）"
            onClick={onCompact}
          >
            <Eraser size={10} />
            释放上下文
          </button>
        ) : null}
        {workflow?.hasWorkflow ? (
          <button
            type="button"
            className={`status-workflow${workflow.active || workflow.running ? ' is-running' : ''}`}
            title="打开工作流"
            onClick={onOpenWorkflow}
          >
            <Workflow size={11} />
            <span>
              工作流
              {workflow.total
                ? ` ${workflow.done}/${workflow.total}`
                : ''}
            </span>
            {workflow.current ? (
              <small>· {workflow.current}</small>
            ) : null}
            <ChevronRight size={11} />
          </button>
        ) : null}
        <CopyButton
          className="status-copy"
          title="复制整个对话"
          size={12}
          disabled={!conversationMarkdown(messages)}
          text={() => conversationMarkdown(messages)}
        />
      </div>

      <ConversationFlow
        messages={messages}
        activeId={flowActive}
        onSelect={jumpToFlow}
      />
    </div>
  )
}
