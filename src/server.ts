import { z } from 'zod'
import { activeLimits, basket, insist, profile, restaurants, search } from './catalog.ts'
import { authenticate, nativeProfile, change, history, issue, throttle, type Env } from './store.ts'
import { Toolbox, explain } from './tools.ts'
import { agent } from './agent.ts'
import { mcp } from './mcp.ts'
import { share, contribute } from './groups.ts'
import { homePicks } from './recommendations.ts'
import { asset } from './assets.ts'

declare const HOSTED_IDENTITY: boolean
const json = (value: unknown, status = 200) =>
  Response.json(value, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...(status === 401 ? { 'WWW-Authenticate': 'Bearer' } : {}),
    },
  })
type Send = (event: string, payload: unknown) => void
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
function stream(job: (send: Send, closed: () => boolean) => Promise<void>) {
  const encoder = new TextEncoder()
  let stopped = false
  const body = new ReadableStream({
    start(controller) {
      const send: Send = (event, data) => {
        if (!stopped)
          controller.enqueue(
            encoder.encode('event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n')
          )
      }
      job(send, () => stopped)
        .catch((e) => {
          const p = explain(e)
          send('failure', { message: p.message, code: p.code })
        })
        .finally(() => {
          if (!stopped) controller.close()
        })
    },
    cancel() {
      stopped = true
    },
  })
  return new Response(body, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    },
  })
}
async function serve(req: Request, env: Env) {
  const url = new URL(req.url),
    // Some hosts reserve the origin-level /mcp for their identity provider.
    // The entire app can also be mounted at /genie, with exactly the same API.
    path = url.pathname.replace(/^\/genie(?=\/|$)/, '') || '/',
    method = req.method
  if (path === '/health') return json({ status: 'ok', restaurants: restaurants.length })
  if (!path.startsWith('/api/') && path !== '/mcp') return asset(path, method)
  const origin = req.headers.get('Origin')
  insist(!origin || origin === url.origin, 'ORIGIN', 'Origin not permitted.', 403)
  insist(Number(req.headers.get('content-length') || 0) <= 32768, 'SIZE', 'Request too large.', 413)
  const db = env.DB
  async function body() {
    insist(
      req.headers.get('content-type')?.includes('application/json'),
      'TYPE',
      'Use application/json.',
      415
    )
    const input = await req.text()
    insist(input.length <= 32768, 'SIZE', 'Request too large.', 413)
    try {
      return JSON.parse(input)
    } catch {
      throw new SyntaxError('Bad JSON')
    }
  }
  if (
    method === 'POST' &&
    ['/api/eval/token', '/api/signup', '/api/login', '/api/start'].includes(path)
  ) {
    await throttle(db, 'issue:' + (req.headers.get('CF-Connecting-IP') || 'local'), 240)
    if (path === '/api/start') {
      // A fresh guest has no orders, saved choices or existing basket to load.
      const p = profile(await body())
      const { token } = await issue(db, 'token', p)
      return json({
        token,
        user: {
          profile: p,
          limits: activeLimits(p, {}),
          email: null,
          cart: basket(p, []),
          orders: [],
          home: homePicks(p, {}),
        },
      })
    }
    return json(await issue(db, path.split('/').pop()!, await body()))
  }
  // The native connector is authenticated by the hosting gateway.
  // Public /genie/mcp and all standalone deployments always require a bearer.
  const siteUser = req.headers.get('oai-authenticated-user-id')
  if (
    HOSTED_IDENTITY &&
    url.hostname.endsWith('.chatgpt.site') &&
    url.pathname === '/mcp' &&
    siteUser &&
    !req.headers.has('Authorization')
  ) {
    return mcp(req, new Toolbox(db, await nativeProfile(db, siteUser)))
  }
  const { user: u, key } = await authenticate(db, req)
  const tools = new Toolbox(db, u)
  if (path === '/mcp' || path === '/api/mcp') return mcp(req, tools)
  if (method === 'GET') {
    if (path === '/api/explore') return json(search(u.profile, {}, false, u.context))
    if (path === '/api/me')
      return json({
        ...(url.searchParams.get('home') === '1' ? { home: homePicks(u.profile, u.context) } : {}),
        profile: u.profile,
        limits: activeLimits(u.profile, u.context),
        email: u.email,
        cart: basket(u.profile, u.cart),
        orders: await history(db, u),
      })
    if (path === '/api/orders') return json(await history(db, u))
    if (path === '/api/cart') return json(await tools.call('view_cart', {}))
    if (path === '/api/restaurants' || /^\/api\/restaurants\/R\d{3}\/menu$/.test(path)) {
      const params: Record<string, unknown> = {}
      for (const [k, v] of url.searchParams) {
        params[k] = [
          'min_rating',
          'max_price',
          'min_spice',
          'max_spice',
          'max_eta',
          'max_eta_minutes',
          'limit',
        ].includes(k)
          ? Number(v)
          : ['veg', 'jain_friendly'].includes(k)
            ? v === 'true'
            : k === 'exclude_allergens'
              ? v.split(',')
              : v
      }
      return path === '/api/restaurants'
        ? json(await tools.call('search_restaurants', params))
        : json(await tools.call('get_menu', { ...params, restaurant_id: path.split('/')[3] }))
    }
    if (path.startsWith('/api/orders/')) {
      const order_id = path.split('/')[3]
      if (!path.endsWith('/events')) return json(await tools.call('track_order', { order_id }))
      return stream(async (send, closed) => {
        let previous = ''
        while (!closed()) {
          const order = await tools.call('track_order', { order_id })
          if (order.status !== previous) {
            send('status', order)
            previous = order.status
          }
          if (!order.next_update_at) return
          await sleep(Math.max(100, Math.min(4000, order.next_update_at - Date.now() + 40)))
        }
      })
    }
  }
  if (path === '/api/profile' && method === 'PUT') {
    const p = profile(await body())
    await change(db, u, { profile: p, cart: [], context: {}, quote: null })
    return json(p)
  }
  if (method === 'POST') {
    if (path === '/api/share') return json(await share(db, u))
    if (path === '/api/share/end') return json(await share(db, u, true))
    if (path === '/api/group') return json(await contribute(db, u, await body()))
    if (path === '/api/logout') {
      await db.prepare('DELETE FROM sessions WHERE digest=?').bind(key).run()
      return json({ ok: true })
    }
    if (path === '/api/chat/new') {
      // Discard numbered answers and old approvals. Keep limits while their cart still exists.
      const { suggestions, ...limits } = u.context
      await change(db, u, { context: u.cart.length ? limits : {}, quote: null })
      return json({ ok: true })
    }
    if (path === '/api/chat') {
      const { message, confirmation_id } = z
        .object({
          message: z.string().trim().min(1).max(600),
          confirmation_id: z.string().max(100).optional(),
        })
        .parse(await body())
      return stream(async (send, closed) => {
        const chat = new Toolbox(db, u, 'chat', (e) => send('tool', e))
        const result = await agent(chat, message, confirmation_id)
        const words = result.text.match(/\S+\s*/g) ?? []
        for (let i = 0; i < words.length && !closed(); i += 3) {
          send('text', words.slice(i, i + 3).join(''))
          await sleep(27)
        }
        send('done', {
          ...result,
          cart: basket(u.profile, u.cart),
          limits: activeLimits(u.profile, u.context),
        })
      })
    }
    if (path === '/api/cart') return json(await tools.call('add_to_cart', await body()))
    if (path === '/api/orders/preview') return json(await tools.call('preview_order', {}))
    if (path === '/api/orders') return json(await tools.call('place_order', await body()))
    if (/^\/api\/orders\/[^/]+\/cancel$/.test(path))
      return json(await tools.call('cancel_order', { order_id: path.split('/')[3] }))
  }
  return json({ message: 'Unknown route.' }, 404)
}
export default {
  async fetch(req: Request, env: Env) {
    try {
      return await serve(req, env)
    } catch (err) {
      if (err instanceof SyntaxError) return json({ message: 'Invalid JSON.' }, 400)
      const p = explain(err)
      if (p.status === 500)
        console.error('Unexpected request failure', err instanceof Error ? err.name : 'unknown')
      return json({ code: p.code, message: p.message }, p.status)
    }
  },
}
