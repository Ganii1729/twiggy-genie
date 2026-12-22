import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import assert from 'node:assert/strict'
import { base, fresh, request } from './http.mjs'
const token = await fresh({ city: 'Bengaluru', diet: 'veg', budget: 700, allergens: ['peanut'] })
const client = new Client({ name: 'twiggy-contract', version: '1.0.0' })
const transport = new StreamableHTTPClientTransport(new URL(base + (process.env.MCP_PATH || '/mcp')), {
  requestInit: { headers: { Authorization: 'Bearer ' + token } },
})
await client.connect(transport)
try {
  const { tools } = await client.listTools()
  assert.equal(tools.length, 8)
  for (const tool of tools) assert(tool.inputSchema && tool.outputSchema)
  async function call(name, args = {}, error = false) {
    const result = await client.callTool({ name, arguments: args })
    assert.equal(!!result.isError, error, JSON.stringify(result.content).slice(0, 200))
    console.log(name, error ? 'correctly rejected' : 'ok')
    return result.structuredContent
  }
  const { restaurants } = await call('search_restaurants', { cuisine: 'South Indian', max_price: 400 })
  assert(restaurants.some((r) => r.id === 'R001'))
  const menu = await call('get_menu', { restaurant_id: 'R001' })
  assert(menu.dishes.some((d) => d.id === 'D0001'))
  await call('add_to_cart', { dish_id: 'D0002' }, true)
  await call('add_to_cart', { dish_id: 'D0010' }, true)
  await call('add_to_cart', { dish_id: 'D0001' })
  assert.equal((await call('view_cart')).total, 343)
  await call('place_order', {}, true)
  const q = await call('preview_order')
  const order = await call('place_order', { confirmation_id: q.confirmation_id })
  assert(order.placed)
  await call('place_order', { confirmation_id: q.confirmation_id }, true)
  assert.equal((await call('track_order', { order_id: order.order_id })).status, 'PLACED')
  assert.equal((await call('cancel_order', { order_id: order.order_id })).status, 'CANCELLED')
  assert.equal((await request('/api/cart', token)).total, 0)
  console.log('All eight MCP tools passed at', base)
} finally {
  await client.close()
}
