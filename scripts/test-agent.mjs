// Smoke test: does the bundled Claude Code engine reach the DeepSeek proxy
// configured in ~/.claude/settings.json?
import { query } from '@anthropic-ai/claude-agent-sdk'
import { readClaudeEnv } from '../electron/settings.js'

const env = { ...process.env, ...readClaudeEnv() }
const q = query({
  prompt: '只回复两个字：收到',
  options: {
    cwd: process.cwd(),
    env,
    permissionMode: 'bypassPermissions',
    systemPrompt: { type: 'preset', preset: 'claude_code' },
    settingSources: ['user'],
    maxTurns: 1,
  },
})

let saw = 0
for await (const msg of q) {
  saw += 1
  if (msg.type === 'system' && msg.subtype === 'init') {
    console.log('INIT', msg.model, msg.session_id)
  } else if (msg.type === 'assistant') {
    const text = (msg.message?.content ?? [])
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('')
    console.log('ASSISTANT', JSON.stringify(text))
  } else if (msg.type === 'result') {
    console.log('RESULT', msg.subtype, JSON.stringify(msg.result ?? '').slice(0, 200))
  } else {
    console.log('MSG', msg.type, msg.subtype ?? '')
  }
}
console.log('total messages:', saw)
