import { beforeEach, describe, expect, it } from 'vitest'
import { Orchestrator, type ChatStreamEvent, type OrchestratorDeps } from '../src/agent/orchestrator'
import { loadProfile } from '../src/domain/profiles'
import type { LlmEngine, StreamOptions } from '../src/llm'
import type { McpGateway, McpToolResult } from '../src/mcp/client'
import { SessionStore } from '../src/memory/sessions'
import { InMemoryVectorStore } from '../src/rag/store'
import { GraphOrchestrator } from '../src/agent/graph'
import type { ChatAgent } from '../src/agent/types'

// Every behaviour below must hold for both agent loops.
const IMPLS: Array<[string, (deps: OrchestratorDeps) => ChatAgent]> = [
  ['native', (deps) => new Orchestrator(deps)],
  ['langchain', (deps) => new GraphOrchestrator(deps)],
]

const FALLBACK = 'Xin lỗi, mình chưa xử lý được yêu cầu. Bạn nói rõ hơn giúp mình nhé.'

/**
 * Streaming fake: each completeJsonStream/completeStream call plays the next
 * scripted delta array. The buffered twins return the same scripts joined, so
 * one fake can drive handleChat and handleChatStream for equivalence tests.
 */
class FakeStreamLlm implements LlmEngine {
  jsonScripts: string[][] = []
  streamScripts: string[][] = []
  fallbackJson = '{"type":"reply","message":"hết kịch bản"}'
  jsonStreamOpts: Array<StreamOptions | undefined> = []
  private jsonCall = 0
  private streamCall = 0

  async complete(): Promise<string> {
    const s = this.streamScripts[this.streamCall++]
    return s ? s.join('') : 'Trả lời cuối cùng.'
  }

  async completeJson(): Promise<string> {
    const s = this.jsonScripts[this.jsonCall++]
    return s ? s.join('') : this.fallbackJson
  }

  async *completeStream(): AsyncGenerator<string, void, unknown> {
    const s = this.streamScripts[this.streamCall++]
    if (!s) {
      yield 'Trả lời cuối cùng.'
      return
    }
    yield* s
  }

  async *completeJsonStream(
    _messages: unknown,
    _schema: unknown,
    _name: unknown,
    opts?: StreamOptions,
  ): AsyncGenerator<string, void, unknown> {
    this.jsonStreamOpts.push(opts)
    const s = this.jsonScripts[this.jsonCall++]
    if (!s) {
      yield this.fallbackJson
      return
    }
    yield* s
  }

  async embed(t: string[]): Promise<number[][]> {
    return t.map(() => [0, 0, 0])
  }

  rewind(): void {
    this.jsonCall = 0
    this.streamCall = 0
  }
}

class FakeMcp implements McpGateway {
  calls: Array<{ name: string; args: Record<string, unknown> }> = []
  result: McpToolResult = { text: 'ok', isError: false }

  async listTools() {
    return []
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<McpToolResult> {
    this.calls.push({ name, args })
    return this.result
  }
}

function makeDeps(overrides?: Partial<OrchestratorDeps>): OrchestratorDeps {
  return {
    llm: new FakeStreamLlm(),
    mcp: new FakeMcp(),
    store: new InMemoryVectorStore(),
    sessions: new SessionStore(),
    profile: loadProfile('strawberry'),
    tools: [],
    maxToolSteps: 3,
    ragTopK: 4,
    ...overrides,
  }
}

async function collect(gen: AsyncGenerator<ChatStreamEvent>): Promise<ChatStreamEvent[]> {
  const events: ChatStreamEvent[] = []
  for await (const e of gen) events.push(e)
  return events
}

function tokens(events: ChatStreamEvent[]): string {
  return events
    .filter((e): e is Extract<ChatStreamEvent, { type: 'token' }> => e.type === 'token')
    .map((e) => e.text)
    .join('')
}

function doneOf(events: ChatStreamEvent[]): Extract<ChatStreamEvent, { type: 'done' }> {
  const last = events[events.length - 1]
  if (!last || last.type !== 'done') throw new Error(`last event is not done: ${JSON.stringify(last)}`)
  return last
}

describe.each(IMPLS)('%s Orchestrator — handleChatStream', (_impl, make) => {
  let llm: FakeStreamLlm
  let mcp: FakeMcp
  let deps: OrchestratorDeps
  let orch: ChatAgent

  beforeEach(() => {
    llm = new FakeStreamLlm()
    mcp = new FakeMcp()
    deps = makeDeps({ llm, mcp })
    orch = make(deps)
  })

  it('streams a plain reply token-by-token and finishes with done', async () => {
    llm.jsonScripts = [['{"type":"reply","mess', 'age":"Chào bạn \\ud83c', '\\udf53!"}']]
    const events = await collect(orch.handleChatStream('u1', 's1', 'xin chào'))
    expect(tokens(events)).toBe('Chào bạn 🍓!')
    expect(doneOf(events)).toEqual({ type: 'done', reply: 'Chào bạn 🍓!', pendingAction: null })
    expect(mcp.calls).toHaveLength(0)
    expect(deps.sessions.getHistory('u1', 's1')).toHaveLength(2)
  })

  it('sends the unwrapped repair as one frame after a reset', async () => {
    llm.jsonScripts = [['{"type":"reply","message":"Các nguyên nhân gồm:"}']]
    llm.streamScripts = [['{"type":"reply",', '"message":"Lá vàng do úng nước."}']]
    const events = await collect(orch.handleChatStream('u1', 's1', 'vì sao lá vàng?'))
    const reset = events.findIndex((e) => e.type === 'reset')
    expect(reset).toBeGreaterThan(-1)
    expect(tokens(events.slice(reset + 1))).toBe('Lá vàng do úng nước.')
    expect(doneOf(events).reply).toBe('Lá vàng do úng nước.')
  })

  it('holds message tokens until type is known when message arrives first', async () => {
    llm.jsonScripts = [['{"message":"xin chào"', ',"type":"reply"}']]
    const events = await collect(orch.handleChatStream('u1', 's1', 'hi'))
    // Nothing may leak before the gate opens: the held text flushes as one token.
    expect(events.filter((e) => e.type === 'token')).toHaveLength(1)
    expect(tokens(events)).toBe('xin chào')
    expect(doneOf(events).reply).toBe('xin chào')
  })

  it('never streams the message of a tool decision', async () => {
    mcp.result = { text: 'threshold=75', isError: false }
    llm.jsonScripts = [
      ['{"type":"tool","tool":"get_device_config","args":{"device_id":"d1"},"message":"leak?"}'],
      ['{"type":"reply","message":"Ngưỡng là 75%."}'],
    ]
    const events = await collect(orch.handleChatStream('u1', 's1', 'ngưỡng tưới?'))
    expect(tokens(events)).toBe('Ngưỡng là 75%.')
    expect(events).toContainEqual({
      type: 'tool_status',
      tool: 'get_device_config',
      note: 'Đang đọc dữ liệu (get_device_config)…',
    })
    expect(mcp.calls).toHaveLength(1)
    expect(doneOf(events).reply).toBe('Ngưỡng là 75%.')
  })

  it('runs a directly-requested sensor read inline (no offer) and streams the follow-up reply', async () => {
    mcp.result = { text: 'soil_moisture=62', isError: false }
    llm.jsonScripts = [
      ['{"type":"tool","tool":"get_latest_sensor","args":{"device_id":"esp32-01"}}'],
      ['{"type":"reply","message":"Độ ẩm đất 62%."}'],
    ]
    const events = await collect(orch.handleChatStream('u1', 's1', 'đọc thông số cảm biến'))
    expect(events).toContainEqual({
      type: 'tool_status',
      tool: 'get_latest_sensor',
      note: 'Đang đọc dữ liệu (get_latest_sensor)…',
    })
    expect(mcp.calls).toHaveLength(1)
    expect(tokens(events)).toBe('Độ ẩm đất 62%.')
    expect(doneOf(events).pendingAction).toBeNull()
  })

  it('emits a control confirmation as a single composed token without calling MCP', async () => {
    llm.jsonScripts = [
      ['{"type":"tool","tool":"set_pump","args":{"device_id":"d1","on":true},"message":"Mình sẽ bật bơm."}'],
    ]
    const events = await collect(orch.handleChatStream('u1', 's1', 'tưới đi'))
    const tokenEvents = events.filter((e) => e.type === 'token')
    expect(tokenEvents).toHaveLength(1)
    expect(tokens(events)).toBe(doneOf(events).reply)
    expect(doneOf(events).reply).toContain('Bạn xác nhận thực hiện')
    expect(doneOf(events).reply).toContain('Mình sẽ bật bơm.')
    expect(doneOf(events).pendingAction?.tool).toBe('set_pump')
    expect(mcp.calls).toHaveLength(0)
  })

  it('streams the advice then appends the sensor-read offer as a suffix token', async () => {
    llm.jsonScripts = [
      [
        '{"type":"reply","message":"Lá vàng có thể do úng nước.",',
        '"tool":"get_latest_sensor","args":{"device_id":"esp32-01"}}',
      ],
    ]
    const events = await collect(orch.handleChatStream('u1', 's1', 'cây vàng lá'))
    const done = doneOf(events)
    expect(tokens(events)).toBe(done.reply)
    expect(done.reply).toContain('Lá vàng có thể do úng nước.')
    expect(done.reply).toContain('Có/Không')
    expect(done.pendingAction?.tool).toBe('get_latest_sensor')
    expect(mcp.calls).toHaveLength(0)
  })

  it('sends a plain-prose repair as one token frame after the reset', async () => {
    llm.jsonScripts = [['{"type":"reply","message":"Các nguyên nhân gồm:"}']]
    llm.streamScripts = [['Lá vàng do ', 'úng nước.']]
    const events = await collect(orch.handleChatStream('u1', 's1', 'vì sao lá vàng?'))
    const reset = events.findIndex((e) => e.type === 'reset')
    expect(reset).toBeGreaterThan(-1)
    const after = events.slice(reset + 1).filter((e) => e.type === 'token')
    expect(after).toEqual([{ type: 'token', text: 'Lá vàng do úng nước.' }])
  })

  it('sends the fallback as one token frame when the repair is empty', async () => {
    llm.jsonScripts = [['{"type":"reply","message":"Các nguyên nhân gồm:"}']]
    llm.streamScripts = [['']]
    const events = await collect(orch.handleChatStream('u1', 's1', 'vì sao lá vàng?'))
    const reset = events.findIndex((e) => e.type === 'reset')
    const after = events.slice(reset + 1).filter((e) => e.type === 'token')
    expect(after).toEqual([{ type: 'token', text: FALLBACK }])
    expect(doneOf(events).reply).toBe(FALLBACK)
  })

  it('does not reset when the repaired decision had emitted no fragment', async () => {
    llm.jsonScripts = [['{"type":"reply","message":""}']]
    llm.streamScripts = [['Lá vàng do úng nước.']]
    const events = await collect(orch.handleChatStream('u1', 's1', 'vì sao lá vàng?'))
    expect(events.some((e) => e.type === 'reset')).toBe(false)
    expect(events.filter((e) => e.type === 'token')).toEqual([{ type: 'token', text: 'Lá vàng do úng nước.' }])
  })

  it('resets after a parse failure that already emitted tokens, then streams the retry', async () => {
    // Attempt 1 opens the gate and emits text but the JSON never closes -> parse fails.
    llm.jsonScripts = [['{"type":"reply","message":"nửa chừng'], ['{"type":"reply","message":"ok"}']]
    const events = await collect(orch.handleChatStream('u1', 's1', 'hi'))
    const kinds = events.map((e) => e.type)
    expect(kinds.indexOf('reset')).toBeGreaterThan(kinds.indexOf('token'))
    expect(tokens(events)).toBe('nửa chừngok')
    expect(doneOf(events).reply).toBe('ok')
  })

  it('does not reset when the failed attempt emitted nothing', async () => {
    llm.jsonScripts = [['hoàn toàn không phải json'], ['{"type":"reply","message":"ok"}']]
    const events = await collect(orch.handleChatStream('u1', 's1', 'hi'))
    expect(events.some((e) => e.type === 'reset')).toBe(false)
    expect(doneOf(events).reply).toBe('ok')
  })

  it('falls back after two failed parse attempts', async () => {
    llm.jsonScripts = [['xxx'], ['{hỏng']]
    const events = await collect(orch.handleChatStream('u1', 's1', 'hi'))
    expect(tokens(events)).toBe(FALLBACK)
    expect(doneOf(events).reply).toBe(FALLBACK)
  })

  it('recovers with reset when duplicate message keys make streamed text diverge', async () => {
    llm.jsonScripts = [['{"message":"x","type":"reply","message":"xy"}']]
    const events = await collect(orch.handleChatStream('u1', 's1', 'hi'))
    expect(events.some((e) => e.type === 'reset')).toBe(true)
    expect(doneOf(events).reply).toBe('xy')
    const lastToken = events.filter((e) => e.type === 'token').pop()
    expect(lastToken).toEqual({ type: 'token', text: 'xy' })
  })

  it('streams the forced text answer when tool steps run out', async () => {
    const toolScript = '{"type":"tool","tool":"get_device_config","args":{"device_id":"d1"}}'
    llm.jsonScripts = [[toolScript], [toolScript], [toolScript]]
    llm.streamScripts = [['Trả lời ', 'cuối.']]
    const events = await collect(orch.handleChatStream('u1', 's1', 'kiểm tra liên tục'))
    expect(mcp.calls).toHaveLength(3)
    expect(tokens(events)).toBe('Trả lời cuối.')
    expect(doneOf(events).reply).toBe('Trả lời cuối.')
  })

  it('streams the summary after a free-text "có" on a pending sensor read', async () => {
    mcp.result = { text: 'soil_moisture=70', isError: false }
    // Offer path: the read is carried on a reply decision, so it's anchored, not run.
    llm.jsonScripts = [
      ['{"type":"reply","message":"Lá vàng có thể do úng nước.","tool":"get_latest_sensor","args":{"device_id":"esp32-01"}}'],
    ]
    await collect(orch.handleChatStream('u1', 's1', 'cây vàng lá'))
    expect(mcp.calls).toHaveLength(0)

    llm.streamScripts = [['Độ ẩm đất ', '70% — ổn.']]
    const events = await collect(orch.handleChatStream('u1', 's1', 'có'))
    expect(events).toContainEqual({
      type: 'tool_status',
      tool: 'get_latest_sensor',
      note: 'Đang đọc cảm biến (get_latest_sensor)…',
    })
    expect(mcp.calls).toHaveLength(1)
    expect(tokens(events)).toBe('Độ ẩm đất 70% — ổn.')
    expect(doneOf(events).reply).toBe('Độ ẩm đất 70% — ổn.')
    expect(deps.sessions.getPending('u1', 's1')).toBeUndefined()
  })

  it('executes a confirmed control action as a single token', async () => {
    llm.jsonScripts = [['{"type":"tool","tool":"set_pump","args":{"device_id":"d1","on":true}}']]
    await collect(orch.handleChatStream('u1', 's1', 'tưới đi'))
    const events = await collect(orch.handleChatStream('u1', 's1', 'có'))
    expect(mcp.calls).toHaveLength(1)
    expect(events.filter((e) => e.type === 'token')).toHaveLength(1)
    expect(doneOf(events).reply).toContain('Đã thực hiện')
  })

  it('cancels a pending action on "không" with a single token', async () => {
    llm.jsonScripts = [['{"type":"tool","tool":"set_pump","args":{"device_id":"d1","on":true}}']]
    await collect(orch.handleChatStream('u1', 's1', 'tưới đi'))
    const events = await collect(orch.handleChatStream('u1', 's1', 'không'))
    expect(mcp.calls).toHaveLength(0)
    expect(events.filter((e) => e.type === 'token')).toHaveLength(1)
    expect(doneOf(events).reply).toContain('Đã hủy')
  })

  it('propagates a mid-stream failure without remembering the turn', async () => {
    class AbortingLlm extends FakeStreamLlm {
      override async *completeJsonStream(): AsyncGenerator<string, void, unknown> {
        yield '{"type":"reply","message":"nửa'
        throw new Error('aborted')
      }
    }
    const aborting = new AbortingLlm()
    deps = makeDeps({ llm: aborting, mcp })
    orch = make(deps)
    await expect(collect(orch.handleChatStream('u1', 's1', 'hi'))).rejects.toThrow('aborted')
    expect(deps.sessions.getHistory('u1', 's1')).toHaveLength(0)
  })

  /** An MCP call that only settles when the turn is aborted, rejecting like a cancelled fetch. */
  function hangUntilAborted(signal: AbortSignal): Promise<McpToolResult> {
    return new Promise((_, reject) =>
      signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true }),
    )
  }

  it('stops without history when aborted during a confirmed sensor read', async () => {
    llm.jsonScripts = [
      ['{"type":"reply","message":"Lá vàng có thể do úng nước.","tool":"get_latest_sensor","args":{"device_id":"esp32-01"}}'],
    ]
    await collect(orch.handleChatStream('u1', 's1', 'lá vàng'))
    const before = deps.sessions.getHistory('u1', 's1').length
    const ac = new AbortController()
    mcp.callTool = async () => {
      setTimeout(() => ac.abort(), 5)
      return hangUntilAborted(ac.signal)
    }
    const events: ChatStreamEvent[] = []
    const run = (async () => {
      for await (const e of orch.handleChatStream('u1', 's1', 'có', { signal: ac.signal })) events.push(e)
    })()
    await expect(run).rejects.toThrow()
    expect(events.some((e) => e.type === 'done')).toBe(false)
    expect(deps.sessions.getHistory('u1', 's1')).toHaveLength(before)
  })
})

describe.each(IMPLS)('%s Orchestrator — abort and early exit', (impl, make) => {
  const tick = () => new Promise((r) => setTimeout(r, 30))

  function abortError(): Error {
    const e = new Error('aborted')
    e.name = 'AbortError'
    return e
  }

  function untilAborted(signal: AbortSignal): Promise<never> {
    return new Promise((_, reject) => {
      if (signal.aborted) return reject(abortError())
      signal.addEventListener('abort', () => reject(abortError()), { once: true })
    })
  }

  class HangingLlm extends FakeStreamLlm {
    streams = 0
    override async *completeJsonStream(
      _m: unknown,
      _s: unknown,
      _n: unknown,
      opts?: StreamOptions,
    ): AsyncGenerator<string, void, unknown> {
      this.streams++
      yield '{"type":"reply","message":"nửa'
      await untilAborted(opts!.signal!)
    }
  }

  it('stops without history or pending when aborted mid decision stream', async () => {
    const llm = new HangingLlm()
    const mcp = new FakeMcp()
    const deps = makeDeps({ llm, mcp })
    const orch = make(deps)
    const ac = new AbortController()
    const events: ChatStreamEvent[] = []
    const run = (async () => {
      for await (const e of orch.handleChatStream('u1', 's1', 'hi', { signal: ac.signal })) {
        events.push(e)
        if (e.type === 'token') ac.abort()
      }
    })()
    await expect(run).rejects.toThrow()
    const seen = events.length
    await tick()
    expect(events).toHaveLength(seen)
    expect(llm.streams).toBe(1)
    expect(mcp.calls).toHaveLength(0)
    expect(deps.sessions.getHistory('u1', 's1')).toHaveLength(0)
    expect(deps.sessions.getPending('u1', 's1')).toBeFalsy()
    expect(events.some((e) => e.type === 'done')).toBe(false)
  })

  it('stops without history or pending when aborted during a READ tool call', async () => {
    const ac = new AbortController()
    let toolCalls = 0
    const llm = new FakeStreamLlm()
    llm.jsonScripts = [['{"type":"tool","tool":"get_latest_sensor","args":{"device_id":"esp32-01"}}']]
    const mcp = new FakeMcp()
    mcp.callTool = async () => {
      toolCalls++
      return untilAborted(ac.signal)
    }
    const deps = makeDeps({ llm, mcp })
    const orch = make(deps)
    const events: ChatStreamEvent[] = []
    const run = (async () => {
      for await (const e of orch.handleChatStream('u1', 's1', 'đọc cảm biến', { signal: ac.signal })) {
        events.push(e)
        if (e.type === 'tool_status') setTimeout(() => ac.abort(), 5)
      }
    })()
    await run.catch(() => undefined)
    const seen = events.length
    await tick()
    expect(events).toHaveLength(seen)
    expect(events.some((e) => e.type === 'done')).toBe(false)
    expect(toolCalls).toBe(1)
    expect(llm.jsonStreamOpts).toHaveLength(1)
    expect(deps.sessions.getHistory('u1', 's1')).toHaveLength(0)
    expect(deps.sessions.getPending('u1', 's1')).toBeFalsy()
  })

  it('stops everything when the consumer returns early after the first token', async () => {
    const llm = new HangingLlm()
    const mcp = new FakeMcp()
    const deps = makeDeps({ llm, mcp })
    const orch = make(deps)
    const ac = new AbortController()
    const gen = orch.handleChatStream('u1', 's1', 'hi', { signal: ac.signal })
    const first = await gen.next()
    expect(first.value).toMatchObject({ type: 'token' })
    await gen.return(undefined)
    ac.abort()
    await tick()
    expect(llm.streams).toBe(1)
    expect(mcp.calls).toHaveLength(0)
    expect(deps.sessions.getHistory('u1', 's1')).toHaveLength(0)
    expect(deps.sessions.getPending('u1', 's1')).toBeFalsy()
    expect((await gen.next()).done).toBe(true)
  })
})

describe.each(IMPLS)('%s Orchestrator — buffered/stream equivalence', (_impl, make) => {
  const scenarios: Array<{ name: string; jsonScripts: string[][]; mcpText?: string }> = [
    {
      name: 'plain reply',
      jsonScripts: [['{"type":"reply","message":"Chào bạn!"}']],
    },
    {
      name: 'read tool then reply',
      jsonScripts: [
        ['{"type":"tool","tool":"get_device_config","args":{"device_id":"d1"}}'],
        ['{"type":"reply","message":"Ngưỡng là 75%."}'],
      ],
      mcpText: 'threshold=75',
    },
    {
      name: 'control tool confirmation',
      jsonScripts: [
        ['{"type":"tool","tool":"set_pump","args":{"device_id":"d1","on":true},"message":"Mình sẽ bật bơm."}'],
      ],
    },
    {
      name: 'reply carrying a sensor-read offer',
      jsonScripts: [
        ['{"type":"reply","message":"Lá vàng có thể do úng nước.","tool":"get_latest_sensor","args":{"device_id":"esp32-01"}}'],
      ],
    },
  ]

  for (const scenario of scenarios) {
    it(`produces identical results via both paths: ${scenario.name}`, async () => {
      const llm = new FakeStreamLlm()
      llm.jsonScripts = scenario.jsonScripts

      const mcpA = new FakeMcp()
      if (scenario.mcpText) mcpA.result = { text: scenario.mcpText, isError: false }
      const streamOrch = make(makeDeps({ llm, mcp: mcpA }))
      const events = await collect(streamOrch.handleChatStream('u1', 's1', 'câu hỏi'))
      const streamed = doneOf(events)

      llm.rewind()
      const mcpB = new FakeMcp()
      if (scenario.mcpText) mcpB.result = { text: scenario.mcpText, isError: false }
      const bufferedOrch = make(makeDeps({ llm, mcp: mcpB }))
      const buffered = await bufferedOrch.handleChat('u1', 's1', 'câu hỏi')

      expect(streamed.reply).toBe(buffered.reply)
      // Pending ids are random UUIDs; compare everything else.
      expect(streamed.pendingAction?.tool).toBe(buffered.pendingAction?.tool)
      expect(streamed.pendingAction?.summary).toBe(buffered.pendingAction?.summary)
      expect(streamed.pendingAction?.args).toEqual(buffered.pendingAction?.args)
      expect(tokens(events)).toBe(streamed.reply)
    })
  }
})

describe.each(IMPLS)('%s Orchestrator — handleChatStream reply notes and token cap', (_impl, make) => {
  const URL = 'https://ngheandost.gov.vn/quy-trinh'
  const REPLY = 'Khi dâu ra hoa, bổ sung acid Boric vào dung dịch dinh dưỡng từ 0,7 - 0,9 ppm.'
  const QUESTION = 'Nên bón phân gì cho dâu khi cây ra hoa?'
  const store = () => {
    const s = new InMemoryVectorStore()
    s.add([
      {
        id: `${URL}#6`,
        text: 'Bổ sung acid Boric vào dung dịch dinh dưỡng từ 0,7 - 0,9 ppm khi cây bắt đầu ra hoa, nhắc lại sau một tuần.',
        embedding: [1, 0, 0],
        metadata: { source_url: URL, category: 'grow' },
      },
    ])
    return s
  }

  it('streams the message, then sends the notes as one more token frame', async () => {
    const llm = new FakeStreamLlm()
    llm.jsonScripts = [['{"type":"reply","message":"Khi dâu ra hoa, bổ sung acid Boric ', 'vào dung dịch dinh dưỡng từ 0,7 - 0,9 ppm."}']]
    const events = await collect(make(makeDeps({ llm, store: store() })).handleChatStream('u1', 's1', QUESTION))
    const frames = events.filter((e): e is Extract<ChatStreamEvent, { type: 'token' }> => e.type === 'token').map((e) => e.text)
    expect(frames.at(-1)).toBe('\n\nNguồn tham khảo: ngheandost.gov.vn.')
    expect(frames.slice(0, -1).join('')).toBe(REPLY)
    expect(events.some((e) => e.type === 'reset')).toBe(false)
    expect(doneOf(events).reply).toBe(`${REPLY}\n\nNguồn tham khảo: ngheandost.gov.vn.`)
  })

  const frameTexts = (events: ChatStreamEvent[]) =>
    events.filter((e): e is Extract<ChatStreamEvent, { type: 'token' }> => e.type === 'token').map((e) => e.text)

  it('sends the notes and the offer question of a sensor-read offer as one remainder frame', async () => {
    const llm = new FakeStreamLlm()
    llm.jsonScripts = [
      [
        '{"type":"reply","message":"Khi dâu ra hoa, bổ sung acid Boric ',
        'vào dung dịch dinh dưỡng từ 0,7 - 0,9 ppm.","tool":"get_latest_sensor","args":{"device_id":"esp32-01"}}',
      ],
    ]
    const events = await collect(make(makeDeps({ llm, store: store() })).handleChatStream('u1', 's1', QUESTION))
    const frames = frameTexts(events)
    const last = frames.at(-1) ?? ''
    expect(frames.slice(0, -1).join('')).toBe(REPLY)
    expect(last.startsWith('\n\nNguồn tham khảo: ngheandost.gov.vn.\n\n')).toBe(true)
    expect(last).toMatch(/\(Có\/Không\)$/)
    expect(events.some((e) => e.type === 'reset')).toBe(false)
    expect(frames.join('')).toBe(doneOf(events).reply)
  })

  it('sends a repaired reply and its notes as one frame after the reset', async () => {
    const llm = new FakeStreamLlm()
    llm.jsonScripts = [['{"type":"reply","message":"Các nguyên nhân gồm:"}']]
    llm.streamScripts = [[REPLY]]
    const events = await collect(make(makeDeps({ llm, store: store() })).handleChatStream('u1', 's1', QUESTION))
    const reset = events.findIndex((e) => e.type === 'reset')
    expect(reset).toBeGreaterThan(-1)
    const after = frameTexts(events.slice(reset + 1))
    expect(after).toEqual([`${REPLY}\n\nNguồn tham khảo: ngheandost.gov.vn.`])
    expect(after.join('')).toBe(doneOf(events).reply)
  })

  it('gives the same noted reply through both paths', async () => {
    const llm = new FakeStreamLlm()
    llm.jsonScripts = [[JSON.stringify({ type: 'reply', message: REPLY })]]
    const streamed = doneOf(await collect(make(makeDeps({ llm, store: store() })).handleChatStream('u1', 's1', QUESTION)))
    llm.rewind()
    const buffered = await make(makeDeps({ llm, store: store() })).handleChat('u1', 's1', QUESTION)
    expect(streamed.reply).toBe(buffered.reply)
    expect(buffered.reply).toContain('Nguồn tham khảo: ngheandost.gov.vn.')
  })

  it('passes the cap to every streamed decision attempt', async () => {
    const llm = new FakeStreamLlm()
    llm.jsonScripts = [['{"type":"reply","message":"nửa chừng'], ['{"type":"reply","message":"ok"}']]
    await collect(make(makeDeps({ llm, decisionMaxTokens: 400 })).handleChatStream('u1', 's1', 'hi'))
    expect(llm.jsonStreamOpts.map((o) => o?.maxTokens)).toEqual([400, 400])
  })

  it('resets and falls back when both streamed attempts are cut off by the cap', async () => {
    const llm = new FakeStreamLlm()
    const capped = ['{"type":"reply","message":"Rệp hại dâu, nên luân phiên ', 'các hoạt chất để tránh kháng sinh;} <|im_start|> ', 'userório usuário não não']
    llm.jsonScripts = [capped, capped]
    const events = await collect(make(makeDeps({ llm, decisionMaxTokens: 400 })).handleChatStream('u1', 's1', 'rệp?'))
    expect(events.filter((e) => e.type === 'reset')).toHaveLength(2)
    const lastReset = events.map((e) => e.type).lastIndexOf('reset')
    expect(tokens(events.slice(lastReset + 1))).toBe(FALLBACK)
    expect(doneOf(events)).toEqual({ type: 'done', reply: FALLBACK, pendingAction: null })
  })
})
