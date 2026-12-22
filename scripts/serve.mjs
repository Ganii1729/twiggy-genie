import { Miniflare } from 'miniflare'
import { readFileSync, readdirSync } from 'node:fs'
const mf = new Miniflare({
  workers: [
    {
      name: 'genie',
      modules: true,
      scriptPath: 'dist/server/index.js',
      d1Databases: ['DB'],
      compatibilityDate: '2026-06-01',
    },
  ],
  port: 8787,
  host: '127.0.0.1',
})
const db = await mf.getD1Database('DB', 'genie')
for (const file of readdirSync('drizzle')
  .filter((n) => n.endsWith('.sql'))
  .sort()) {
  for (const q of readFileSync('drizzle/' + file, 'utf8').split('--> statement-breakpoint'))
    if (q.trim()) await db.prepare(q).run()
}
console.log('Twiggy Genie · fresh local D1 database · ' + String(await mf.ready))
process.on('SIGINT', async () => {
  await mf.dispose()
  process.exit()
})
