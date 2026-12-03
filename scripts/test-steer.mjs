import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { AgentRunner } from '../electron/agent.js'
import { readClaudeEnv } from '../electron/settings.js'

const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'holo-steer-'))
const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'holo-steer-cwd-'))
const env = {
  ...process.env,
  ...readClaudeEnv(),
  CLAUDE_CONFIG_DIR: configDir,
}
const events = []
const runner = new AgentRunner((event) => {
  events.push(event)
  if (event.kind === 'permission') {
    console.log('PERMISSION', event.toolName)
    runner.respondPermission(event.id, 'allow-session')
  }
  if (event.kind === 'init') console.log('INIT', event.sessionId)
  if (event.kind === 'status') console.log('STATUS', event.running)
  if (event.kind === 'block_start') console.log('BLOCK', event.blockType, event.toolName || '')
  if (event.kind === 'block_delta' && event.text) {
    process.stdout.write(event.thinking ? '' : event.text)
  }
  if (event.kind === 'result') {
    console.log('\nRESULT', event.subtype, 'isError=', event.isError)
  }
  if (event.kind === 'error') console.log('ERROR', event.message)
  if (event.kind === 'notice') console.log('NOTICE', event.text)
})

const prompt =
  '请先用 PowerShell 执行 Start-Sleep -Seconds 5，然后只回复 DONE。不要做其他事。'
const steer =
  '另外，完成前请顺便告诉我：你刚才在等什么？只回一句。'

console.log('SEND')
await runner.send({
  prompt,
  cwd,
  permissionMode: 'default',
  settingSources: [],
  env,
})

await new Promise((resolve) => setTimeout(resolve, 1800))
console.log('\nSTEER')
runner.steer(steer)

await new Promise((resolve) => setTimeout(resolve, 20000))
console.log('\nRUNNING', runner.running, 'PENDING', runner.pendingTurns)
console.log('EVENT KINDS', events.map((e) => e.kind).join(','))
runner.interrupt()
await new Promise((resolve) => setTimeout(resolve, 1500))
fs.rmSync(configDir, { recursive: true, force: true })
fs.rmSync(cwd, { recursive: true, force: true })
process.exit(0)
