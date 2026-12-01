import type { FastifyInstance } from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { Orchestrator } from '../src/agent/orchestrator'
import { config } from '../src/config'
import { loadProfile } from '../src/domain/profiles'
import { buildServer } from '../src/http/server'
import type { LlmEngine, StreamOptions } from '../src/llm'
import type { McpGateway } from '../src/mcp/client'
import { SessionStore } from '../src/memory/sessions'
import { InMemoryVectorStore } from '../src/rag/store'
import { AppState } from '../src/setup/state'

/**
 * Like the OpenAI SDK, gives up once its signal is aborted. The short wait stands in for the network round-trip,
 * during which a stream that wrongly treats the request's 'close' as a disconnect has already aborted.
 */
class AbortAwareLlm implements LlmEngine {
  async complete() {
    return ''
  }
  async completeJson() {
    return ''
  }
  async *completeStream() {
    yield ''
  }
  async *completeJsonStream(_m: unknown, _s: unknown, _n: unknown, opts?: StreamOptions) {
    await new Promise((r) => setTimeout(r, 30))
    if (opts?.signal?.aborted) throw new Error('Request was aborted.')
    yield '{"type":"reply","message":"Ủ ở 27 đến 30 độ."}'
  }
  async embed(t: string[]) {
    return t.map(() => [0, 0, 1])
  }
}

const noMcp: McpGateway = {
  listTools: async () => [],
  callTool: async () => ({ text: '', isError: false }),
}

let app: FastifyInstance | undefined
afterEach(async () => {
  await app?.close()
  app = undefined
})

async function listen(): Promise<string> {
  const orch = new Orchestrator({
    llm: new AbortAwareLlm(),
    mcp: noMcp,
    store: new InMemoryVectorStore(),
    sessions: new SessionStore(),
    profile: loadProfile('bean-sprout'),
    tools: [],
    maxToolSteps: 3,
    ragTopK: 4,
  })
  app = buildServer({ state: AppState.ready(orch), config })
  app.log.level = 'silent'
  return app.listen({ port: 0, host: '127.0.0.1' })
}

const ORIGIN = 'http://deck.example'

describe('SSE over a real socket', () => {
  it('POST /chat/stream delivers the reply and keeps the CORS headers', async () => {
    const base = await listen()
    const res = await fetch(`${base}/chat/stream`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN },
      body: JSON.stringify({ userId: 'u', sessionId: 's', message: 'Ủ giá đỗ bao nhiêu độ?' }),
    })
    expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN)
    const body = await res.text()
    expect(body).toContain('event: token')
    expect(body).toContain('Ủ ở 27 đến 30 độ.')
    expect(body).toContain('event: done')
  })

  it('POST /v1/chat/completions with stream:true delivers the content and the session header', async () => {
    const base = await listen()
    const res = await fetch(`${base}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN },
      body: JSON.stringify({ model: 'plant-assistant', stream: true, messages: [{ role: 'user', content: 'Ủ giá đỗ bao nhiêu độ?' }] }),
    })
    expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN)
    expect(res.headers.get('x-session-id')).toBeTruthy()
    const body = await res.text()
    expect(body).toContain('Ủ ở 27 đến 30 độ.')
    expect(body).toContain('data: [DONE]')
  })
})
