import type { Profile, Basket, activeLimits } from '../src/catalog'
export type { Profile, Basket }
export type Dish = Omit<Basket['items'][number], 'subtotal' | 'quantity'>
export type Order = {
  order_id: string
  status: string
  cart: Basket
  created_at: number
  can_cancel: boolean
  next_update_at: number | null
}
export type Limits = ReturnType<typeof activeLimits>
export type Home = Record<'recommended' | 'fastest' | 'value', Dish[]>
export type User = {
  home: Home
  profile: Profile
  limits: Limits
  email?: string
  cart: Basket
  orders: Order[]
}
export type Kitchen = { id: string; name: string; cuisine: string; rating: number; dishes: Dish[] }
export type Turn = {
  message: string
  text: string
  events: { name: string; args: object; ms?: number; phase: string }[]
  kind?: string
  limits?: Limits
  options?: Dish[]
  order?: Order
  preview?: { confirmation_id: string; expires_at: number; cart: Basket }
}
export const mount =
  location.pathname.startsWith('/genie') || location.hostname.endsWith('.chatgpt.site') ? '/genie' : ''
let token = sessionStorage.getItem('twiggy')
export function session(next?: string) {
  token = next || null
  if (next) sessionStorage.setItem('twiggy', next)
  else sessionStorage.removeItem('twiggy')
}
async function fetchAPI(
  path: string,
  body?: object,
  method = body ? 'POST' : 'GET',
  signal?: AbortSignal
) {
  const r = await fetch(mount + '/api/' + path, {
    method,
    signal,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!r.ok) {
    const e = await r.json<{ message?: string }>().catch(() => ({ message: '' }))
    throw Object.assign(new Error(e.message || 'Unable to connect. Try again.'), { status: r.status })
  }
  return r
}
export async function api(path: string, body?: object, method?: string): Promise<any> {
  return (await fetchAPI(path, body, method)).json()
}
export async function boot(): Promise<User> {
  if (token) {
    try {
      return await api('me?home=1')
    } catch (e) {
      if ((e as { status: number }).status !== 401) throw e
    }
  }
  session()
  const { token: issued, user } = await api('start', {})
  session(issued)
  return user
}
export async function loadMenu(signal: AbortSignal): Promise<Kitchen[]> {
  return (await fetchAPI('explore', undefined, 'GET', signal)).json()
}
export async function events(
  path: string,
  data: object | undefined,
  onEvent: (event: string, data: any) => void,
  signal?: AbortSignal
) {
  const r = await fetchAPI(path, data, undefined, signal)
  const reader = r.body!.getReader(),
    decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const chunks = buffer.split(/\r?\n\r?\n/)
    buffer = chunks.pop()!
    for (const chunk of chunks) {
      const [event, payload] = chunk.split(/\r?\n/)
      if (!event?.startsWith('event: ') || !payload) continue
      const value = JSON.parse(payload.slice(6))
      if (event === 'event: failure') throw new Error(value.message)
      onEvent(event.slice(7), value)
    }
  }
}

export async function checkMCP() {
  const r = await fetch(mount + '/mcp', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  })
  if (!r.ok) throw new Error('MCP connection failed (' + r.status + ').')
  const value = (await r.json()) as { result: { tools: { name: string }[] } }
  return value.result.tools.map((t) => t.name)
}
