import { MultiServerMCPClient, ToolException } from '@langchain/mcp-adapters'
import type { McpGateway, McpTool, McpToolResult } from './client'

const SERVER = 'plant'

interface ToolMessageLike {
  content: unknown
  status?: string
  artifact?: unknown
}

/** Flatten LangChain message content (string or content blocks) to plain text. */
function contentText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((b) => (typeof b === 'string' ? b : (b as { type?: string; text?: string }).type === 'text' ? ((b as { text?: string }).text ?? '') : ''))
    .filter((t) => t !== '')
    .join('\n')
}

/**
 * The MCP no longer knows our session (it restarted). The spec answers 404 before handling the request, so the call
 * never ran and is safe to send again on a new session — control tools included. The adapter wraps the SDK error,
 * so look down the `cause` chain.
 */
function isSessionExpired(err: unknown): boolean {
  let e = err as { status?: unknown; code?: unknown; cause?: unknown } | undefined
  for (let depth = 0; e && depth < 5; depth++, e = e.cause as typeof e) {
    if (e.status === 404 || e.code === 404) return true
  }
  return false
}

/**
 * McpGateway built on @langchain/mcp-adapters' MultiServerMCPClient (one
 * Streamable-HTTP server). Semantics match PlantMcpClient: tool-reported errors
 * come back as `isError: true`, transport / unknown-tool failures throw.
 */
export class LangChainMcpGateway implements McpGateway {
  private mcp: MultiServerMCPClient | null = null
  /** The adapter's tool list, fetched once per connection; reset() drops it with the connection. */
  private tools: ReturnType<MultiServerMCPClient['getTools']> | null = null

  constructor(private readonly url: string) {}

  private client(): MultiServerMCPClient {
    this.mcp ??= new MultiServerMCPClient({
      mcpServers: { [SERVER]: { transport: 'http', url: this.url } },
      throwOnLoadError: true,
    } as ConstructorParameters<typeof MultiServerMCPClient>[0])
    return this.mcp
  }

  /** Drop the adapter after a failure so the next call reconnects cleanly. */
  private async reset(): Promise<void> {
    const m = this.mcp
    this.mcp = null
    this.tools = null
    await m?.close().catch(() => {})
  }

  /** Raw MCP tool list: the adapter's StructuredTools drop `inputSchema`, so read the underlying client. */
  /** Every failure drops the connection (see reset); an expired session is also retried once on a new one. */
  private async retryExpired<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn()
    } catch (err) {
      if (!isSessionExpired(err)) throw err
      return fn()
    }
  }

  async listTools(): Promise<McpTool[]> {
    return this.retryExpired(() => this.listToolsOnce())
  }

  private async listToolsOnce(): Promise<McpTool[]> {
    try {
      const raw = await this.client().getClient(SERVER)
      if (!raw) throw new Error(`Unable to connect to MCP server at ${this.url}`)
      return (await raw.listTools()).tools as McpTool[]
    } catch (err) {
      await this.reset()
      throw err
    }
  }

  /** Call a tool on the underlying client, so the server (not the adapter) answers, exactly as native does. */
  private async rawCall(name: string, args: Record<string, unknown>): Promise<McpToolResult> {
    const raw = await this.client().getClient(SERVER)
    if (!raw) throw new Error(`Unable to connect to MCP server at ${this.url}`)
    const res = await raw.callTool({ name, arguments: args })
    return {
      text: contentText(res.content),
      structured: (res as { structuredContent?: unknown }).structuredContent,
      isError: Boolean((res as { isError?: boolean }).isError),
    }
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<McpToolResult> {
    return this.retryExpired(() => this.callToolOnce(name, args))
  }

  private async callToolOnce(name: string, args: Record<string, unknown>): Promise<McpToolResult> {
    try {
      const mcp = this.client()
      const tools = await (this.tools ??= mcp.getTools())
      const tool = tools.find((t) => t.name === name)
      // Unknown tool: let the server answer exactly as it does for the native client.
      if (!tool) return await this.rawCall(name, args)
      try {
        const msg = (await tool.invoke({ type: 'tool_call', id: 'call', name, args })) as ToolMessageLike
        return { text: contentText(msg.content), isError: msg.status === 'error' }
      } catch (err) {
        // The adapter rejected the arguments against the tool's input schema before any request: the connection is
        // fine, so keep it and let the server judge the call like it does for native.
        if (err instanceof ToolException && err.message.startsWith('Invalid arguments for MCP tool')) {
          return await this.rawCall(name, args)
        }
        throw err
      }
    } catch (err) {
      await this.reset()
      throw err
    }
  }

  async close(): Promise<void> {
    await this.reset()
  }
}
