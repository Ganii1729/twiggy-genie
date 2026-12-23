import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { base, fresh, request } from './http.mjs'

export const endpoint = new URL(base + (process.env.MCP_PATH || '/mcp'))

export async function session(profile, clients) {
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
