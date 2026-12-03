export const PERMISSION_MODES = [
  {
    value: 'default',
    label: '手动',
    english: 'Manual',
    description: '编辑和大多数命令前都会询问',
    icon: 'hand',
  },
  {
    value: 'acceptEdits',
    label: '自动编辑',
    english: 'Edit automatically',
    description: '自动编辑 / 删除项目文件，不再询问',
    icon: 'code',
  },
  {
    value: 'plan',
    label: '计划',
    english: 'Plan',
    description: '先探索代码并给出计划，不改文件',
    icon: 'map',
  },
  {
    value: 'auto',
    label: '自动',
    english: 'Auto',
    description: '自动判断低风险操作，其余询问',
    icon: 'zap',
  },
]

export const MODE_LABELS = Object.fromEntries(
  PERMISSION_MODES.map((mode) => [mode.value, mode.label]),
)

export function nextMode(value) {
  const index = PERMISSION_MODES.findIndex((mode) => mode.value === value)
  return PERMISSION_MODES[(index + 1) % PERMISSION_MODES.length].value
}
