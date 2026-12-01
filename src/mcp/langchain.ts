import { MultiServerMCPClient } from '@langchain/mcp-adapters'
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
 * McpGateway built on @langchain/mcp-adapters' MultiServerMCPClient (one
 * Streamable-HTTP server). Semantics match PlantMcpClient: tool-reported errors
 * come back as `isError: true`, transport / unknown-tool failures throw.
 */
export class LangChainMcpGateway implements McpGateway {
  private mcp: MultiServerMCPClient | null = null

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
    await m?.close().catch(() => {})
  }

  /** Raw MCP tool list: the adapter's StructuredTools drop `inputSchema`, so read the underlying client. */
  async listTools(): Promise<McpTool[]> {
    try {
      const raw = await this.client().getClient(SERVER)
      if (!raw) throw new Error(`Unable to connect to MCP server at ${this.url}`)
      return (await raw.listTools()).tools as McpTool[]
    } catch (err) {
      await this.reset()
      throw err
    }
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<McpToolResult> {
    try {
      const mcp = this.client()
      const tool = (await mcp.getTools()).find((t) => t.name === name)
      if (!tool) {
        // Unknown tool: let the server answer exactly as it does for the native client.
        const raw = await mcp.getClient(SERVER)
        if (!raw) throw new Error(`Unable to connect to MCP server at ${this.url}`)
        const res = await raw.callTool({ name, arguments: args })
        return {
          text: contentText(res.content),
          structured: (res as { structuredContent?: unknown }).structuredContent,
          isError: Boolean((res as { isError?: boolean }).isError),
        }
      }
      const msg = (await tool.invoke({ type: 'tool_call', id: 'call', name, args })) as ToolMessageLike
      return { text: contentText(msg.content), isError: msg.status === 'error' }
    } catch (err) {
      await this.reset()
      throw err
    }
  }

  async close(): Promise<void> {
    await this.reset()
  }
}
