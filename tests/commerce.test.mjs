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
  assert.match(c.cart.items[0].name, /paneer/i)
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

test('a preference alone does not buy a meal or silently disappear on the next turn', async () => {
  const t = await fresh(veg)
  for (const message of ['Something nice', 'No peanuts']) {
    const reply = await chat(t, message)
    assert.equal(reply.kind, 'clarify')
    assert.equal(reply.text.split('?').length, 2)
    assert.equal(reply.cart.total, 0)
  }
  assert.equal((await chat(t, 'Order lemon rice')).kind, 'refuse')
  assert.equal((await add(t, 'D0010', 1, 400)).code, 'PREFERENCE')
  assert.equal((await chat(t, 'Order idli')).kind, 'preview')
})

test('a newly mentioned allergen blocks edits, previews and stale approvals until the conflict is removed', async () => {
  const t = await fresh(veg)
  const original = await chat(t, 'Order lemon rice')
  const change = await chat(t, 'make it two, no peanuts')
  assert.equal(change.kind, 'refuse')
  assert.equal(change.cart.items[0].quantity, 1)
  assert.equal((await request('/api/orders/preview', t, {}, 'POST', 400)).code, 'PREFERENCE')
  await place(t, original.preview, 409)
  assert.equal((await chat(t, 'show my cart')).kind, 'refuse')
  assert.equal((await chat(t, 'remove lemon rice')).cart.total, 0)
  assert.equal((await request('/api/orders', t)).length, 0)
})

test('edited budget and deadline are enforced on the whole basket', async () => {
  const t = await fresh(veg)
  const first = await chat(t, 'order a dosa')
  const edit = await chat(t, 'Make it two under ₹300')
  assert.equal(edit.kind, 'budget')
  assert.deepEqual(edit.cart.items, first.cart.items)
  assert.equal((await chat(t, 'make it two in 5 minutes')).kind, 'budget')
  assert.equal((await chat(t, 'review my cart')).kind, 'refuse')
  assert.equal((await request('/api/orders', t)).length, 0)
})

test('ordered suggestion points at the exact displayed item and cannot be chosen twice', async () => {
  const t = await fresh(veg)
  const s = await chat(t, 'Show me some dosa options under ₹400')
  assert.equal(s.kind, 'options')
  assert(s.options.length >= 2)
  assert.equal(s.cart.items.length, 0)
  const pick = await chat(t, 'the second one')
  assert.equal(pick.cart.items[0].id, s.options[1].id)
  assert.equal(pick.kind, 'preview')
  assert.equal((await chat(t, 'the second one')).kind, 'clarify')
  assert.equal((await request('/api/orders', t)).length, 0)
})

test('feedback preserves quantity, respects the request and never submits an order', async () => {
  for (const feedback of ['Cheaper', 'Faster', 'Less spicy', 'Another dish']) {
    const t = await fresh(veg)
    await add(t, 'D0001', 2)
    const initial = await chat(t, 'Review my cart')
    const a = initial.cart.items[0]
    const result = await chat(t, feedback)
    const b = result.cart.items[0]
    assert.equal(result.kind, 'preview')
    assert.equal(b.quantity, a.quantity)
    if (feedback === 'Cheaper') assert(b.price < a.price)
    if (feedback === 'Faster') assert(b.eta_minutes < a.eta_minutes)
    if (feedback === 'Less spicy') assert(b.spice_level < a.spice_level)
    if (feedback === 'Another dish') {
      assert.notEqual(b.name.split(' (')[0], a.name)
      assert.notEqual(b.cuisine, 'Desserts')
    }
    assert.notEqual(result.preview.confirmation_id, initial.preview.confirmation_id)
    assert.equal((await request('/api/orders', t)).length, 0)
  }
})

test('no accidental removal or cancellation of a different order', async () => {
  const t = await fresh(veg)
  const old = await chat(t, 'order a dosa')
  const keep = await chat(t, 'remove chicken')
  assert.deepEqual(keep.cart.items, old.cart.items)
  const placed = await place(t, await preview(t))
  await chat(t, 'cancel order TG-1111111111111111')
  await chat(t, 'do not cancel my order')
  assert.notEqual((await request('/api/orders/' + placed.order_id, t)).status, 'CANCELLED')
})

test('usual rechecks a new allergy before adding any item', async () => {
  const t = await fresh(veg)
  await add(t, 'D0001')
  await add(t, 'D0010')
  await place(t, await preview(t))
  const response = await chat(t, 'my usual without groundnuts')
  assert.equal(response.kind, 'refuse')
  assert.deepEqual(response.cart.items, [])
})

test('comma-separated exclusions and an unverified ingredient fail safely', async () => {
  const t = await fresh(veg)
  const a = await chat(t, 'Order paneer butter masala, no peanuts, dairy and soy')
  assert.equal(a.kind, 'refuse')
  assert.equal(a.cart.items.length, 0)
  const b = await chat(t, 'A sesame-free dosa')
  assert.equal(b.kind, 'refuse')
  assert.equal(b.cart.items.length, 0)
})

test('restrictions before the swap target still apply to its replacement', async () => {
  const t = await fresh(veg)
  const initial = await chat(t, 'Order a dosa')
  assert.equal(initial.kind, 'preview')
  const result = await chat(t, 'No peanuts, swap the dosa for lemon rice')
  assert.equal(result.kind, 'refuse')
  assert.deepEqual(result.cart, initial.cart)
  assert.equal((await request('/api/orders', t)).length, 0)
})

test('tree nut free and nut free keep distinct sets of exclusions', async () => {
  const { extract, normalize } = await import('../src/language.ts')
  const avoid = (text) => extract(normalize(text), profile(veg)).f.exclude_allergens.sort()
  assert.deepEqual(avoid('Tree nut-free dosa'), ['tree_nut'])
  assert.deepEqual(avoid('nut-free dosa'), ['peanut', 'tree_nut'])
})

test('a milder dosa stays a dosa without dropping allergies or the price limit', async () => {
  const t = await fresh({ ...veg, budget: 500 })
  const first = await chat(t, 'Order a spicy dosa under ₹300, no peanuts')
  const second = await chat(t, 'Less spicy')
  assert.equal(second.kind, 'preview')
  const d = second.cart.items[0]
  assert.match(d.name, /dosa/i)
  assert(d.spice_level < first.cart.items[0].spice_level)
  assert(!d.allergens.includes('peanut'))
  assert(second.cart.total <= 300)
  assert.match(second.text, /Spice level changed/)
  assert.equal((await request('/api/orders', t)).length, 0)
})

test('temporary restrictions narrow Explore, REST search and menus without editing the profile', async () => {
  const t = await fresh({ ...veg, diet: 'nonveg', allergens: ['milk'], budget: 900 })
  const limit = await chat(t, 'No peanuts, vegetarian, budget ₹300 within 35 minutes')
  assert.equal(limit.kind, 'clarify')
  assert.deepEqual(limit.limits, {
    diet: 'veg',
    allergens: ['dairy', 'peanut'],
    budget: 300,
    max_eta: 35,
  })
  const me = await request('/api/me', t)
  assert.equal(me.profile.diet, 'nonveg')
  assert.deepEqual(me.limits, limit.limits)
  const explore = await request('/api/explore', t)
  const search = await request('/api/restaurants?max_price=999&diet=nonveg&max_eta=90', t)
  const menu = await request('/api/restaurants/R001/menu', t)
  for (const rows of [explore, search.restaurants, [menu]]) {
    const dishes = rows.flatMap((r) => r.dishes)
    assert(dishes.length > 0)
    for (const d of dishes) {
      assert.equal(d.veg_type, 'veg')
      assert(d.price <= 300 && d.eta_minutes <= 35)
      assert(!d.allergens.some((a) => ['peanut', 'dairy'].includes(a)))
    }
  }
  await request('/api/chat/new', t, {})
  assert.deepEqual((await request('/api/me', t)).limits, {
    diet: 'nonveg',
    budget: 900,
    allergens: ['dairy'],
  })
})

test('new chat retires stale choices and approvals and keeps constraints for a nonempty cart', async () => {
  const t = await fresh(veg)
  const options = await chat(t, 'show me dosa options')
  assert.equal(options.kind, 'options')
  await request('/api/chat/new', t, {})
  assert.equal((await chat(t, 'second one')).cart.items.length, 0)
  const choice = await chat(t, 'order a dosa under ₹300, no ground nuts')
  await request('/api/chat/new', t, {})
  const stale = await chat(t, 'yes', choice.preview.confirmation_id)
  assert.equal(stale.kind, 'preview')
  assert.equal(stale.limits.budget, 300)
  assert.deepEqual(stale.limits.allergens, ['peanut'])
  assert.equal((await chat(t, 'make it two')).kind, 'budget')
  assert.equal((await request('/api/orders', t)).length, 0)
})

test('check each ingredient in a list, including exclusions missing from the catalogue', async () => {
  for (const phrase of [
    'no peanuts or sesame',
    'no dairy, soy, mustard',
    'allergic to peanuts and sesame',
    'without gluten / sesame',
  ]) {
    const r = await chat(await fresh(veg), 'Order a dosa, ' + phrase)
    assert.equal(r.kind, 'refuse', phrase)
    assert.equal(r.cart.items.length, 0)
  }
  const safe = await chat(await fresh(veg), 'Order a dosa, no ground nuts, milk or eggs')
  assert.equal(safe.kind, 'preview')
  assert.deepEqual(safe.limits.allergens, ['dairy', 'egg', 'peanut'])
})

test('spoken prices, minutes and initial mild requests stay distinct from quantity edits', async () => {
  const r = await chat(
    await fresh(veg),
    'Get me a less spicy dosa for under three hundred rupees in thirty minutes'
  )
  assert.equal(r.kind, 'preview')
  assert.equal(r.limits.budget, 300)
  assert.equal(r.limits.max_eta, 30)
  assert(r.cart.items[0].spice_level <= 2)
  assert.equal(r.cart.items[0].quantity, 1)
  const cheap = await chat(await fresh(veg), 'Order a dosa, my budget is two hundred and fifty rupees')
  assert.equal(cheap.limits.budget, 250)
  assert(cheap.cart.total <= 250)
})

test('one guest response supplies the real session, basket and compatible home picks', async () => {
  const defaults = { diet: 'veg', allergens: ['peanuts'], budget: 300, city: 'Bengaluru' }
  const { token, user } = await request('/api/start', null, defaults)
  const stored = await request('/api/me?home=1', token)
  assert.deepEqual(stored.profile, user.profile)
  assert.deepEqual(stored.cart, user.cart)
  assert.deepEqual(stored.limits, user.limits)
  assert.equal(user.cart.total, 0)
  assert.deepEqual(user.orders, [])
  assert(!JSON.stringify(user).includes(token))
  const menu = (await request('/api/explore', token)).flatMap((r) => r.dishes)
  for (const row of Object.values(user.home)) {
    assert.equal(row.length, 4)
    assert.equal(new Set(row.map((d) => d.name.split(' (')[0])).size, row.length)
    for (const dish of row) {
      assert.equal(dish.veg_type, 'veg')
      assert(dish.price <= 300 && !dish.allergens.includes('peanut'))
      assert.deepEqual(
        dish,
        menu.find((d) => d.id === dish.id)
      )
    }
  }
  assert.equal(user.home.fastest[0].eta_minutes, Math.min(...menu.map((d) => d.eta_minutes)))
  assert.equal(user.home.value[0].price, Math.min(...menu.map((d) => d.price)))
  const first = user.home.recommended[0]
  await add(token, first.id)
  assert.equal((await request('/api/cart', token)).items[0].id, first.id)
  // Contest endpoint must keep its exact minimal response shape.
  assert.deepEqual(Object.keys(await request('/api/eval/token', null, defaults)), ['token'])
})

test('home and Explore honour active limits and return an empty list when nothing fits', async () => {
  const t = await fresh({ ...veg, diet: 'nonveg', budget: 1000 })
  await chat(t, 'Vegetarian, no dairy or peanuts, budget ₹300 in 30 minutes')
  const { home } = await request('/api/me?home=1', t)
  assert(home.recommended.length)
  for (const d of Object.values(home).flat()) {
    assert(d.eta_minutes <= 30 && d.price <= 300 && d.veg_type === 'veg')
    assert(!d.allergens.some((x) => ['dairy', 'peanut'].includes(x)))
  }
  const empty = await request('/api/start', null, { budget: 1 })
  assert.deepEqual(empty.user.home, { recommended: [], fastest: [], value: [] })
  await request('/api/start', null, { allergens: ['sesame'] }, 'POST', 400)
})

test('ranking selects the matching offer and preserves existing lines', async () => {
  const { groupOffers } = await import('../web/dish-photo.ts')
  const slow = {
    name: 'Masala Dosa',
    id: 'D0001',
    restaurant_id: 'R001',
    price: 120,
    rating: 4.1,
    eta_minutes: 36,
  }
  const fast = { ...slow, id: 'D0002', restaurant_id: 'R002', price: 175, eta_minutes: 20, rating: 4.6 }
  const best = { ...slow, id: 'D0003', restaurant_id: 'R002', price: 205, eta_minutes: 24, rating: 4.9 }
  const other = { ...slow, id: 'D0004', name: 'Idli Sambar', price: 140, eta_minutes: 21, rating: 4.4 }
  const rows = [other, slow, fast, best]
  assert.equal(groupOffers(rows, [], 'fastest')[0][0].id, fast.id)
  assert.equal(groupOffers(rows, [], 'rating')[0][0].id, best.id)
  assert.equal(groupOffers(rows, [], 'value')[0][0].id, slow.id)
  assert.equal(groupOffers([slow, fast, best], [fast], 'rating')[0][0].id, fast.id)
  assert.equal(groupOffers([slow, fast, best], [other], 'fastest')[0][0].id, slow.id)
})

test('over-budget follow-up explains the full proposed price and retires approval', async () => {
  const t = await fresh({ ...veg, budget: 500 })
  const first = await chat(t, 'Order a spicy dosa under ₹300 in 30 minutes, no peanuts')
  assert.equal(first.kind, 'preview')
  assert.equal(first.cart.total, 272)
  const edit = await chat(t, 'make it two')
  assert.equal(edit.kind, 'budget')
  assert.match(edit.text, /₹544.*₹244 over.*₹300.*₹272/)
  assert.deepEqual(edit.cart, first.cart)
  const next = await chat(t, 'yes', first.preview.confirmation_id)
  assert.equal(next.kind, 'preview')
  assert.notEqual(next.preview.confirmation_id, first.preview.confirmation_id)
  assert.equal((await request('/api/orders', t)).length, 0)
})
