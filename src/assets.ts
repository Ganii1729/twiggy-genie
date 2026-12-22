import html from '../web/index.html'
import script from '../dist/web/app.js.txt'
import style from '../web/style.css'
import food from '../web/food.webp'
import font from '../node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2'
const files: Record<string, [BodyInit, string]> = {
  '/': [html, 'text/html; charset=utf-8'],
  '/app.js': [script, 'text/javascript; charset=utf-8'],
  '/style.css': [style, 'text/css; charset=utf-8'],
  '/food.webp': [food, 'image/webp'],
  '/dm.woff2': [font, 'font/woff2'],
}
export function asset(path: string, method: string) {
  if (!Object.hasOwn(files, path) || !['GET', 'HEAD'].includes(method))
    return new Response('Not found', { status: 404 })
  const [data, type] = files[path]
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
