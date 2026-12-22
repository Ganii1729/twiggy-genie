import html from '../web/index.html'
import script from '../dist/web/app.js.txt'
import style from '../web/style.css'
import hero from '../web/hero.webp'
import font from '../node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2'

type Asset = [BodyInit, string]
const files: Record<string, Asset> = {
  '/': [html, 'text/html; charset=utf-8'],
  '/app.js': [script, 'text/javascript; charset=utf-8'],
  '/style.css': [style, 'text/css; charset=utf-8'],
  '/hero.webp': [hero, 'image/webp'],
  '/dm.woff2': [font, 'font/woff2'],
}

async function findAsset(path: string): Promise<Asset | undefined> {
  if (Object.hasOwn(files, path)) return files[path]
  const key = /^\/dishes\/([a-z0-9-]+)\.webp$/.exec(path)?.[1]
  if (!key) return
  // esbuild bundles this fixed directory. Only the requested image is decoded.
  try {
    const photo = await import(`../dist/web/dishes/${key}.webp`)
    return [photo.default, 'image/webp']
  } catch {
    return undefined
  }
}

export async function asset(path: string, method: string) {
  const file = ['GET', 'HEAD'].includes(method) ? await findAsset(path) : undefined
  if (!file) return new Response('Not found', { status: 404 })
  const [data, type] = file
  return new Response(method === 'HEAD' ? null : data, {
    headers: {
      'Content-Type': type,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy':
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; object-src 'none'; form-action 'self'",
      'Cache-Control':
        type.startsWith('image') || type.startsWith('font') ? 'public, max-age=86400' : 'no-cache',
    },
  })
}
