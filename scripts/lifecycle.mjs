import assert from 'node:assert/strict'
import { base, request, fresh } from './http.mjs'
const t = await fresh({ city: 'Bengaluru', diet: 'veg', allergens: [], budget: 500 })
await request('/api/cart', t, { dish_id: 'D0001' })
const { confirmation_id } = await request('/api/orders/preview', t, {})
const order = await request('/api/orders', t, { confirmation_id })
const stream = await fetch(base + '/api/orders/' + order.order_id + '/events', {
  headers: { Authorization: 'Bearer ' + t },
  signal: AbortSignal.timeout(105000),
})
assert.equal(stream.status, 200)
const actual = []
let buffer = ''
for await (const chunk of stream.body.pipeThrough(new TextDecoderStream())) {
  buffer += chunk
  const blocks = buffer.split(/\r?\n\r?\n/)
  buffer = blocks.pop()
  for (const block of blocks) {
    const data = JSON.parse(block.split('data: ')[1])
    actual.push(data.status)
    console.log(data.status, Math.round((Date.now() - order.created_at) / 1000) + 's')
  }
}
assert.deepEqual(actual, ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'])
await request('/api/orders/' + order.order_id + '/cancel', t, {}, 'POST', 409)
