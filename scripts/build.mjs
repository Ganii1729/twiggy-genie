import { build } from 'esbuild'
import { mkdirSync, copyFileSync, existsSync } from 'node:fs'
const common = { bundle: true, minify: true, format: 'esm', target: 'es2022', logLevel: 'info' }
await build({
  ...common,
  entryPoints: ['web/main.tsx'],
  jsx: 'automatic',
  outfile: 'dist/web/app.js.txt',
  define: { 'process.env.NODE_ENV': '"production"' },
})
await build({
  ...common,
  entryPoints: ['src/server.ts'],
  define: { HOSTED_IDENTITY: JSON.stringify(existsSync('.openai/hosting.json')) },
  outfile: 'dist/server/index.js',
  loader: { '.html': 'text', '.css': 'text', '.txt': 'text', '.webp': 'binary', '.woff2': 'binary' },
})
if (existsSync('.openai/hosting.json')) {
  mkdirSync('dist/.openai', { recursive: true })
  copyFileSync('.openai/hosting.json', 'dist/.openai/hosting.json')
}
