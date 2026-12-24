import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as pause } from 'node:timers/promises'

const base = 'http://127.0.0.1:8787'
const env = { ...process.env, BASE_URL: base }
const launch = (...args) => spawn(process.execPath, args, { stdio: 'inherit', env })
async function requireSuccess(...args) {
  const [code] = await once(launch(...args), 'exit')
  if (code !== 0) throw new Error(args.join(' ') + ' failed')
}
await requireSuccess('scripts/build.mjs')
const server = launch('scripts/serve.mjs')
try {
  let ready = false
  for (let i = 0; i < 120; i++) {
    await pause(250)
    if (server.exitCode !== null)
      throw new Error('Local server stopped. Check that port 8787 is available.')
    try {
      if ((await fetch(base + '/health')).ok) {
        ready = true
        break
      }
    } catch {}
  }
  if (!ready) throw new Error('Local server did not start within 30 seconds')
  await requireSuccess('--test', 'tests/commerce.test.mjs')
  await requireSuccess('scripts/smoke.mjs')
  await requireSuccess('scripts/contract.mjs')
  await requireSuccess('scripts/matrix.mjs')
  await requireSuccess('scripts/performance.mjs')
} finally {
  server.kill('SIGINT')
}
