// End-to-end normalisation test for the Electron-side AgentRunner.
// It exercises streaming text, a tool call, the permission round-trip,
// the tool result, and the final result message.
import { AgentRunner } from '../electron/agent.js'

const runner = new AgentRunner((event) => {
  switch (event.kind) {
    case 'permission':
      console.log('\n[permission]', event.toolName, JSON.stringify(event.input))
      runner.respondPermission(event.id, 'allow')
      break
    case 'block_start':
      console.log('\n[block]', event.blockType, event.toolName || '')
      break
    case 'block_delta':
      if (event.thinking) process.stderr.write(event.text)
      else process.stdout.write(event.text)
      break
    case 'tool_result':
      console.log('\n[result]', String(event.content).slice(0, 160).replace(/\n/g, ' '))
      break
    case 'result':
      console.log('\n[final]', event.subtype, event.usage)
      break
    case 'error':
      console.error('\n[error]', event.message)
      break
    case 'status':
      console.log('\n[status] running =', event.running)
      break
    default:
      console.log('\n[' + event.kind + ']')
  }
})

await runner.send({
  prompt: '用 Read 工具读取当前目录 package.json 的 name 字段，只回答值。',
  cwd: process.cwd(),
})
