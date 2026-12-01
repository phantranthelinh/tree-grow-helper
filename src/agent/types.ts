import type { PlantProfile } from '../domain/profiles'
import type { LlmEngine } from '../llm'
import type { McpGateway, McpTool } from '../mcp/client'
import type { SessionStore } from '../memory/sessions'
import type { KnowledgeRetriever } from '../rag/retriever'
import type { InMemoryVectorStore } from '../rag/store'

export interface PendingActionView {
  id: string
  summary: string
  tool: string
  args: Record<string, unknown>
}

export interface ChatResult {
  reply: string
  pendingAction: PendingActionView | null
}

/** One chat turn as an incremental event stream (SSE-friendly). */
export type ChatStreamEvent =
  | { type: 'token'; text: string }
  | { type: 'tool_status'; tool: string; note: string }
  | { type: 'reset' }
  | { type: 'done'; reply: string; pendingAction: PendingActionView | null }

export interface OrchestratorDeps {
  llm: LlmEngine
  mcp: McpGateway
  store: InMemoryVectorStore
  sessions: SessionStore
  profile: PlantProfile
  tools: McpTool[]
  fewshot?: string
  maxToolSteps: number
  ragTopK: number
  /** Drop retrieved chunks below this cosine score. Defaults to 0 (off) when unset. */
  ragMinScore?: number
  /** Drop retrieved chunks scoring below top1 - margin. Defaults to off when unset. */
  ragRelMargin?: number
  /** MMR relevance weight for the final top-K. Defaults to 1 (plain top-K) when unset. */
  ragMmrLambda?: number
  /** Fuse BM25 with dense ranking. Defaults to off when unset. */
  ragHybrid?: boolean
  /** Retrieval implementation; unset = NativeRetriever built from the rag* options above. */
  retriever?: KnowledgeRetriever
  /** Temperature for the JSON decision call. Defaults to 0.1 when unset. */
  decisionTemp?: number
  /** Temperature for the free-text fallback answer. Defaults to 0.3 when unset. */
  replyTemp?: number
  /**
   * Token cap on each decision call; unset or 0 = none. A message string the model never closes otherwise runs to
   * the context limit, and in stream mode every token of it reaches the client before the parse fails.
   */
  decisionMaxTokens?: number
}

/** The public surface of an agent loop; routes, state and RAG rebuild depend on this, not on a class. */
export interface ChatAgent {
  handleChat(userId: string, sessionId: string, message: string): Promise<ChatResult>
  handleChatStream(
    userId: string,
    sessionId: string,
    message: string,
    opts?: { signal?: AbortSignal },
  ): AsyncGenerator<ChatStreamEvent, void, unknown>
  confirm(userId: string, sessionId: string, actionId: string, approved: boolean): Promise<ChatResult>
  withSessions(sessions: SessionStore): ChatAgent
  withRag(store: InMemoryVectorStore, profile: PlantProfile): ChatAgent
  readonly engine: LlmEngine
  readonly sessions: SessionStore
}
