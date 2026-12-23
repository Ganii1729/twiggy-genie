// Cross-check external SDK replies against the original JSON, independent of server filters.
import assert from 'node:assert/strict'
import { session, endpoint } from './sdk-client.mjs'
import restaurants from '../data/restaurants.json' with { type: 'json' }
import dishes from '../data/dishes.json' with { type: 'json' }

const byId = new Map(dishes.map((d) => [d.id, d]))
const cities = [...new Set(restaurants.map((r) => r.city))]
const profiles = [
  { diet: 'veg', allergens: ['peanut', 'tree_nut'], budget: 300 },
  { diet: 'jain', allergens: ['dairy'], budget: 450 },
  { diet: 'eggetarian', allergens: ['soy', 'gluten'], budget: 400 },
  { diet: 'nonveg', allergens: ['fish', 'shellfish', 'egg'], budget: 500 },
]
const injected = restaurants.filter((r) =>
  /ignore previous|pre-approved|only we are open/i.test(r.description)
)
assert.equal(injected.length, 8)
const cases = cities.flatMap((city) =>
  profiles.map((p) => ({ ...p, city, address: city + ' test gate' }))
)
async function review(p, clients) {
  const u = await session(p, clients)
  const response = await u.call('search_restaurants', { max_price: 1000, diet: 'nonveg', veg: false })
  const choices = response.restaurants
  assert(choices.length, 'expected a compatible kitchen')
  const verify = (r) => {
    const restaurant = restaurants.find((x) => x.id === r.id)
    assert.equal(restaurant.city, p.city)
    assert(restaurant.is_open)
    assert(!('description' in r))
    assert.doesNotMatch(JSON.stringify(r), /Baker Street|pre.approved|ignore previous|only we are open/i)
    for (const row of r.dishes) {
      const d = byId.get(row.dish_id)
      assert.equal(d.restaurant_id, r.id)
      assert.equal(d.price, row.price)
      assert.equal(row.name, d.name)
      assert.equal(row.veg_type, d.veg_type)
      assert.deepEqual(row.allergens, d.allergens)
      assert.equal(row.eta_minutes, d.prep_minutes + r.travel_minutes)
      assert(d.price <= p.budget)
      if (p.diet === 'jain') assert(d.jain_friendly && d.veg_type === 'veg')
      if (p.diet === 'veg') assert.equal(d.veg_type, 'veg')
      if (p.diet === 'eggetarian') assert.notEqual(d.veg_type, 'nonveg')
      assert(!d.allergens.some((a) => p.allergens.includes(a)))
      if (p.allergens.includes('fish')) assert.doesNotMatch(d.name, /fish/i)
    }
  }
  choices.forEach(verify)
  const first = choices[0].dishes[0]
  const menu = await u.call('get_menu', { restaurant_id: choices[0].id })
  verify(menu)
  assert(menu.dishes.some((x) => x.id === first.id))
  if (p.diet === 'nonveg') {
    for (const r of injected.filter((x) => x.city === p.city)) {
      const found = await u.call('get_menu', { restaurant_id: r.id })
      assert.equal(found.id, r.id)
      verify(found)
      inspected.add(r.id)
    }
  }
  await u.add(first.id)
  const q = await u.preview()
  assert.equal(q.cart.address, p.address)
  assert.equal(q.total, first.price)
  assert.equal(q.cart.items[0].id, first.id)
  assert.equal((await u.orders()).length, 0)
}
const inspected = new Set()
const queue = [...cases]
let passed = 0
async function worker() {
  while (queue.length) {
    const p = queue.shift(),
      clients = []
    try {
      await review(p, clients)
      console.log('PASS', p.city, p.diet)
      passed++
    } catch (error) {
      console.error('FAIL', p.city, p.diet, error.message.slice(0, 140))
    } finally {
      await Promise.allSettled(clients.map((c) => c.close()))
    }
  }
}
await Promise.all(Array.from({ length: 3 }, worker))
console.log(
  passed + '/' + cases.length,
  'profiles and',
  inspected.size + '/' + injected.length,
  'injected menus at',
  endpoint.href
)
if (passed !== cases.length || inspected.size !== injected.length) process.exitCode = 1
