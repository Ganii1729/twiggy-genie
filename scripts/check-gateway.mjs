import { once } from 'node:events'
import { spawn } from 'node:child_process'
import assert from 'node:assert/strict'
import { gateway } from './gateway.mjs'

// Exercise the same entry point on a temporary loopback port without a cloud account.
const local = !process.argv.includes('--hosted')
const app = gateway(local).listen(0, '127.0.0.1')
await once(app, 'listening')
const base = 'http://127.0.0.1:' + app.address().port
try {
  const home = await fetch(base)
  assert.equal(home.status, 200)
  assert.match(await home.text(), /Twiggy Genie/)
  const wrongOrigin = await fetch(base + '/mcp', {
    method: 'POST',
    headers: { origin: 'https://example.org' },
  })
  assert.equal(wrongOrigin.status, 403)
  assert.equal((await fetch(base + '/genie/mcp')).status, 404)
  assert.equal((await fetch(base + '/mcp', { method: 'POST' })).status, 401)
  const test = await fetch(base + '/api/eval/token', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ diet: 'veg', budget: 300 }),
  })
  assert.equal(test.status, 200)
  const { token } = await test.json()
  const chat = await fetch(base + '/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
    body: JSON.stringify({ message: 'a dosa under 300' }),
  })
  assert.match(chat.headers.get('content-type'), /text\/event-stream/)
  assert.match(await chat.text(), /event: done/)
  for (const filename of ['smoke', 'contract']) {
    const runner = spawn(process.execPath, ['scripts/' + filename + '.mjs'], {
      stdio: 'inherit',
      env: { ...process.env, BASE_URL: base, MCP_PATH: '/mcp' },
    })
    assert.equal((await once(runner, 'exit'))[0], 0)
  }
  console.log('Root routes passed through loopback with', local ? 'local Worker' : 'hosted Worker')
} finally {
  app.close()
  app.closeAllConnections()
}
