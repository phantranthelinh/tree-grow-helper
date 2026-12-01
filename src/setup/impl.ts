import { Orchestrator } from '../agent/orchestrator'
import type { ChatAgent, OrchestratorDeps } from '../agent/types'
import type { Impl, ImplConfig } from '../config'
import { OpenAICompatEngine, type EngineOptions, type LlmEngine } from '../llm'
import { LangChainEngine } from '../llm/langchain'
import { PlantMcpClient, type McpGateway } from '../mcp/client'
import { LangChainMcpGateway } from '../mcp/langchain'
import { LangChainRetriever } from '../rag/langchainRetriever'
import { type KnowledgeRetriever, NativeRetriever, type RagOptions } from '../rag/retriever'

/** The one place a layer's implementation is chosen; init and eval both come through here. */
const notInstalled = (layer: string): Error => new Error(`AI_IMPL_${layer}=langchain chưa được cài đặt`)

export function createEngine(impl: Impl, opts: EngineOptions): LlmEngine {
  if (impl === 'langchain') return new LangChainEngine(opts)
  return new OpenAICompatEngine(opts)
}

export function createMcp(impl: Impl, url: string): McpGateway {
  if (impl === 'langchain') return new LangChainMcpGateway(url)
  return new PlantMcpClient(url)
}

export function createRetriever(impl: Impl, llm: LlmEngine, opts: RagOptions): KnowledgeRetriever {
  if (impl === 'langchain') return new LangChainRetriever(llm, opts)
  return new NativeRetriever(llm, opts)
}

export function createAgent(impl: Impl, deps: OrchestratorDeps): ChatAgent {
  if (impl === 'langchain') throw notInstalled('AGENT')
  return new Orchestrator(deps)
}

export function describeImpl(c: ImplConfig): string {
  return `llm=${c.llm} mcp=${c.mcp} rag=${c.rag} agent=${c.agent}`
}
