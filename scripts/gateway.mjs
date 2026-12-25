// Optional public entry point for hosts where the application owns the root routes.
// A fixed upstream keeps the UI, API and MCP on one database. No cookies or identity headers.
import { createServer } from 'node:http'
import { pipeline } from 'node:stream/promises'
import { pathToFileURL } from 'node:url'

const backend = 'https://twiggy-genie-tiffin.hihellohi6691.chatgpt.site/genie'
const allowed =
  /^\/(?:mcp|health|app\.js|style\.css|hero\.webp|dm\.woff2|dishes\/[a-z0-9-]+\.webp|api\/[a-zA-Z0-9/_-]+)?$/
const requestHeaders = [
  'authorization',
  'content-type',
  'accept',
  'mcp-protocol-version',
  'last-event-id',
]
const responseHeaders = [
  'content-type',
  'cache-control',
  'content-security-policy',
  'x-content-type-options',
  'referrer-policy',
  'www-authenticate',
  'allow',
  'retry-after',
]
export function gateway(local = false) {
  const origin = local ? 'http://127.0.0.1:8787/genie' : backend
  return createServer(async (req, res) => {
    function fail(status, message) {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify({ message }))
    }
    const controller = new AbortController()
    res.on('close', () => controller.abort())
    try {
      const path = req.url.split('?')[0]
      if (!allowed.test(path)) return fail(404, 'Unknown route.')
      if (!['GET', 'HEAD', 'POST', 'PUT'].includes(req.method)) return fail(405, 'Method not allowed.')
      const expected = (local ? 'http://' : 'https://') + req.headers.host
      if (req.headers.origin && req.headers.origin !== expected)
        return fail(403, 'Origin not permitted.')
      const headers = new Headers()
      for (const key of requestHeaders) if (req.headers[key]) headers.set(key, req.headers[key])
      let body
      if (req.method === 'POST' || req.method === 'PUT') {
        const parts = []
        let size = 0
        for await (const part of req) {
          size += part.length
          if (size > 32768) return fail(413, 'Request too large.')
          parts.push(part)
        }
        body = Buffer.concat(parts)
      }
      const reply = await fetch(origin + req.url, {
        headers,
        method: req.method,
        body,
        redirect: 'error',
        signal: controller.signal,
      })
      for (const key of responseHeaders)
        if (reply.headers.has(key)) res.setHeader(key, reply.headers.get(key))
      res.writeHead(reply.status)
      if (reply.body) await pipeline(reply.body, res)
      else res.end()
    } catch {
      if (res.headersSent || controller.signal.aborted) res.destroy()
      else fail(502, 'Twiggy is unavailable. Please review your cart before trying again.')
    }
  })
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  gateway().listen(Number(process.env.PORT || 3000), '0.0.0.0')
