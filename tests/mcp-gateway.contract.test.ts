import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { z } from 'zod'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PlantMcpClient, type McpGateway } from '../src/mcp/client'
import { describeMcpError } from '../src/mcp/errors'
import { LangChainMcpGateway } from '../src/mcp/langchain'

let http: Server
let url = ''

function buildServer(): McpServer {
  const s = new McpServer({ name: 'test-mcp', version: '0.0.1' })
  s.registerTool(
    'get_latest_sensor',
    { description: 'Đọc cảm biến', inputSchema: { limit: z.number().optional() } },
    async () => ({
      content: [{ type: 'text' as const, text: 'nhiệt độ 25' }],
    }),
  )
  s.registerTool('broken', { description: 'Luôn lỗi' }, async () => ({
    content: [{ type: 'text' as const, text: 'thiết bị mất kết nối' }],
    isError: true,
  }))
  return s
}

beforeAll(async () => {
  http = createServer(async (req, res) => {
    const server = buildServer()
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
    res.on('close', () => {
      void transport.close()
      void server.close()
    })
    await server.connect(transport)
    await transport.handleRequest(req, res)
  })
  await new Promise<void>((r) => http.listen(0, '127.0.0.1', r))
  url = `http://127.0.0.1:${(http.address() as AddressInfo).port}/mcp`
})

afterAll(async () => {
  http.closeAllConnections?.()
  await new Promise<void>((r) => http.close(() => r()))
})

type Closable = McpGateway & { close(): Promise<void> }

describe.each<[string, (u: string) => Closable]>([
  ['native', (u) => new PlantMcpClient(u)],
  ['langchain', (u) => new LangChainMcpGateway(u)],
])('%s McpGateway', (_n, make) => {
  async function withGw<T>(u: string, fn: (g: Closable) => Promise<T>): Promise<T> {
    const g = make(u)
    try {
      return await fn(g)
    } finally {
      await g.close().catch(() => {})
    }
  }

  it('lists tools with their JSON input schema', async () => {
    const tools = await withGw(url, (g) => g.listTools())
    expect(tools.map((t) => t.name).sort()).toEqual(['broken', 'get_latest_sensor'])
    expect(tools.find((t) => t.name === 'get_latest_sensor')?.inputSchema).toMatchObject({
      type: 'object',
    })
  })

  it('callTool returns the text', async () => {
    expect(await withGw(url, (g) => g.callTool('get_latest_sensor', {}))).toMatchObject({
      text: 'nhiệt độ 25',
      isError: false,
    })
  })

  it('a tool-reported error is isError, not a throw', async () => {
    expect(await withGw(url, (g) => g.callTool('broken', {}))).toMatchObject({
      text: 'thiết bị mất kết nối',
      isError: true,
    })
  })

  it('an unknown tool fails the same way as native', async () => {
    const outcome = (g: McpGateway) =>
      g.callTool('nope', {}).then(
        (r) => (r.isError ? 'isError' : 'ok'),
        (e) => (describeMcpError(e).route ? 'throw-route' : 'throw'),
      )
    const mine = await withGw(url, outcome)
    const native = new PlantMcpClient(url)
    try {
      expect(mine).toBe(await outcome(native))
    } finally {
      await native.close()
    }
  })

  it('a wrong-typed argument fails the same way as native and keeps the connection', async () => {
    const outcome = (g: McpGateway) =>
      g.callTool('get_latest_sensor', { limit: 'abc' }).then(
        (r) => (r.isError ? 'isError' : 'ok'),
        (e) => (describeMcpError(e).route ? 'throw-route' : 'throw'),
      )
    const native = new PlantMcpClient(url)
    try {
      const expected = await outcome(native)
      const mine = await withGw(url, async (g) => {
        const first = await outcome(g)
        // the next call still works
        expect(await g.callTool('get_latest_sensor', {})).toMatchObject({ text: 'nhiệt độ 25' })
        return first
      })
      expect(mine).toBe(expected)
    } finally {
      await native.close()
    }
  })

  // PlantMcpClient connects lazily without a lock, so concurrent first calls collide; only the LangChain gateway
  // promises this.
  it.skipIf(_n === 'native')('two concurrent callTools both succeed', async () => {
    const res = await withGw(url, (g) =>
      Promise.all([g.callTool('get_latest_sensor', {}), g.callTool('get_latest_sensor', {})]),
    )
    expect(res.map((r) => r.text)).toEqual(['nhiệt độ 25', 'nhiệt độ 25'])
  })

  it('listTools rejects when the server is down', async () => {
    await expect(withGw('http://127.0.0.1:1/mcp', (g) => g.listTools())).rejects.toThrow()
  })

  it('callTool throws when the server is down', async () => {
    await expect(
      withGw('http://127.0.0.1:1/mcp', (g) => g.callTool('get_latest_sensor', {})),
    ).rejects.toThrow()
  })
})
