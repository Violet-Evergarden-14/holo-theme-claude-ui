// Verifies two things the UI relies on: multi-turn resume and interrupt.
import { AgentRunner } from '../electron/agent.js'

let capture = ''
let runner = null

async function turn(prompt) {
  capture = ''
  await runner.send({ prompt, cwd: process.cwd() })
  return capture.trim()
}

runner = new AgentRunner((event) => {
  if (event.kind === 'permission') runner.respondPermission(event.id, 'allow')
  if (event.kind === 'block_delta' && !event.thinking) capture += event.text
  if (event.kind === 'error') console.error('[error]', event.message)
})

const first = await turn('记住这个数字：4271。只回复“记住了”。')
console.log('FIRST:', first)
console.log('sdk session:', runner.sessionId)
const second = await turn('我刚才让你记住的数字是多少？只回答数字。')
console.log('SECOND:', second)
console.log('resume carried the number:', second.includes('4271'))

let interrupting = null
interrupting = new AgentRunner((event) => {
  if (event.kind === 'permission') interrupting.respondPermission(event.id, 'allow')
  if (event.kind === 'error') console.error('[interrupt error]', event.message)
})
setTimeout(() => {
  console.log('interrupting...')
  interrupting.interrupt()
}, 1200)
await interrupting.send({
  prompt: '写一篇 3000 字的散文，主题是麦田与狼。',
  cwd: process.cwd(),
})
console.log('after interrupt running =', interrupting.running)
