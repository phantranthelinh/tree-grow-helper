import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport, StreamableHTTPError } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { ErrorCode, McpError, type Tool as McpTool } from '@modelcontextprotocol/sdk/types.js'

export type { McpTool }

export interface McpToolResult {
  /** Text content joined from the tool's content blocks (fed back to the LLM). */
  text: string
  /** Optional machine-readable structured content. */
  structured?: unknown
  isError: boolean
}

/**
 * Minimal gateway the agent depends on. Implemented by PlantMcpClient in
 * production and by fakes in tests.
 */
export interface McpGateway {
  listTools(): Promise<McpTool[]>
  callTool(name: string, args: Record<string, unknown>): Promise<McpToolResult>
}

interface TextBlock {
  type: string
  text?: string
}

/**
 * The server no longer knows our session (it restarted): the spec answers 404 before handling the request, so the
 * call never ran and is safe to send again on a new session — control tools included.
 */
function isSessionExpired(err: unknown): boolean {
  return err instanceof StreamableHTTPError && err.code === 404
}

/** An answer from the MCP itself (unknown tool, bad arguments) leaves the session usable; anything else drops it. */
function keepsSession(err: unknown): boolean {
  return err instanceof McpError && err.code !== ErrorCode.ConnectionClosed && err.code !== ErrorCode.RequestTimeout
}

/** MCP client for the plant-tree MCP over Streamable HTTP. */
export class PlantMcpClient implements McpGateway {
  /** The open (or opening) session; concurrent first calls share it. Null after a connection failure. */
  private session: Promise<Client> | null = null

  constructor(private readonly url: string) {}

  async connect(): Promise<void> {
    await this.open()
  }

  private open(): Promise<Client> {
    if (this.session) return this.session
    const session: Promise<Client> = (async () => {
      const client = new Client({ name: 'ai-server', version: '0.1.0' })
      await client.connect(new StreamableHTTPClientTransport(new URL(this.url)))
      return client
    })()
    this.session = session
    session.catch(() => {
      if (this.session === session) this.session = null
    })
    return session
  }

  /** Forget a session after a failure, unless another call already replaced it. */
  private async drop(session: Promise<Client>): Promise<void> {
    if (this.session === session) this.session = null
    const client = await session.catch(() => null)
    await client?.close().catch(() => {})
  }

  /**
   * Run one request on the current session. A broken session is dropped so the next call reconnects; an expired one
   * (the MCP restarted) is replaced and the request sent once more. Other failures are never retried, because a
   * control tool may already have run.
   */
  private async request<T>(fn: (client: Client) => Promise<T>): Promise<T> {
    const session = this.open()
    try {
      return await fn(await session)
    } catch (err) {
      if (keepsSession(err)) throw err
      await this.drop(session)
      if (!isSessionExpired(err)) throw err
    }
    const retry = this.open()
    try {
      return await fn(await retry)
    } catch (err) {
      if (!keepsSession(err)) await this.drop(retry)
      throw err
    }
  }

  async listTools(): Promise<McpTool[]> {
    const res = await this.request((c) => c.listTools())
    return res.tools
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<McpToolResult> {
    const res = await this.request((c) => c.callTool({ name, arguments: args }))
    const content = (res.content ?? []) as TextBlock[]
    const text = content
      .filter((c) => c.type === 'text' && typeof c.text === 'string')
      .map((c) => c.text as string)
      .join('\n')
    return {
      text,
      structured: (res as { structuredContent?: unknown }).structuredContent,
      isError: Boolean((res as { isError?: boolean }).isError),
    }
  }

  async close(): Promise<void> {
    if (this.session) await this.drop(this.session)
  }
}
