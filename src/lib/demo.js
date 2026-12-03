// Fixtures used only by screenshot/dev mode. Keeping them out of App.jsx
// makes the live app's data flow easier to follow.
import { uid, textBlock, toolBlock } from './messages.js'

export function demoSession(withWorkflow = false) {
  const base = {
    id: 'demo-session',
    sdkSessionId: null,
    title: '把侧栏会话按日期分组',
    cwd: 'D:/HoloDemo',
    createdAt: Date.now() - 60000,
    updatedAt: Date.now(),
    running: false,
    usage: { input_tokens: 12840, output_tokens: 2311 },
    model: 'DeepSeek-V4.1-Flash-1017',
    messages: [
      {
        id: uid(),
        role: 'user',
        ts: Date.now() - 50000,
        blocks: [
          textBlock(
            '把会话存储改成按日期分组，并给侧栏的会话行加一个删除入口。',
          ),
        ],
      },
      {
        id: uid(),
        role: 'assistant',
        ts: Date.now() - 49000,
        streaming: false,
        blocks: [
          ...(withWorkflow
            ? [
                toolBlock(
                  'demo-plan-1',
                  'TodoWrite',
                  {
                    todos: [
                      { content: '检查现有实现', status: 'in_progress', activeForm: '正在检查现有实现' },
                      { content: '改写会话分组', status: 'pending' },
                      { content: '验证侧栏交互', status: 'pending' },
                    ],
                  },
                  '计划已更新',
                ),
              ]
            : []),
          textBlock('我先看一下现在的会话存储实现。'),
          toolBlock(
            'demo-read',
            'Read',
            { file_path: 'D:/HoloDemo/src/main.js' },
            "function listSessions() {\n  const out = []\n  for (const name of fs.readdirSync(sessionsDir())) {\n    const session = readSession(name.slice(0, -5))\n    if (session) out.push({ id: session.id, title: session.title, updatedAt: session.updatedAt })\n  }\n  out.sort((a, b) => b.updatedAt - a.updatedAt)\n  return out\n}",
          ),
          textBlock(
            '`listSessions()` 现在返回的是平铺数组，侧栏只能按时间倒序排。我把它改成分组结构，并补上删除入口。',
          ),
          ...(withWorkflow
            ? [
                toolBlock(
                  'demo-plan-2',
                  'TodoWrite',
                  {
                    todos: [
                      { content: '检查现有实现', status: 'completed' },
                      { content: '改写会话分组', status: 'in_progress', activeForm: '正在改写会话分组' },
                      { content: '验证侧栏交互', status: 'pending' },
                    ],
                  },
                  '计划已更新',
                ),
              ]
            : []),
          toolBlock(
            'demo-edit',
            'Edit',
            {
              file_path: 'D:/HoloDemo/src/sidebar.js',
              old_string:
                'const groups = [{ label: "全部", rows: sessions }]',
              new_string:
                'const groups = groupSessions(sessions) // 今天 / 昨天 / 最近 7 天 / 更早',
            },
            'The file D:/HoloDemo/src/sidebar.js has been updated.',
          ),
          textBlock(
            '改好了。\n\n- 会话按 **今天 / 昨天 / 最近 7 天 / 更早** 分组\n- 悬停会话行时显示删除按钮，删除前会确认\n- 空列表时给一句引导文案\n\n```jsx\nconst groups = groupSessions(sessions)\n```\n\n要不要顺手把 `Ctrl+N` 新建会话也接上？',
          ),
        ],
      },
      ...(withWorkflow
        ? [
            {
              id: uid(),
              role: 'assistant',
              ts: Date.now() - 20000,
              streaming: false,
              blocks: [
                toolBlock(
                  'demo-plan-3',
                  'TodoWrite',
                  {
                    todos: [
                      { content: '检查现有实现', status: 'completed' },
                      { content: '改写会话分组', status: 'completed' },
                      { content: '验证侧栏交互', status: 'in_progress', activeForm: '正在验证侧栏交互' },
                    ],
                  },
                  '计划已更新',
                ),
                textBlock('分组结构确定后，我再开一个工作流并行验证三个方向。'),
                toolBlock(
                  'demo-workflow',
                  'Workflow',
                  {
                    script: 'scan → group → verify',
                    description: '并行调研并验证会话分组方案',
                  },
                  '',
                ),
                toolBlock(
                  'demo-plan-4',
                  'TodoWrite',
                  {
                    todos: [
                      { content: '检查现有实现', status: 'completed' },
                      { content: '改写会话分组', status: 'completed' },
                      { content: '验证侧栏交互', status: 'completed' },
                    ],
                  },
                  '计划完成',
                ),
              ],
            },
          ]
        : []),
    ],
  }
  return base
}

