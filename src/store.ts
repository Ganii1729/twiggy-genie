import { z } from 'zod'
import {
  basket,
  checkRequest,
  insist,
  profile,
  type Basket,
  type Filters,
  type Line,
  type Profile,
} from './catalog.ts'
export type Quote = {
  confirmation_id: string
  expires_at: number
  step: 1 | 2
  total: number
  source: 'chat' | 'tool'
}
export type State = {
  id: string
  email: string | null
  revision: number
  profile: Profile
  cart: Line[]
  quote: Quote | null
  context: Filters & { suggestions?: { ids: string[]; quantity: number } }
}
export type Env = { DB: D1Database }
export type Row = {
  id: string
  email: string | null
  revision: number
  profile: string
  cart: string
  quote: string | null
  context: string
}
export const random = () => crypto.randomUUID().replaceAll('-', '')
const bytes = new TextEncoder()
const hex = (b: ArrayBuffer) =>
  Array.from(new Uint8Array(b), (v) => v.toString(16).padStart(2, '0')).join('')
export async function digest(s: string) {
  return hex(await crypto.subtle.digest('SHA-256', bytes.encode(s)))
}
async function verifier(password: string, salt: string) {
  const key = await crypto.subtle.importKey('raw', bytes.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ])
  return hex(
    await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', iterations: 100000, salt: bytes.encode(salt) },
      key,
      256
    )
  )
}
function same(a: string, b: string) {
  let v = a.length ^ b.length
  for (let i = 0; i < a.length; i++) v |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return v === 0
}
export async function throttle(db: D1Database, key: string, limit: number) {
  const now = Date.now()
  const hit = await db
    .prepare(
      'INSERT INTO limits(key,count,expires) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN expires<=? THEN 1 ELSE count+1 END,expires=CASE WHEN expires<=? THEN ? ELSE expires END RETURNING count'
    )
    .bind(await digest(key), now + 60000, now, now, now + 60000)
    .first<{ count: number }>()
  insist(hit && hit.count <= limit, 'RATE_LIMIT', 'Please try again in a minute.', 429)
}
const credentials = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(10).max(128),
  profile: z.unknown().optional(),
})
export async function issue(db: D1Database, mode: string, input: unknown) {
  let owner = random()
  const guest = mode === 'token'
  const auth = guest ? null : credentials.parse(input)
  if (auth && mode === 'login') {
    await throttle(db, 'login:' + auth.email, 10)
    const row = await db
      .prepare('SELECT id,salt,verifier FROM users WHERE email=?')
      .bind(auth.email)
      .first<{ id: string; salt: string; verifier: string }>()
    const check = await verifier(auth.password, row?.salt ?? random())
    insist(row && same(check, row.verifier), 'LOGIN', 'Email or password is incorrect.', 401)
    owner = row.id
  } else {
    const salt = auth ? random() : null
    const p = profile(guest ? input : (auth?.profile ?? {}))
    const inserted = await db
      .prepare('INSERT OR IGNORE INTO users(id,email,salt,verifier,profile,created) VALUES(?,?,?,?,?,?)')
      .bind(
        owner,
        auth?.email ?? null,
        salt,
        auth ? await verifier(auth.password, salt!) : null,
        JSON.stringify(p),
        Date.now()
      )
      .run()
    insist(
      inserted.meta.changes === 1,
      'ACCOUNT',
      'That email is already registered. Try signing in.',
      409
    )
  }
  const token = random() + random()
  await db
    .prepare('INSERT INTO sessions(digest,owner,expires) VALUES(?,?,?)')
    .bind(await digest(token), owner, Date.now() + 86400000 * (guest ? 1 : 7))
    .run()
  return { token }
}
export async function authenticate(db: D1Database, req: Request) {
  const token = req.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/i)?.[1]
  insist(token, 'AUTH', 'A bearer token is required.', 401)
  const key = await digest(token)
  const row = await db
    .prepare(
      'SELECT u.id,email,revision,profile,cart,quote,context FROM users u JOIN sessions s ON u.id=s.owner WHERE s.digest=? AND s.expires>?'
    )
    .bind(key, Date.now())
    .first<Row>()
  insist(row, 'AUTH', 'Please sign in again.', 401)
  return { user: decode(row), key }
}
export function decode(row: Row): State {
  return {
    ...row,
    profile: JSON.parse(row.profile),
    cart: JSON.parse(row.cart),
    quote: row.quote ? JSON.parse(row.quote) : null,
    context: JSON.parse(row.context),
  }
}
// Optimistic locking includes preview creation, so racing edits cannot restore old confirmations.
export async function change(
  db: D1Database,
  u: State,
  patch: Partial<Pick<State, 'cart' | 'profile' | 'quote' | 'context'>>
) {
  const next = { ...u, ...patch, revision: u.revision + 1 }
  const saved = await db
    .prepare(
      'UPDATE users SET profile=?,cart=?,quote=?,context=?,share=CASE WHEN ? THEN NULL ELSE share END,revision=revision+1 WHERE id=? AND revision=?'
    )
    .bind(
      JSON.stringify(next.profile),
      JSON.stringify(next.cart),
      next.quote ? JSON.stringify(next.quote) : null,
      JSON.stringify(next.context),
      Number(!next.cart.length || !!next.quote),
      u.id,
      u.revision
    )
    .run()
  insist(saved.meta.changes === 1, 'STALE', 'Your cart changed. Review it again.', 409)
  Object.assign(u, next)
}
export const phases = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const
export const times = [0, 10000, 25000, 50000, 80000]
type OrderRow = { id: string; snapshot: string; created: number; cancelled: number | null }
export function status(row: OrderRow, now = Date.now()) {
  const elapsed = now - row.created
  const index = times.reduce((i, t, j) => (elapsed >= t ? j : i), 0)
  const status = row.cancelled !== null ? 'CANCELLED' : phases[index]
  return {
    order_id: row.id,
    created_at: row.created,
    status,
    cart: JSON.parse(row.snapshot) as Basket,
    can_cancel: !row.cancelled && index < 2,
    next_update_at: row.cancelled || index === 4 ? null : row.created + times[index + 1],
  }
}
export async function history(db: D1Database, u: State) {
  const rows = await db
    .prepare(
      'SELECT id,snapshot,created,cancelled FROM orders WHERE owner=? ORDER BY created DESC LIMIT 30'
    )
    .bind(u.id)
    .all<OrderRow>()
  return rows.results.map((row) => status(row))
}
export async function lookup(db: D1Database, u: State, id: string, cancel = false) {
  if (cancel) {
    const res = await db
      .prepare(
        'UPDATE orders SET cancelled=? WHERE id=? AND owner=? AND cancelled IS NULL AND created>?'
      )
      .bind(Date.now(), id, u.id, Date.now() - times[2])
      .run()
    insist(res.meta.changes === 1, 'CANCEL', 'Order unavailable or past the cancellation window.', 409)
  }
  const row = await db
    .prepare('SELECT id,snapshot,created,cancelled FROM orders WHERE id=? AND owner=?')
    .bind(id, u.id)
    .first<OrderRow>()
  insist(row, 'ORDER', 'Order not found.', 404)
  return status(row)
}
export async function preview(db: D1Database, u: State, source: Quote['source'], step: 1 | 2 = 1) {
  const cart = basket(u.profile, u.cart)
  insist(cart.items.length, 'EMPTY', 'Your cart is empty.')
  checkRequest(cart, u.profile, u.context)
  const quote = {
    confirmation_id: random(),
    expires_at: Date.now() + 180000,
    step,
    total: cart.total,
    source,
  }
  await change(db, u, { quote })
  return { cart, ...quote, requires_confirmation: true }
}
export async function checkout(db: D1Database, u: State, id: string, source: Quote['source']) {
  const q = u.quote
  insist(
    q && q.confirmation_id === id && q.expires_at > Date.now() && q.source === source,
    'CONFIRMATION',
    'Preview the cart again. Confirmation is missing, stale or expired.',
    409
  )
  const cart = basket(u.profile, u.cart)
  insist(
    cart.items.length && !cart.over_budget && cart.total === q.total,
    'TOTAL',
    'The price changed. Review the cart again.'
  )
  checkRequest(cart, u.profile, u.context)
  if (cart.requires_double_confirmation && q.step === 1) {
    const again = await preview(db, u, source, 2)
    return {
      ...again,
      placed: false as const,
      message: 'Over ₹2,000. Ask for a second explicit yes and use the new confirmation ID.',
    }
  }
  const order = {
    id: 'TG-' + random().slice(0, 16),
    snapshot: JSON.stringify(cart),
    created: Date.now(),
    cancelled: null,
  }
  // D1 batch is transactional. The insert wins only while the exact quote is current.
  const result = await db.batch([
    db
      .prepare(
        `INSERT INTO orders(id,owner,snapshot,created)
 SELECT ?,id,?,? FROM users WHERE id=? AND revision=? AND json_extract(quote,'$.confirmation_id')=?
 AND json_extract(quote,'$.expires_at')>unixepoch('subsec')*1000`
      )
      .bind(order.id, order.snapshot, order.created, u.id, u.revision, id),
    db
      .prepare(
        "UPDATE users SET cart='[]',quote=NULL,context='{}',revision=revision+1 WHERE id=? AND revision=? AND EXISTS(SELECT 1 FROM orders WHERE id=? AND owner=?)"
      )
      .bind(u.id, u.revision, order.id, u.id),
  ])
  insist(
    result[0].meta.changes === 1 && result[1].meta.changes === 1,
    'CONFIRMATION',
    'Confirmation expired or already used.',
    409
  )
  Object.assign(u, { revision: u.revision + 1, cart: [], quote: null, context: {} })
  return { ...status(order), placed: true as const }
}

// Native host sessions are separate from all bearer-owned accounts.
// Called only by a hosted build behind the platform's signed-in MCP route.
export async function nativeProfile(db: D1Database, siteUser: string) {
  const id = 'host-' + (await digest(siteUser))
  const select = db
    .prepare('SELECT id,email,revision,profile,cart,quote,context FROM users WHERE id=?')
    .bind(id)
  let row = await select.first<Row>()
  if (!row) {
    await db
      .prepare('INSERT OR IGNORE INTO users(id,profile,created) VALUES(?,?,?)')
      .bind(id, JSON.stringify(profile({})), Date.now())
      .run()
    row = await select.first<Row>()
  }
  insist(row, 'AUTH', 'Could not open user account.', 401)
  return decode(row)
}
