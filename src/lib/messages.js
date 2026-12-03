// Shared message/session factories used by the app and the shot fixtures.
export const uid = () =>
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`

export function freshSession(cwd = '') {
  return {
    id: uid(),
    sdkSessionId: null,
    title: '',
    cwd,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    messages: [],
    running: false,
    usage: null,
    model: null,
  }
}

export function textBlock(text, done = true) {
  return { key: uid(), type: 'text', text, done }
}

export function toolBlock(toolId, name, input, result, isError = false) {
  return {
    key: uid(),
    type: 'tool',
    toolId,
    name,
    input,
    inputJson: '',
    status: isError ? 'error' : 'ok',
    result,
    isError,
    done: true,
  }
}
