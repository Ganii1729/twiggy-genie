import { Toolbox, listTools, explain, type Tool } from './tools.ts'
const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2026-07-28']
const serverInfo = { name: 'twiggy-genie', version: '1.0.0' }
const capabilities = { tools: { listChanged: false } }
// Stateless Streamable HTTP. Each request carries its own bearer token.
export async function mcp(req: Request, tools?: Toolbox) {
  if (req.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } })
  const version = req.headers.get('MCP-Protocol-Version')
  if (version && !versions.includes(version))
    return new Response('Unsupported protocol version', { status: 400 })
  let id: string | number | null = null
  const response = (value: object, status = 200) =>
    Response.json({ jsonrpc: '2.0', id, ...value }, { status, headers: { 'Cache-Control': 'no-store' } })
  const error = (code: number, message: string, status = 200) =>
    response({ error: { code, message } }, status)
  let body
  try {
    body = (await req.json()) as {
      jsonrpc: string
      id?: number | string
      method: string
      params?: Record<string, unknown>
    }
  } catch {
    return error(-32700, 'Parse error', 400)
  }
  if (!body || body.jsonrpc !== '2.0' || typeof body.method !== 'string')
    return error(-32600, 'Invalid Request', 400)
  if (body.id === undefined) return new Response(null, { status: 202 })
  if (typeof body.id !== 'string' && typeof body.id !== 'number')
    return error(-32600, 'Invalid request id', 400)
  id = body.id
  const params = body.params ?? {}
  switch (body.method) {
    case 'server/discover':
      return response({ result: { serverInfo, capabilities, supportedVersions: versions } })
    case 'initialize':
      return response({
        result: {
          protocolVersion: versions.includes(String(params.protocolVersion))
            ? params.protocolVersion
            : versions[0],
          capabilities,
          serverInfo,
        },
      })
    case 'ping':
      return response({ result: {} })
    case 'tools/list':
      return response({ result: { tools: listTools() } })
    case 'tools/call': {
      if (!tools) return error(-32001, 'A Twiggy bearer token is required.', 401)
      if (typeof params.name !== 'string') return error(-32602, 'Specify tool name')
      try {
        const result = await tools.call(params.name as Tool, params.arguments ?? {})
        return response({
          result: {
            content: [{ type: 'text', text: JSON.stringify(result) }],
            structuredContent: result,
            isError: false,
          },
        })
      } catch (e) {
        const p = explain(e)
        return response({
          result: { isError: true, content: [{ type: 'text', text: p.code + ' · ' + p.message }] },
        })
      }
    }
    default:
      return error(-32601, 'Method not found')
  }
}
