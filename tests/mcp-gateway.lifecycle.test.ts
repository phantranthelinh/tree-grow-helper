import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { randomUUID } from 'node:crypto'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PlantMcpClient, type McpGateway } from '../src/mcp/client'
import { LangChainMcpGateway } from '../src/mcp/langchain'

/**
 * A stateful Streamable-HTTP MCP, like the FastMCP the AI server talks to. `restart()` forgets every session, so the
 * next request with an old session id gets 404 "Session not found" — what a real MCP restart looks like to a client.
 */
class StatefulMcp {
  ran = 0
  toolPosts = 0
  failNextToolPost: number | null = null
  private sessions = new Map<string, StreamableHTTPServerTransport>()
  private http!: Server
  url = ''

  async start(port = 0): Promise<void> {
    this.http = createServer(async (req, res) => {
      const chunks: Buffer[] = []
      for await (const c of req) chunks.push(c as Buffer)
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined
      if (body?.method === 'tools/call') {
        this.toolPosts++
        if (this.failNextToolPost !== null) {
          const status = this.failNextToolPost
          this.failNextToolPost = null
          res.writeHead(status).end('boom')
          return
        }
      }
      const sid = req.headers['mcp-session-id'] as string | undefined
      let t = sid ? this.sessions.get(sid) : undefined
      if (!t && req.method === 'POST' && isInitializeRequest(body)) {
        const created: StreamableHTTPServerTransport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (id: string): void => {
            this.sessions.set(id, created)
          },
        })
        await this.build().connect(created)
        t = created
      }
      if (!t) {
        res
          .writeHead(sid ? 404 : 400, { 'content-type': 'application/json' })
          .end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32001, message: 'Session not found' }, id: null }))
        return
      }
      await t.handleRequest(req, res, body)
    })
    await new Promise<void>((r) => this.http.listen(port, '127.0.0.1', r))
    this.url = `http://127.0.0.1:${(this.http.address() as AddressInfo).port}/mcp`
  }

  restart(): void {
    this.sessions.clear()
  }

  async stop(): Promise<void> {
    this.http.closeAllConnections?.()
    await new Promise<void>((r) => this.http.close(() => r()))
  }

  private build(): McpServer {
    const s = new McpServer({ name: 'stateful-test', version: '0.0.1' })
    s.registerTool('set_pump', { description: 'Bơm' }, async () => {
      this.ran++
      return { content: [{ type: 'text' as const, text: `ran ${this.ran}` }] }
    })
    return s
  }
}

type Closable = McpGateway & { close(): Promise<void> }

describe.each<[string, (u: string) => Closable]>([
  ['native', (u) => new PlantMcpClient(u)],
  ['langchain', (u) => new LangChainMcpGateway(u)],
])('%s McpGateway — connection lifecycle', (_n, make) => {
  let mcp: StatefulMcp
  let client: Closable

  beforeEach(async () => {
    mcp = new StatefulMcp()
    await mcp.start()
    client = make(mcp.url)
  })

  afterEach(async () => {
    await client.close()
    await mcp.stop()
  })

  it('two concurrent first calls share one connection and both succeed', async () => {
    const res = await Promise.all([client.callTool('set_pump', {}), client.callTool('set_pump', {})])
    expect(res.every((r) => !r.isError)).toBe(true)
    expect(mcp.ran).toBe(2)
  })

  it('opens a new session after the MCP restarts, running the tool exactly once', async () => {
    await client.callTool('set_pump', {})
    mcp.restart()
    const res = await client.callTool('set_pump', {})
    expect(res).toMatchObject({ text: 'ran 2', isError: false })
    expect(mcp.ran).toBe(2)
    expect(await client.listTools()).toHaveLength(1)
  })

  it('does not retry a call the server failed for another reason, but reconnects on the next one', async () => {
    await client.callTool('set_pump', {})
    const posts = mcp.toolPosts
    mcp.failNextToolPost = 500
    await expect(client.callTool('set_pump', {})).rejects.toThrow()
    expect(mcp.toolPosts).toBe(posts + 1)
    expect(await client.callTool('set_pump', {})).toMatchObject({ isError: false })
  })

  it('recovers once the MCP is back after being down', async () => {
    await client.callTool('set_pump', {})
    const port = Number(new URL(mcp.url).port)
    await mcp.stop()
    await expect(client.callTool('set_pump', {})).rejects.toThrow()
    mcp = new StatefulMcp()
    await mcp.start(port)
    expect(await client.callTool('set_pump', {})).toMatchObject({ text: 'ran 1', isError: false })
  })
})
