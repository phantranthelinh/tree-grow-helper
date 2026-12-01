import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { config } from '../src/config'
import { loadProfile } from '../src/domain/profiles'
import { buildServer } from '../src/http/server'
import { type LabDeps, RagLab } from '../src/lab/lab'
import type { ChatMessage, LlmEngine } from '../src/llm'
import type { SourceDoc } from '../src/rag/ingestDocs'
import { AppState } from '../src/setup/state'

/** Bag-of-words hashed into 16 dims: texts sharing words land close together. */
function vec(text: string): number[] {
  const v = new Array(16).fill(0) as number[]
  for (const w of text.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (!w) continue
    const slot = [...w].reduce((a, c) => a + (c.codePointAt(0) ?? 0), 0) % 16
    v[slot] = (v[slot] ?? 0) + 1
  }
  return v
}

class FakeLlm implements LlmEngine {
  prompts: ChatMessage[][] = []
  embedCalls = 0
  async complete() {
    return ''
  }
  async completeJson() {
    return ''
  }
  async *completeStream(messages: ChatMessage[]) {
    this.prompts.push(messages)
    yield 'Ủ ở '
    yield '27–30°C.'
  }
  async *completeJsonStream() {
    yield ''
  }
  async embed(texts: string[]) {
    this.embedCalls++
    return texts.map(vec)
  }
}

const DOCS: SourceDoc[] = [
  {
    source_url: 'https://tapchi.vaas.vn/a.pdf',
    category: 'grow',
    title: 'Máy làm giá',
    plant: 'bean-sprout',
    text:
      'Nhiệt độ\n\nGiá đỗ ủ ở 27 - 30°C cho kết quả tốt nhất. Nhiệt độ quá cao làm giá nhiều rễ.\n\n' +
      'Nước tưới\n\nTưới mỗi 30 phút, mỗi lần 1 phút. Nước sạch giúp giá trắng.\n\n' +
      'Ngâm hạt đỗ xanh trong nước ấm 35°C khoảng bốn giờ trước khi ủ. '.repeat(6),
  },
  {
    source_url: 'https://s3-cdn.ninhbinh.gov.vn/b.pdf',
    category: 'safety',
    title: 'Nước kẹo',
    plant: 'bean-sprout',
    text: 'Nước kẹo chứa 6-BAP là chất cấm. Dùng lâu dài gây hại cho sức khỏe người tiêu dùng. Không dùng chất kích thích cho giá đỗ.',
  },
]

const dirs: string[] = []
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })))

function setup(engine: LlmEngine | null, overrides: Partial<LabDeps> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'lab-'))
  dirs.push(dir)
  const deps: LabDeps = {
    engine: () => engine,
    embedModel: () => 'fake-embed',
    profile: () => loadProfile('bean-sprout'),
    docs: () => DOCS,
    diseases: () => [],
    rag: { chunkSize: 200, chunkOverlap: 40, minChunkLen: 20, topK: 3, minScore: 0, relMargin: 0.15, mmrLambda: 0.7 },
    sharedCachePath: join(dir, 'shared.jsonl'),
    labCachePath: join(dir, 'lab.jsonl'),
    ...overrides,
  }
  const app = buildServer({ state: new AppState(), config, lab: new RagLab(deps) })
  return { app, deps, dir }
}

const chunkBody = { strategy: 'fixed', size: 200, overlap: 40 }
const searchBody = { ...chunkBody, strategy: 'recursive', question: 'Ủ giá đỗ nhiệt độ bao nhiêu?' }

function sseEvents(body: string): Array<{ event: string; data: any }> {
  return body
    .split('\n\n')
    .filter((f) => f.startsWith('event: '))
    .map((f) => {
      const [ev, data] = f.split('\n')
      return { event: ev!.slice(7), data: JSON.parse(data!.slice(6)) }
    })
}

describe('GET /lab', () => {
  it('serves the page, and its inline script parses', async () => {
    const { app } = setup(new FakeLlm())
    const res = await app.inject({ method: 'GET', url: '/lab' })
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toContain('text/html')
    expect(res.body).toContain('RAG Lab')
    const script = res.body.split('<script>')[1]!.split('</script>')[0]!
    expect(() => new Function(script)).not.toThrow()
  })
})

describe('GET /api/lab/info', () => {
  it('lists the reviewed documents with short source names and the retrieval knobs', async () => {
    const { app } = setup(new FakeLlm())
    const info = (await app.inject({ method: 'GET', url: '/api/lab/info' })).json()
    expect(info).toMatchObject({ ready: true, plant: 'bean-sprout', retrieval: { topK: 3, relMargin: 0.15 } })
    expect(info.sources.map((s: { short: string }) => s.short)).toEqual(['vaas.vn', 'ninhbinh.gov.vn'])
  })
})

describe('POST /api/lab/chunks', () => {
  it('chunks every document with the chosen strategy and reports the stats', async () => {
    const { app } = setup(new FakeLlm())
    const res = await app.inject({ method: 'POST', url: '/api/lab/chunks', payload: chunkBody })
    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body.docs).toHaveLength(2)
    expect(body.docs[0].chunks.length).toBeGreaterThan(2)
    expect(body.docs[0].chunks[1].overlapChars).toBeGreaterThan(0)
    expect(body.total.count).toBe(body.docs[0].stats.count + body.docs[1].stats.count)
  })

  it('works without an LLM except for semantic chunking, which needs embeddings', async () => {
    const { app } = setup(null)
    expect((await app.inject({ method: 'POST', url: '/api/lab/chunks', payload: chunkBody })).statusCode).toBe(200)
    const semantic = await app.inject({ method: 'POST', url: '/api/lab/chunks', payload: { ...chunkBody, strategy: 'semantic' } })
    expect(semantic.statusCode).toBe(503)
    expect(semantic.json()).toMatchObject({ error: 'not_configured' })
  })

  it('cuts semantic chunks from sentence embeddings', async () => {
    const { app } = setup(new FakeLlm())
    const res = await app.inject({ method: 'POST', url: '/api/lab/chunks', payload: { ...chunkBody, strategy: 'semantic' } })
    expect(res.statusCode).toBe(200)
    expect(typeof res.json().docs[0].threshold).toBe('number')
  })

  it('rejects an unknown strategy', async () => {
    const { app } = setup(new FakeLlm())
    const res = await app.inject({ method: 'POST', url: '/api/lab/chunks', payload: { ...chunkBody, strategy: 'magic' } })
    expect(res.statusCode).toBe(400)
  })
})

describe('POST /api/lab/search', () => {
  it('returns the picked chunks plus every candidate with its scores and outcome', async () => {
    const { app } = setup(new FakeLlm())
    const res = await app.inject({ method: 'POST', url: '/api/lab/search', payload: searchBody })
    expect(res.statusCode).toBe(200)
    const body = res.json()
    const picked = body.rows.filter((r: { outcome: string }) => r.outcome === 'picked')
    expect(picked).toHaveLength(body.chunks.length)
    expect(body.chunks.length).toBeLessThanOrEqual(3)
    expect(body.contextText).not.toBe('')
    expect(body.rows.some((r: { group: string }) => r.group === 'profile')).toBe(true)
    expect(body.rows[0]).toMatchObject({ label: expect.any(String), text: expect.any(String), fusedRank: 0 })
  })

  it('leaves the profile out when asked, so only document chunks compete', async () => {
    const { app } = setup(new FakeLlm())
    const body = (
      await app.inject({ method: 'POST', url: '/api/lab/search', payload: { ...searchBody, includeProfile: false } })
    ).json()
    expect(body.rows.every((r: { group: string }) => r.group === 'doc')).toBe(true)
  })

  it('builds each chunking config once, and writes vectors only to the lab cache', async () => {
    const llm = new FakeLlm()
    const { app, deps } = setup(llm)
    writeFileSync(deps.sharedCachePath!, '')
    await app.inject({ method: 'POST', url: '/api/lab/search', payload: searchBody })
    const afterFirst = llm.embedCalls
    await app.inject({ method: 'POST', url: '/api/lab/search', payload: { ...searchBody, mmr: false } })
    expect(llm.embedCalls).toBe(afterFirst + 1) // only the question
    expect(readFileSync(deps.sharedCachePath!, 'utf8')).toBe('')
    expect(existsSync(deps.labCachePath!)).toBe(true)
  })

  it('keeps only the eight most recently used chunking configs', async () => {
    let builds = 0
    const { app } = setup(new FakeLlm(), {
      docs: () => {
        builds++
        return DOCS
      },
    })
    const search = (size: number) => app.inject({ method: 'POST', url: '/api/lab/search', payload: { ...searchBody, size } })
    const sizes = [200, 250, 300, 350, 400, 450, 500, 550, 600]
    for (const size of sizes) await search(size)
    expect(builds).toBe(9)
    await search(600)
    expect(builds).toBe(9) // still held
    await search(200)
    expect(builds).toBe(10) // the oldest was dropped, so it is built again
  })

  it('needs a connected LLM', async () => {
    const { app } = setup(null)
    const res = await app.inject({ method: 'POST', url: '/api/lab/search', payload: searchBody })
    expect(res.statusCode).toBe(503)
  })
})

describe('POST /api/lab/answer', () => {
  it('with RAG, streams the prompt carrying the knowledge block, then the answer', async () => {
    const llm = new FakeLlm()
    const { app } = setup(llm)
    const res = await app.inject({ method: 'POST', url: '/api/lab/answer', payload: { ...searchBody, mode: 'rag' } })
    expect(res.headers['content-type']).toContain('text/event-stream')
    const events = sseEvents(res.body)
    expect(events.map((e) => e.event)).toEqual(['prompt', 'token', 'token', 'done'])
    const user = events[0]!.data.messages.at(-1).content as string
    expect(user).toContain('[Tri thức tham khảo về cây')
    expect(user).toContain('[Câu hỏi của người dùng]')
    expect(events[0]!.data.chunkIds.length).toBeGreaterThan(0)
    expect(events.at(-1)!.data.text).toBe('Ủ ở 27–30°C.')
  })

  it('without RAG, sends the bare question under the same system prompt', async () => {
    const llm = new FakeLlm()
    const { app } = setup(llm)
    await app.inject({ method: 'POST', url: '/api/lab/answer', payload: { ...searchBody, mode: 'rag' } })
    await app.inject({ method: 'POST', url: '/api/lab/answer', payload: { ...searchBody, mode: 'none' } })
    const [withRag, without] = llm.prompts
    expect(without![0]).toEqual(withRag![0])
    expect(without!.at(-1)).toEqual({ role: 'user', content: searchBody.question })
  })

  it('answers 503 before streaming when no LLM is connected', async () => {
    const { app } = setup(null)
    const res = await app.inject({ method: 'POST', url: '/api/lab/answer', payload: { ...searchBody, mode: 'none' } })
    expect(res.statusCode).toBe(503)
  })
})
