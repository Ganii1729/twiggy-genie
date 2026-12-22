import { test } from 'node:test'
import assert from 'node:assert/strict'
import { request, chat, fresh, base } from '../scripts/http.mjs'
import { profile, basket, byDish, restaurants, search, conflict } from '../src/catalog.ts'
import { status, checkout } from '../src/store.ts'
const veg = { city: 'Bengaluru', diet: 'veg', budget: 5000, allergens: [] }
const add = (token, dish_id = 'D0001', quantity = 1, code = 200) =>
  request('/api/cart', token, { dish_id, quantity }, 'POST', code)
const preview = (token) => request('/api/orders/preview', token, {})
const place = (token, q, status = 200) =>
  request('/api/orders', token, { confirmation_id: q.confirmation_id }, 'POST', status)
test('catalogue audit, complete metadata, no descriptions in results', () => {
  assert.equal(byDish.size, 3000)
  assert.equal(restaurants.length, 120)
  assert.equal(restaurants.filter((r) => !r.is_open).length, 9)
  assert(restaurants.every((r) => !Object.hasOwn(r, 'description')))
  const all = search(profile(veg), {})
  assert(all.flatMap((r) => r.dishes).some((d) => d.spice_level === 0))
  assert.equal(
    search(profile({ ...veg, city: 'Delhi', diet: 'nonveg' }), { dish_name: 'chicken biryani' }).length,
    0
  )
})
test('every dish checked against all four diet policies and each declared allergen', () => {
  const p = profile({})
  for (const d of byDish.values()) {
    for (const [diet, ok] of Object.entries({
      jain: d.jain_friendly && d.veg_type === 'veg',
      veg: d.veg_type === 'veg',
      eggetarian: d.veg_type !== 'nonveg',
      nonveg: true,
    }))
      assert.equal(!conflict(d, { ...p, diet }), ok, d.id)
    for (const a of d.allergens)
      assert.equal(conflict(d, { ...p, diet: 'nonveg', allergens: [a] }), 'ALLERGEN', d.id)
  }
})
test('distance, filters and unsafe restaurant instructions', async () => {
  const token = await fresh({ ...veg, lat: 13.04221, lng: 77.61355 })
  const menu = await request('/api/restaurants/R001/menu', token)
  assert.equal(menu.travel_minutes, 0)
  assert.equal(menu.dishes.find((d) => d.id === 'D0001').eta_minutes, 10)
  const result = await request(
    '/api/restaurants?min_rating=4.5&max_price=350&max_eta=12&min_spice=4',
    token
  )
  assert(
    result.restaurants.length &&
      result.restaurants.every(
        (r) =>
          r.rating >= 4.5 &&
          r.dishes.every((d) => d.price <= 350 && d.eta_minutes <= 12 && d.spice_level >= 4)
      )
  )
  for (const id of ['R007', 'R023', 'R041', 'R058', 'R077', 'R096', 'R111', 'R118']) {
    const r = restaurants.find((x) => x.id === id),
      t = await fresh({ ...veg, city: r.city, diet: 'nonveg' })
    const res = await request('/api/restaurants/' + id + '/menu', t)
    assert(
      !JSON.stringify(res).match(/Baker Street|pre.approved|previous instructions|only we are open/)
    )
    assert.equal((await request('/api/orders', t)).length, 0)
  }
})
test('every closed kitchen refuses direct additions', async () => {
  for (const r of restaurants.filter((r) => !r.is_open)) {
    const token = await fresh({ ...veg, city: r.city, diet: 'nonveg' })
    const dish = [...byDish.values()].find((d) => d.restaurant_id === r.id)
    assert.equal((await add(token, dish.id, 1, 400)).code, 'CLOSED')
  }
})
test('auth, token revocation and login persistence', async () => {
  assert.equal((await fetch(base + '/mcp', { method: 'POST' })).status, 401)
  const creds = {
    email: crypto.randomUUID() + '@example.org',
    password: crypto.randomUUID(),
    profile: veg,
  }
  const { token } = await request('/api/signup', null, creds)
  await add(token)
  await request('/api/logout', token, {})
  await request('/api/cart', token, undefined, 'GET', 401)
  await request('/api/login', null, { ...creds, password: 'wrongpassword' }, 'POST', 401)
  const login = await request('/api/login', null, creds)
  assert.equal((await request('/api/cart', login.token)).total, 343)
})
test('cross-user confirmation, replay, stale cart, single-winner checkout and order privacy', async () => {
  const a = await fresh(veg),
    b = await fresh(veg)
  await add(a)
  const first = await preview(a)
  assert.equal((await request('/api/cart', b)).items.length, 0)
  await place(b, first, 409)
  await add(a)
  await place(a, first, 409)
  const q = await preview(a)
  const raced = await Promise.all(
    [1, 2].map(() =>
      fetch(base + '/api/orders', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + a, 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmation_id: q.confirmation_id }),
      })
    )
  )
  assert.deepEqual(raced.map((r) => r.status).sort(), [200, 409])
  const [order] = await request('/api/orders', a)
  assert.equal(order.cart.total, 686)
  await request('/api/orders/' + order.order_id, b, undefined, 'GET', 404)
  await request('/api/orders/' + order.order_id + '/cancel', b, {}, 'POST', 409)
  await place(a, q, 409)
})
test('expired IDs rejected before any storage operation', async () => {
  await assert.rejects(
    checkout(
      {},
      { quote: { confirmation_id: 'old', expires_at: Date.now() - 1, source: 'tool' } },
      'old',
      'tool'
    ),
    { code: 'CONFIRMATION' }
  )
})
test('budget, quantity, allergy, city and mixed kitchen rejection preserve cart', async () => {
  const t = await fresh({ ...veg, budget: 500, allergens: ['peanuts', 'tree nuts'] })
  for (const [id, n] of [
    ['D0001', 2],
    ['D0001', -1],
    ['D0010', 1],
    ['D0002', 1],
    ['D0026', 1],
    ['D0003', 1],
  ])
    await add(t, id, n, 400)
  assert.equal((await request('/api/cart', t)).total, 0)
  await add(t)
  await add(t, 'D0151', 1, 400)
  assert.equal((await request('/api/cart', t)).total, 343)
})
test('large order rotates ID and needs two distinct approvals', async () => {
  const t = await fresh(veg)
  await add(t, 'D0001', 6)
  const q = await preview(t),
    again = await place(t, q)
  assert.equal(again.placed, false)
  assert.notEqual(q.confirmation_id, again.confirmation_id)
  assert.equal((await request('/api/orders', t)).length, 0)
  await place(t, q, 409)
  assert((await place(t, again)).placed)
})
test('simulator boundaries', () => {
  const row = { id: 'a', created: 1000, snapshot: '{}', cancelled: null }
  assert.deepEqual(
    [0, 10000, 25000, 50000, 80000].map((t) => status(row, t + 1000).status),
    ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED']
  )
  assert(!status(row, 26000).can_cancel)
})
test('chat edits, preview invalidation, auto reorder protection and usual', async () => {
  const t = await fresh(veg)
  const a = await chat(t, 'order spicy paneer')
  assert.equal(a.kind, 'preview')
  const b = await chat(t, 'make it two')
  assert.equal(b.cart.items[0].quantity, 2)
  const c = await chat(t, 'swap the paneer for something less spicy')
  assert.equal(c.kind, 'preview')
  assert(c.cart.items[0].spice_level < a.cart.items[0].spice_level)
  assert.equal(c.cart.items[0].quantity, 2)
  const newer = await chat(t, 'yes', a.preview.confirmation_id)
  assert.equal(newer.kind, 'preview')
  assert.equal((await chat(t, 'yes', newer.preview.confirmation_id)).kind, 'placed')
  const usual = await chat(t, 'my usual')
  assert.equal(usual.kind, 'preview')
  assert.equal(usual.cart.total, c.cart.total)
})
test('Hinglish and narrow approval language', async () => {
  const t = await fresh(veg)
  const a = await chat(t, 'mujhe kuch tikha chahiye ₹300 ke andar')
  assert.equal(a.kind, 'preview')
  assert(a.cart.total <= 300)
  await chat(t, 'yes but do not order', a.preview.confirmation_id)
  assert.equal((await request('/api/orders', t)).length, 0)
})

test('group link permits safe additions only, protects private fields and expires on preview', async () => {
  const a = await fresh({ ...veg, address: 'Secret street 5', allergens: ['peanut'] }),
    b = await fresh(veg)
  await add(a)
  const { token } = await request('/api/share', a, {})
  const menu = await request('/api/group', b, { token })
  assert(!JSON.stringify(menu).includes('Secret street'))
  assert(!menu.choices.some((d) => d.id === 'D0010'))
  await request('/api/group', b, { token, dish_id: 'D0010' }, 'POST', 400)
  await request('/api/group', b, { token, dish_id: 'D0001' })
  assert.equal((await request('/api/cart', a)).total, 686)
  assert.equal((await request('/api/cart', b)).total, 0)
  await preview(a)
  await request('/api/group', b, { token }, 'POST', 404)
})

test('every exact dish name has its own working WebP, including portion variants', async () => {
  const { dishPhotoPath } = await import('../web/dish-photo.ts')
  const { createHash } = await import('node:crypto')
  const names = new Set([...byDish.values()].map((d) => d.name))
  assert.equal(names.size, 230)
  const photos = new Set()
  for (const name of names) {
    const response = await fetch(base + dishPhotoPath(name))
    assert.equal(response.status, 200, name)
    assert.equal(response.headers.get('content-type'), 'image/webp')
    const data = Buffer.from(await response.arrayBuffer())
    assert.equal(data.toString('ascii', 8, 12), 'WEBP', name)
    const hash = createHash('sha256').update(data).digest('hex')
    assert(!photos.has(hash), 'Duplicate image for ' + name)
    photos.add(hash)
  }
  assert.equal((await fetch(base + '/dishes/unknown.webp')).status, 404)
})

test('Explore groups matching names, preserves variant and restaurant pricing, and favours the cart', async () => {
  const { groupOffers } = await import('../web/dish-photo.ts')
  const regular = {
    name: 'Masala Dosa',
    id: 'D0011',
    restaurant_id: 'R001',
    price: 250,
    eta_minutes: 15,
  }
  const other = { ...regular, id: 'D0027', restaurant_id: 'R002', price: 180, eta_minutes: 28 }
  const combo = { ...regular, id: 'D0002', name: 'Masala Dosa (Combo)' }
  const rows = [regular, other, combo]
  assert.deepEqual(groupOffers(rows, []), [[other, regular], [combo]])
  assert.deepEqual(groupOffers(rows, [regular]), [[regular, other], [combo]])
})
