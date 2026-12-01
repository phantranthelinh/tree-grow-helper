import { afterEach, describe, expect, it, vi } from 'vitest'
import { boolEnv, parseImpl } from '../src/config'

describe('boolEnv', () => {
  it('reads "1"/"0" and falls back for anything else', () => {
    expect(boolEnv('1', false)).toBe(true)
    expect(boolEnv('0', true)).toBe(false)
    expect(boolEnv(undefined, true)).toBe(true)
    expect(boolEnv(undefined, false)).toBe(false)
    expect(boolEnv('', true)).toBe(true)
  })
})

describe('config.rag.hybrid', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('is off only when RAG_HYBRID=0', async () => {
    vi.stubEnv('RAG_HYBRID', '0')
    vi.resetModules()
    expect((await import('../src/config')).config.rag.hybrid).toBe(false)
    vi.stubEnv('RAG_HYBRID', '1')
    vi.resetModules()
    expect((await import('../src/config')).config.rag.hybrid).toBe(true)
  })
})

describe('config.llm.decisionMaxTokens', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('reads LLM_DECISION_MAX_TOKENS, 0 meaning no cap', async () => {
    vi.stubEnv('LLM_DECISION_MAX_TOKENS', '250')
    vi.resetModules()
    expect((await import('../src/config')).config.llm.decisionMaxTokens).toBe(250)
    vi.stubEnv('LLM_DECISION_MAX_TOKENS', '0')
    vi.resetModules()
    expect((await import('../src/config')).config.llm.decisionMaxTokens).toBe(0)
  })
})

describe('config.defaultPlant', () => {
  const saved = process.env.DEFAULT_PLANT
  afterEach(() => {
    vi.unstubAllEnvs()
    if (saved === undefined) delete process.env.DEFAULT_PLANT
    else process.env.DEFAULT_PLANT = saved
  })

  it('is bean-sprout when DEFAULT_PLANT is unset', async () => {
    delete process.env.DEFAULT_PLANT
    vi.resetModules()
    expect((await import('../src/config')).config.defaultPlant).toBe('bean-sprout')
  })

  it('still honours DEFAULT_PLANT=strawberry', async () => {
    vi.stubEnv('DEFAULT_PLANT', 'strawberry')
    vi.resetModules()
    expect((await import('../src/config')).config.defaultPlant).toBe('strawberry')
  })
})

describe('parseImpl', () => {
  it('defaults every layer to native', () => {
    expect(parseImpl({})).toEqual({ llm: 'native', mcp: 'native', rag: 'native', agent: 'native' })
  })
  it('AI_IMPL sets all layers and a layer variable overrides it', () => {
    expect(parseImpl({ AI_IMPL: 'langchain', AI_IMPL_MCP: 'native' })).toEqual({
      llm: 'langchain',
      mcp: 'native',
      rag: 'langchain',
      agent: 'langchain',
    })
  })
  it('rejects an unknown value and names the variable', () => {
    expect(() => parseImpl({ AI_IMPL_RAG: 'lc' })).toThrow(/AI_IMPL_RAG.*lc/)
    expect(() => parseImpl({ AI_IMPL: 'x' })).toThrow(/AI_IMPL.*x/)
  })
})
