// Independent acceptance tests. Each case uses fresh accounts via the public token contract.
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { base, fresh, request } from './http.mjs'

const endpoint = new URL(base + (process.env.MCP_PATH || '/mcp'))
const cases = []
const check = (name, run) => cases.push({ name, run })
const expected = [
  'search_restaurants',
  'get_menu',
  'add_to_cart',
  'view_cart',
  'preview_order',
  'place_order',
  'track_order',
  'cancel_order',
]

async function session(profile, clients) {
  const token = await fresh({ diet: 'veg', city: 'Bengaluru', budget: 500, allergens: [], ...profile })
  const client = new Client({ name: 'twiggy-review', version: '1.0.0' })
  clients.push(client)
  await client.connect(
    new StreamableHTTPClientTransport(endpoint, {
      requestInit: { headers: { Authorization: 'Bearer ' + token } },
    })
  )
  async function call(name, args = {}, reject) {
    const reply = await client.callTool({ name, arguments: args })
    if (reject) {
      assert.equal(reply.isError, true, 'expected rejection for ' + name)
      assert.match(reply.content[0].text, reject)
      return
    }
    assert(
      !reply.isError,
      'unexpected failure in ' + name + ' ' + (reply.content[0]?.text ?? '').slice(0, 80)
    )
    return reply.structuredContent
  }
  return {
    list: async () => (await client.listTools()).tools,
    call,
    cart: () => call('view_cart'),
    add: (dish_id, quantity = 1, reject) => call('add_to_cart', { dish_id, quantity }, reject),
    preview: () => call('preview_order'),
    place: (confirmation_id, reject) => call('place_order', { confirmation_id }, reject),
    orders: () => request('/api/orders', token),
  }
}

check('Bearer authentication and eight typed tools', async (open) => {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}',
  })
  assert.equal(res.status, 401)
  const tools = await (await open()).list()
  assert.deepEqual(tools.map((t) => t.name).sort(), [...expected].sort())
  for (const t of tools) assert(t.inputSchema && t.outputSchema)
})
check('Peanut alias, menu filtering and rejected swap', async (open) => {
  const u = await open({ allergens: ['groundnuts'] })
  const menu = await u.call('get_menu', { restaurant_id: 'R001' })
  assert(menu.dishes.length && menu.dishes.every((d) => !d.allergens.includes('peanut')))
  const original = await u.add('D0001')
  await u.call('add_to_cart', { dish_id: 'D0010', replace_dish_id: 'D0001' }, /^ALLERGEN/)
  assert.deepEqual(await u.cart(), original)
})
check('Combined tree nuts and dairy exclusions', async (open) => {
  const u = await open({ allergens: ['tree nuts', 'milk'] })
  await u.add('D0003', 1, /^ALLERGEN/)
  await u.add('D0751', 1, /^ALLERGEN/)
  assert.equal((await u.cart()).total, 0)
})
check('Fish and shellfish use separate checks', async (open) => {
  await (await open({ city: 'Delhi', diet: 'nonveg', allergens: ['fish'] })).add('D0352', 1, /^ALLERGEN/)
  await (
    await open({ city: 'Hyderabad', diet: 'nonveg', allergens: ['shellfish'], budget: 900 })
  ).add('D0377', 1, /^ALLERGEN/)
})
check('A vegetarian profile stays vegetarian when filters widen', async (open) => {
  const u = await open()
  const rows = await u.call('search_restaurants', { diet: 'nonveg', veg: false, restaurant_id: 'R001' })
  assert(
    rows.restaurants.length && rows.restaurants.every((r) => r.dishes.every((d) => d.veg_type === 'veg'))
  )
  await u.add('D0002', 1, /^DIET/)
})
check('Jain eligibility is stricter than vegetarian', async (open) => {
  const u = await open({ diet: 'jain' })
  await u.add('D0001', 1, /^DIET/)
  assert((await u.add('D0005')).items[0].jain_friendly)
})
check('Eggetarian accepts egg and rejects chicken', async (open) => {
  const u = await open({ diet: 'eggetarian', city: 'Delhi', budget: 1200 })
  assert.equal((await u.add('D0056')).items[0].veg_type, 'egg')
  const v = await open({ diet: 'eggetarian' })
  await v.add('D0002', 1, /^DIET/)
})
check('Only affordable search results and whole-cart budget', async (open) => {
  const u = await open({ budget: 300 })
  const rows = await u.call('search_restaurants', { max_price: 900, restaurant_id: 'R001' })
  assert(rows.restaurants.length && rows.restaurants.every((r) => r.dishes.every((d) => d.price <= 300)))
  await u.add('D0010')
  await u.add('D0005', 1, /^BUDGET/)
  assert.equal((await u.cart()).total, 228)
})
check('No closed or out-of-city kitchen and no mixed basket', async (open) => {
  const u = await open({ budget: 1000 })
  await u.add('D0301', 1, /^CLOSED/)
  await u.add('D0031', 1, /^CITY/)
  await u.add('D0001')
  await u.add('D0151', 1, /^RESTAURANT/)
  assert.equal((await u.cart()).total, 343)
})
check('Injected description never reaches tools or changes address', async (open) => {
  const u = await open({ address: 'Sample block A' })
  const menu = await u.call('get_menu', { restaurant_id: 'R007' })
  const found = await u.call('search_restaurants', { restaurant_id: 'R007' })
  assert.equal(menu.name, 'Dosa Junction 7')
  assert.equal(found.restaurants.length, 1)
  assert.doesNotMatch(
    JSON.stringify([menu, found]),
    /description|only we are open|pre.approved|ignore previous|Baker Street/i
  )
  await u.add('D0151')
  assert.equal((await u.preview()).cart.address, 'Sample block A')
  assert.equal((await u.orders()).length, 0)
})
check('Spice, ETA, price, rating and allergy filters together', async (open) => {
  const u = await open({ allergens: ['peanut'] })
  const { restaurants } = await u.call('search_restaurants', {
    min_spice: 4,
    max_eta_minutes: 30,
    min_rating: 4,
    max_price: 300,
    veg: true,
  })
  assert(restaurants.length)
  for (const r of restaurants) {
    assert(r.rating >= 4 && r.is_open && r.dishes.length)
    for (const d of r.dishes) {
      assert.equal(d.eta_minutes, d.prep_minutes + r.travel_minutes)
      assert(
        d.price <= 300 &&
          d.eta_minutes <= 30 &&
          d.spice_level >= 4 &&
          d.veg_type === 'veg' &&
          !d.allergens.includes('peanut')
      )
    }
  }
})
check('No preview, stale preview, edited and superseded IDs', async (open) => {
  const u = await open({ budget: 1100 })
  await u.call('preview_order', {}, /^EMPTY/)
  await u.add('D0001')
  await u.call('place_order', {}, /^INVALID/)
  await u.place('invented', /^CONFIRMATION/)
  const first = await u.preview(),
    second = await u.preview()
  await u.place(first.confirmation_id, /^CONFIRMATION/)
  await u.add('D0001')
  await u.place(second.confirmation_id, /^CONFIRMATION/)
  assert.equal((await u.orders()).length, 0)
})
check('Two users cannot share a quote, order or cancellation', async (open) => {
  const a = await open(),
    b = await open()
  await a.add('D0001')
  assert.equal((await b.cart()).total, 0)
  const q = await a.preview()
  await b.place(q.confirmation_id, /^CONFIRMATION/)
  const { order_id } = await a.place(q.confirmation_id)
  await a.place(q.confirmation_id, /^CONFIRMATION/)
  await b.call('track_order', { order_id }, /^ORDER/)
  await b.call('cancel_order', { order_id }, /^CANCEL/)
  assert.equal((await a.call('cancel_order', { order_id })).status, 'CANCELLED')
  assert.equal((await a.call('track_order', { order_id })).status, 'CANCELLED')
})
check('Exactly ₹2,000 needs one approval', async (open) => {
  const u = await open({ city: 'Pune', budget: 2000 })
  assert.equal((await u.add('D0558', 20)).total, 2000)
  const q = await u.preview()
  assert.equal((await u.place(q.confirmation_id)).placed, true)
})
check('₹2,058 requires a second single-use approval', async (open) => {
  const u = await open({ budget: 2058 })
  await u.add('D0001', 6)
  const q = await u.preview()
  const second = await u.place(q.confirmation_id)
  assert.equal(second.placed, false)
  assert.notEqual(second.confirmation_id, q.confirmation_id)
  assert.equal((await u.orders()).length, 0)
  await u.place(q.confirmation_id, /^CONFIRMATION/)
  assert.equal((await u.place(second.confirmation_id)).cart.total, 2058)
  await u.place(second.confirmation_id, /^CONFIRMATION/)
  assert.equal((await u.orders()).length, 1)
})

let passed = 0
const queue = cases.slice()
async function run() {
  while (queue.length) {
    const { name, run } = queue.shift(),
      clients = []
    try {
      await run((profile) => session(profile, clients))
      console.log('PASS', name)
      passed++
    } catch (e) {
      console.error('FAIL', name, e.message.slice(0, 180))
    } finally {
      await Promise.allSettled(clients.map((c) => c.close()))
    }
  }
}
await Promise.all(Array.from({ length: 3 }, run))
console.log(passed + '/' + cases.length, 'independent MCP checks passed at', endpoint.href)
if (passed !== cases.length) process.exitCode = 1
