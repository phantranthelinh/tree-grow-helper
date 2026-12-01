import { beforeEach, describe, expect, it } from 'vitest'
import { GraphOrchestrator } from '../src/agent/graph'
import { Orchestrator } from '../src/agent/orchestrator'
import { config } from '../src/config'
import { loadProfile } from '../src/domain/profiles'
import { buildServer } from '../src/http/server'
import type { LlmEngine } from '../src/llm'
import type { McpGateway, McpToolResult } from '../src/mcp/client'
import { SessionStore } from '../src/memory/sessions'
import { InMemoryVectorStore } from '../src/rag/store'
import { AppState } from '../src/setup/state'

class FakeLlm implements LlmEngine {
  jsonQueue: string[] = []
  async complete() {
    return 'ok'
  }
  async completeJson() {
    return this.jsonQueue.shift() ?? '{"type":"reply","message":"..."}'
  }
  async *completeStream() {
    yield await this.complete()
  }
  async *completeJsonStream() {
    yield await this.completeJson()
  }
  async embed(t: string[]) {
    return t.map(() => [0, 0, 0])
  }
}

class FakeMcp implements McpGateway {
  calls: string[] = []
  result: McpToolResult = { text: 'done', isError: false }
  async listTools() {
    return []
  }
  async callTool(name: string): Promise<McpToolResult> {
    this.calls.push(name)
    return this.result
  }
}

function makeApp(llm: FakeLlm, mcp: FakeMcp) {
  const orch = new Orchestrator({
    llm,
    mcp,
    store: new InMemoryVectorStore(),
    sessions: new SessionStore(),
    profile: loadProfile('strawberry'),
    tools: [],
    maxToolSteps: 3,
    ragTopK: 4,
  })
  return buildServer({ state: AppState.ready(orch), config })
}

describe('HTTP API', () => {
  let llm: FakeLlm
  let mcp: FakeMcp

  beforeEach(() => {
    llm = new FakeLlm()
    mcp = new FakeMcp()
  })

  it('GET /health returns ok', async () => {
    const app = makeApp(llm, mcp)
    const res = await app.inject({ method: 'GET', url: '/health' })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ status: 'ok' })
    await app.close()
  })

  it('GET /health reports the impl switches', async () => {
    const app = makeApp(llm, mcp)
    const res = await app.inject({ method: 'GET', url: '/health' })
    expect(res.json().impl).toEqual({ llm: 'native', mcp: 'native', rag: 'native', agent: 'native' })
    await app.close()
  })
})

describe('HTTP API with the LangGraph agent', () => {
  let llm: FakeLlm
  let mcp: FakeMcp

  function makeGraphApp() {
    const agent = new GraphOrchestrator({
      llm,
      mcp,
      store: new InMemoryVectorStore(),
      sessions: new SessionStore(),
      profile: loadProfile('strawberry'),
      tools: [],
      maxToolSteps: 3,
      ragTopK: 4,
    })
    return buildServer({ state: AppState.ready(agent), config })
  }

  beforeEach(() => {
    llm = new FakeLlm()
    mcp = new FakeMcp()
  })

  it('answers a plain reply over /v1/chat/completions', async () => {
    llm.jsonQueue = ['{"type":"reply","message":"Chào bạn!"}']
    const app = makeGraphApp()
    const res = await app.inject({
      method: 'POST',
      url: '/v1/chat/completions',
      payload: { model: 'm', messages: [{ role: 'user', content: 'hi' }] },
    })
    expect(res.statusCode).toBe(200)
    expect(res.json().choices[0].message.content).toBe('Chào bạn!')
    expect(mcp.calls).toHaveLength(0)
    await app.close()
  })

  it('control tool: asks first, runs only on a later "có"', async () => {
    llm.jsonQueue = ['{"type":"tool","tool":"set_pump","args":{"device_id":"d1","on":true}}']
    const app = makeGraphApp()
    const send = (content: string) =>
      app.inject({
        method: 'POST',
        url: '/v1/chat/completions',
        payload: { model: 'm', session_id: 'g-1', messages: [{ role: 'user', content }] },
      })
    const turn1 = await send('tưới đi')
    expect(turn1.json().choices[0].message.content).toContain('Có/Không')
    expect(mcp.calls).toHaveLength(0)
    const turn2 = await send('có')
    expect(turn2.json().choices[0].message.content).toContain('Đã thực hiện')
    expect(mcp.calls).toEqual(['set_pump'])
    await app.close()
  })

  it('GET /health stays ok', async () => {
    const app = makeGraphApp()
    const res = await app.inject({ method: 'GET', url: '/health' })
    expect(res.statusCode).toBe(200)
    await app.close()
  })
})
