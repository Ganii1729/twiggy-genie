// Compare the original three-request guest flow with the new start endpoint.
// Count uncompressed response body bytes, never tokens, headers, static assets or images.
import assert from 'node:assert/strict'
import { base } from './http.mjs'

const defaults = { diet: 'veg', city: 'Bengaluru', budget: 500, allergens: [] }
async function measure(legacy) {
  let bytes = 0,
    calls = 0
  const started = performance.now()
  async function get(path, token) {
    calls++
    const res = await fetch(base + path, {
      method: token ? 'GET' : 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: token ? undefined : JSON.stringify(defaults),
    })
    assert.equal(res.status, 200, path)
    const raw = await res.text()
    bytes += Buffer.byteLength(raw)
    return JSON.parse(raw)
  }
  if (legacy) {
    const { token } = await get('/api/eval/token')
    const me = await get('/api/me', token)
    const menu = await get('/api/explore', token)
    assert.equal(me.profile.city, defaults.city)
    assert(menu.length > 0)
  } else {
    const { user } = await get('/api/start')
    assert.equal(user.profile.city, defaults.city)
    assert(user.home.recommended.length > 0)
  }
  return { calls, bytes, elapsed_ms: Math.round(performance.now() - started) }
}
const previous = await measure(true)
const current = await measure(false)
console.log({
  previous,
  current,
  percent_smaller: Number((100 - (100 * current.bytes) / previous.bytes).toFixed(1)),
})
assert.equal(current.calls, 1)
assert(current.bytes < previous.bytes)
