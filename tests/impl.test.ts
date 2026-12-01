import { describe, expect, it } from 'vitest'
import { GraphOrchestrator } from '../src/agent/graph'
import { Orchestrator } from '../src/agent/orchestrator'
import { OpenAICompatEngine } from '../src/llm'
import { LangChainEngine } from '../src/llm/langchain'
import { LangChainMcpGateway } from '../src/mcp/langchain'
import { PlantMcpClient } from '../src/mcp/client'
import { LangChainRetriever } from '../src/rag/langchainRetriever'
import { NativeRetriever } from '../src/rag/retriever'
import { createAgent, createEngine, createMcp, createRetriever, describeImpl } from '../src/setup/impl'

const engineOpts = { baseURL: 'http://localhost:1/v1', apiKey: 'k', model: 'm', embedModel: 'e' }
const ragOpts = { topK: 4, minScore: 0, relMargin: 0, mmrLambda: 1, hybrid: false }

describe('impl factories', () => {
  it('native factories return the existing classes', () => {
    const llm = createEngine('native', engineOpts)
    expect(llm).toBeInstanceOf(OpenAICompatEngine)
    expect(createMcp('native', 'http://x/mcp')).toBeInstanceOf(PlantMcpClient)
    expect(createRetriever('native', llm, ragOpts)).toBeInstanceOf(NativeRetriever)
    expect(createAgent('native', { llm } as never)).toBeInstanceOf(Orchestrator)
  })

  it('langchain factories return the LangChain classes for every layer', () => {
    expect(createEngine('langchain', engineOpts)).toBeInstanceOf(LangChainEngine)
    expect(createMcp('langchain', 'http://x/mcp')).toBeInstanceOf(LangChainMcpGateway)
    expect(createRetriever('langchain', createEngine('native', engineOpts), ragOpts)).toBeInstanceOf(LangChainRetriever)
    expect(createAgent('langchain', { llm: createEngine('native', engineOpts) } as never)).toBeInstanceOf(GraphOrchestrator)
  })

  it('describeImpl lists the four layers', () => {
    expect(describeImpl({ llm: 'langchain', mcp: 'native', rag: 'native', agent: 'langchain' })).toBe(
      'llm=langchain mcp=native rag=native agent=langchain',
    )
  })
})
