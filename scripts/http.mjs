import assert from 'node:assert/strict'
export const base = (process.env.BASE_URL || 'http://127.0.0.1:8787').replace(/\/$/, '')
export async function request(path, token, data, method = data ? 'POST' : 'GET', status = 200) {
  const r = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
  })
  const value = await r.text()
  assert.equal(r.status, status, path + ' ' + r.status + ' ' + value.slice(0, 180))
  return JSON.parse(value)
}
export async function fresh(profile = {}) {
  return (await request('/api/eval/token', null, profile)).token
}
export async function chat(token, message, confirmation_id) {
  const r = await fetch(base + '/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ message, confirmation_id }),
  })
  const payload = await r.text()
  assert.equal(r.status, 200, payload.slice(0, 180))
  const events = payload
    .trim()
    .split(/\r?\n\r?\n/)
    .map((pair) => {
      const [type, v] = pair.split(/\r?\n/)
      return { type: type.slice(7), data: JSON.parse(v.slice(6)) }
    })
  const result = events.at(-1)
  const tools = events
    .filter((e) => e.type === 'tool' && e.data.phase === 'start')
    .map((e) => e.data.name)
  return { ...result.data, tools }
}
