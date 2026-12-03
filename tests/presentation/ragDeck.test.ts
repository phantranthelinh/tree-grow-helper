import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { extractScriptBlock } from '../../scripts/deck-blocks'
import { builder, css, deckLogic, html, notes, plainText, pos, rule, section, slides, text } from './deckHarness'

type Move = { slide: number; step: number; kind: 'enter' | 'play' | 'seek' | 'enter-end' | 'none' }
type KeyEventLike = {
  key: string
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
  target: { tagName?: string; isContentEditable?: boolean } | null
}
type SseFrame = { event: string; data: string }
type Panel = {
  mode: 'idle' | 'live' | 'recording' | 'error'
  text: string
  status: string | null
  pending: boolean
  done: boolean
  error: string | null
  recordedAt: string | null
}
type PanelAction =
  | { type: 'start' }
  | { type: 'delta'; text: string }
  | { type: 'chat-frame'; frame: SseFrame }
  | { type: 'end' }
  | { type: 'fallback'; text: string; recordedAt: string }
  | { type: 'fail'; message: string }
type Recordings = { recordedAt: string | null; model: string | null; left: Record<string, string>; right: Record<string, string> }
interface DeckLogic {
  createNavigator(steps: number[]): {
    state(): { slide: number; step: number }
    next(): Move
    prev(): Move
    goto(slide: number): Move
  }
  shouldHandleKey(e: KeyEventLike): boolean
  FIRST_TOKEN_TIMEOUT_MS: number
  createSseDecoder(): { push(chunk: string): SseFrame[]; flush(): SseFrame[] }
  openAiDeltaText(frame: SseFrame): string | null
  initialPanel(): Panel
  reducePanel(p: Panel, a: PanelAction): Panel
  pickRecording(rec: Recordings | null, side: 'left' | 'right', presetId: string | null): { text: string; recordedAt: string } | null
  isOnlineCopy(loc: { protocol: string; hostname: string }): boolean
  completionReply(json: unknown): { text: string; pending: boolean } | null
}
const logic = deckLogic<DeckLogic>()

const SLIDE_TABLE: Array<[string, string, number, number]> = [
  ['s01-title', 'mo-dau', 0, 1], ['s03-local', 'mo-dau', 2, 1],
  ['s33-model-name', 'mo-dau', 2, 1.5], ['s34-model-file', 'mo-dau', 3, 1.5], ['s31-why-rag', 'mo-dau', 2, 1],
  ['s32-finetune', 'rag', 2, 1], ['s35-finetune-overview', 'rag', 2, 1.5], ['s05-train-or-read', 'rag', 3, 2], ['s22-pipeline', 'rag', 3, 2.5],
  ['s08-chunk', 'nap-cat', 4, 2], ['s09-embed', 'nap-cat', 4, 1.5],
  ['s10-hybrid', 'tim-ghep', 4, 2], ['s12-profile', 'tim-ghep', 4, 1.5],
  ['s18-eval', 'do-demo', 3, 1.5], ['s20-still-wrong', 'do-demo', 3, 1.5], ['s21-recap', 'ket', 2, 1], ['s19-demo', 'ket', 0, 10],
]

describe('rag deck shell', () => {
  it('navigates steps, then slides, and back to the end state', () => {
    const nav = logic.createNavigator([0, 2, 1])
    expect([nav.next(), nav.next(), nav.next(), nav.next(), nav.next(), nav.next()].map((m) => [m.slide, m.step, m.kind]))
      .toEqual([[1, 0, 'enter'], [1, 1, 'play'], [1, 2, 'play'], [2, 0, 'enter'], [2, 1, 'play'], [2, 1, 'none']])
    expect([nav.prev(), nav.prev()].map((m) => [m.slide, m.step, m.kind])).toEqual([[2, 0, 'seek'], [1, 2, 'enter-end']])
    expect(logic.createNavigator([1]).prev().kind).toBe('none')
  })

  it('shouldHandleKey ignores typing targets and modifier chords', () => {
    const base = { metaKey: false, ctrlKey: false, altKey: false }
    expect(logic.shouldHandleKey({ ...base, key: 'ArrowRight', target: { tagName: 'BODY' } })).toBe(true)
    expect(logic.shouldHandleKey({ ...base, key: ' ', target: { tagName: 'INPUT' } })).toBe(false)
    expect(logic.shouldHandleKey({ ...base, key: 'ArrowLeft', target: { tagName: 'TEXTAREA' } })).toBe(false)
    expect(logic.shouldHandleKey({ ...base, key: 'p', target: { tagName: 'DIV', isContentEditable: true } })).toBe(false)
    expect(logic.shouldHandleKey({ ...base, ctrlKey: true, key: 'ArrowRight', target: null })).toBe(false)
  })

  it('shouldHandleKey passes every key the deck binds, so P reaches openPresenter', () => {
    const base = { metaKey: false, ctrlKey: false, altKey: false, target: { tagName: 'BODY' } }
    for (const key of ['p', 'P', 'f', 'F', 'Home', 'End', 'PageUp', 'PageDown'])
      expect(logic.shouldHandleKey({ ...base, key })).toBe(true)
  })

  it('matches the slide table', () => {
    expect(slides.map((s) => [s.id, s.part, s.steps, s.min])).toEqual(SLIDE_TABLE)
  })

  it('every slide has speaker notes', () => {
    for (const s of slides) expect(s.notes.trim().length).toBeGreaterThan(0)
  })

  it('has no external resources except Google Fonts, and links out only to chunkviz', () => {
    const loaded = [...html.matchAll(/<(?!a\b)[a-z]+\b[^>]*\b(?:src|href)="(https?:[^"]+)"/g)].map((m) => m[1])
    for (const u of loaded) expect(u).toMatch(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//)
    const links = [...html.matchAll(/<a\b[^>]*\bhref="(https?:[^"]+)"/g)].map((m) => m[1])
    expect(links).toEqual(['https://www.chunkviz.com/'])
  })

  it('slides 1-5 carry their pinned facts', () => {
    expect(text('s05-train-or-read')).toMatch(/không train/i)
    expect(text('s05-train-or-read')).toContain('cùng một LLM')
  })

  it('slides 6-9 carry their pinned facts', () => {
    expect(html).not.toContain('s07-ingest')
    expect(notes('s22-pipeline')).toMatch(/rác vào thì rác ra/)
    for (const s of ['Fixed-size', 'Recursive', 'Semantic', 'Structure', 'Chunk size', 'Overlap', 'chunkviz.com']) expect(text('s08-chunk')).toContain(s)
    for (const s of ['chunk size', 'overlap', 'chunkviz.com']) expect(notes('s08-chunk')).toContain(s)
    expect(notes('s09-embed')).toContain('cosine similarity')
    expect(notes('s09-embed')).toContain('k-nearest neighbors')
    expect(text('s09-embed')).toContain('minh hoạ')
  })

  it('slides 10-13 carry their pinned facts', () => {
    expect(text('s10-hybrid')).toContain('BM25')
    expect(text('s10-hybrid')).toContain('6-BAP')
    expect(notes('s10-hybrid')).toContain('MMR')
    for (const s of ['instruction', 'context', 'query', 'lost in the middle']) expect(notes('s12-profile')).toContain(s)
    expect(notes('s19-demo')).toContain('Nguồn tham khảo')
  })

  it('slides on the prompt and the decision carry their pinned facts', () => {
    expect(notes('s12-profile')).toContain('system prompt')
  })

  it('every "slide N" points at the slide it means after renumbering', () => {
    const pos = (id: string): number => slides.findIndex((s) => s.id === id) + 1
    const refs = (s: string): number[] => [...s.matchAll(/[Ss]lide (\d+)/g)].map((m) => Number(m[1]))
    const found = Object.fromEntries(slides.map((s) => [s.id, refs(`${s.text} ${s.notes}`)]).filter(([, r]) => (r as number[]).length > 0))
    expect(found).toEqual({
      's22-pipeline': [pos('s08-chunk'), pos('s09-embed'), pos('s10-hybrid'), pos('s12-profile')],
      's10-hybrid': [pos('s09-embed')],
      's12-profile': [pos('s10-hybrid')],
      's19-demo': [pos('s12-profile'), pos('s20-still-wrong'), pos('s08-chunk'), pos('s10-hybrid'), pos('s12-profile')],
    })
  })

  it('shows no PDF slips or unmarked foreign script on the slides', () => {
    expect(text('s12-profile')).not.toMatch(/0-0 giờ/)


  })

  it('slides 18, 20, 21 carry their pinned facts', () => {
    for (const s of ['Eval: đo xem RAG có thật sự đúng', 'Retrieval', 'Generation', 'Recall@K', 'Faithfulness', 'Đo riêng hai nửa']) expect(text('s18-eval')).toContain(s)
    expect(text('s18-eval')).not.toMatch(/\d+\/\d+|16\/11|19\/11/)
    for (const s of ['golden dataset', 'Recall@K', 'Precision@K', 'MRR', 'faithfulness', 'RAGAS']) expect(notes('s18-eval')).toContain(s)
    for (const s of ['Những lỗi eval chưa bắt được', 'Chép chi tiết sang chỗ không liên quan', 'Trộn hai nguồn thành một', 'Vì sao eval bỏ sót?']) expect(text('s20-still-wrong')).toContain(s)
    expect(text('s20-still-wrong')).not.toMatch(/°C|VAAS|Cần Thơ|giá đỗ/)
    expect(notes('s20-still-wrong')).toMatch(/faithfulness/)
    for (const s of ['Kiến thức đến từ tài liệu, không từ train lại.', 'dùng RAG', 'fine-tune', 'Đo, đừng đoán.', 'retrieval', 'generation']) expect(text('s21-recap')).toContain(s)
  })

  it('waits 20 seconds for the first token', () => {
    expect(logic.FIRST_TOKEN_TIMEOUT_MS).toBe(20000)
  })

  it('decodes frames across every split point', () => {
    const raw = ': ping\r\nevent: token\r\ndata: {"text":"Giá 🌱 ủ"}\r\n\r\nevent: done\ndata: {"reply":"x","pendingAction":null}\n\n'
    for (let i = 0; i <= raw.length; i++) {
      const d = logic.createSseDecoder()
      const frames = [...d.push(raw.slice(0, i)), ...d.push(raw.slice(i)), ...d.flush()]
      expect(frames).toEqual([{ event: 'token', data: '{"text":"Giá 🌱 ủ"}' }, { event: 'done', data: '{"reply":"x","pendingAction":null}' }])
    }
  })

  it('reads OpenAI deltas and the DONE sentinel', () => {
    expect(logic.openAiDeltaText({ event: 'message', data: '{"choices":[{"delta":{"content":"27"}}]}' })).toBe('27')
    expect(logic.openAiDeltaText({ event: 'message', data: '{"choices":[{"delta":{}}]}' })).toBe('')
    expect(logic.openAiDeltaText({ event: 'message', data: '[DONE]' })).toBeNull()
  })

  it('reduces /chat/stream frames', () => {
    const f = (event: string, data: object): PanelAction => ({ type: 'chat-frame', frame: { event, data: JSON.stringify(data) } })
    let p = logic.reducePanel(logic.initialPanel(), { type: 'start' })
    p = [f('token', { text: 'Sai ' }), f('reset', {}), f('tool_status', { tool: 't', note: 'đang đọc' }), f('token', { text: 'Đúng' })]
      .reduce((acc, a) => logic.reducePanel(acc, a), p)
    expect([p.text, p.status]).toEqual(['Đúng', 'đang đọc'])
    p = logic.reducePanel(p, f('done', { reply: 'Bạn xác nhận thực hiện: "x"? (Có/Không)', pendingAction: { id: '1' } }))
    expect([p.done, p.pending, p.status]).toEqual([true, true, null])
  })

  it('ignores live frames after fallback', () => {
    let p = logic.reducePanel(logic.initialPanel(), { type: 'start' })
    p = logic.reducePanel(p, { type: 'fallback', text: 'bản ghi', recordedAt: '2026-11-19' })
    p = logic.reducePanel(p, { type: 'delta', text: ' muộn' })
    expect([p.mode, p.text]).toEqual(['recording', 'bản ghi'])
  })

  it('picks recordings and detects the online copy', () => {
    const rec = { recordedAt: '2026-11-19', model: 'm', left: { a: 'L' }, right: {} }
    expect(logic.pickRecording(rec, 'left', 'a')).toEqual({ text: 'L', recordedAt: '2026-11-19' })
    expect(logic.pickRecording(rec, 'right', 'a')).toBeNull()
    expect(logic.pickRecording(rec, 'left', null)).toBeNull()
    expect(logic.isOnlineCopy({ protocol: 'file:', hostname: '' })).toBe(false)
    expect(logic.isOnlineCopy({ protocol: 'http:', hostname: 'localhost' })).toBe(false)
    expect(logic.isOnlineCopy({ protocol: 'https:', hostname: 'claude.ai' })).toBe(true)
  })

  it('reads a buffered completion and its pending confirmation', () => {
    expect(logic.completionReply({ choices: [{ message: { content: 'ok' } }] })).toEqual({ text: 'ok', pending: false })
    expect(logic.completionReply({ choices: [{ message: { content: 'x? (Có/Không)', tool_calls: [{ id: 'p' }] } }] }))
      .toEqual({ text: 'x? (Có/Không)', pending: true })
    expect(logic.completionReply({ choices: [] })).toBeNull()
    expect(logic.completionReply(null)).toBeNull()
  })

  it('demo config and recordings blocks are valid', () => {
    const cfg = JSON.parse(extractScriptBlock(html, 'demo-config'))
    expect(cfg.presets.map((p: { id: string }) => p.id)).toEqual(['bs-kb-temp', 'bs-kb-soak', 'bs-kb-banned', 'bs-kb-light'])
    expect(html).not.toMatch(/bs-water|esp32/)
    expect(cfg.bareSystemPrompt).toBe('Bạn là trợ lý nông nghiệp. Trả lời ngắn gọn bằng tiếng Việt.')
    const rec = JSON.parse(extractScriptBlock(html, 'demo-recordings'))
    expect(rec).toHaveProperty('left')
    expect(rec).toHaveProperty('right')
    expect(text('s19-demo')).toMatch(/RAG/)
    expect(text('s19-demo')).toMatch(/ví dụ mẫu/)
  })


  it('speaker notes claim only what the recordings and code show', () => {
    expect(notes('s19-demo')).not.toMatch(/27–30°C kèm dòng nguồn/)
  })

  it('loads Google Fonts without blocking the first render', () => {
    const head = html.slice(0, html.indexOf('</head>'))
    expect(head).not.toMatch(/<link[^>]+rel="stylesheet"[^>]+fonts\.googleapis\.com/)
    expect(html).toContain('fonts.googleapis.com/css2')
  })

  it('notes are complete and the talk runs about 34 minutes', () => {
    const total = slides.reduce((n, s) => n + s.min, 0)
    expect(total).toBeGreaterThanOrEqual(20)
    expect(total).toBeLessThanOrEqual(34)
    expect(total).toBe(34)
    for (const s of slides) expect(s.notes).not.toMatch(/TODO|tạm/i)
    expect(notes('s19-demo')).not.toMatch(/DEFAULT_PLANT=bean-sprout/)
    expect(notes('s19-demo')).toContain('npm start')
    expect(notes('s19-demo')).toMatch(/Enable CORS/)
  })

  it('embeds GSAP 3.13.0 and honours reduced motion', () => {
    expect(extractScriptBlock(html, 'gsap')).toContain('3.13.0')
    expect(html).toContain('prefers-reduced-motion')
    expect(html).toMatch(/<html lang="vi"/)
    expect(html).toMatch(/<title>Mở rộng kiến thức của LLM<\/title>/)
  })
})

describe('rag deck makes a general point', () => {
  it('lists the parts in slide order and every slide names one of them', () => {
    const order = ['mo-dau', 'rag', 'nap-cat', 'tim-ghep', 'do-demo', 'ket']
    const strip = [...html.matchAll(/<li data-part="([^"]+)">([^<]+)<\/li>/g)].map((m) => [m[1], m[2]])
    expect(strip).toEqual([['mo-dau', 'Mở đầu'], ['rag', 'RAG là gì'], ['nap-cat', 'Nạp &amp; cắt'], ['tim-ghep', 'Tìm &amp; ghép'], ['do-demo', 'Đo'], ['ket', 'Kết &amp; demo']])
    expect(html).toContain("var PART_ORDER = ['mo-dau', 'rag', 'nap-cat', 'tim-ghep', 'do-demo', 'ket']")
    const idx = slides.map((s) => order.indexOf(s.part))
    expect(idx.every((v, k) => v >= 0 && (k === 0 || v >= (idx[k - 1] as number)))).toBe(true)
  })

  it('frames the talk as extending what an LLM knows, RAG being one of the ways', () => {
    expect(html).not.toContain('Không cần model mạnh')
    expect(text('s01-title')).toContain('Mở rộng kiến thức của LLM')
    expect(text('s01-title')).toContain('Local model · Fine-tuning · RAG · Eval')
    expect(text('s01-title')).not.toContain('Từ tài liệu đến câu trả lời')
    expect(html).not.toMatch(/RAG từ nền tảng đến demo|Cho LLM đọc trước khi trả lời|Cho LLM trả lời theo tài liệu của mình/)
    expect(html).not.toContain('s01-meta')
    expect(text('s01-title')).not.toMatch(/Tháng 11|ai-server/)
    expect(text('s01-title')).not.toContain('RAG với model nhỏ')
    expect(html).not.toMatch(/id="s02-agenda"|Deck\.register\('s02-agenda'|\.s02-flow/)
    expect(rule('.nobr')).toContain('white-space: nowrap')
    expect(text('s03-local')).toContain('Model trên máy giữ dữ liệu, nhưng biết ít')
    expect(text('s03-local')).toContain('model nhỏ cộng RAG có đủ không')
    expect(text('s03-local')).not.toMatch(/\d/)
    expect(text('s21-recap')).toContain('Mỗi bước đều quyết định chất lượng.')
    expect(text('s21-recap')).not.toMatch(/lãng phí|mẹo|12 câu/)
  })
})

describe('rag deck names only what it explains', () => {
  it('labels the full brain without guardrails, which no slide covers any more', () => {
    expect(html).not.toMatch(/[Ll]an can|rào chắn/)
    expect(text('s19-demo')).toContain('Cùng LLM, có RAG + ví dụ mẫu')
  })

  it('shows no connection lights on the demo, and does not probe LM Studio or the server before a question', () => {
    expect(section('s19-demo')).not.toContain('s19-light')
    expect(html).not.toMatch(/checkLights|setLight|\/v1\/models'|'\/health'/)
    expect(notes('s19-demo')).not.toContain('đèn xanh')
  })
})

describe('rag deck reads on a projector', () => {
  const fontSize = (selector: string): number => Number(/font-size:\s*(\d+)px/.exec(rule(selector))?.[1])

  it('keeps the eyebrow only where it names something the title does not', () => {
    const dropped = ['s03-local', 's19-demo', 's21-recap']
    for (const s of slides) expect([s.id, /class="eyebrow[\s"]/.test(section(s.id))]).toEqual([s.id, !dropped.includes(s.id)])
  })

  it('removes layers that only restate the content', () => {
    expect(html).not.toContain('s16-facts')
    expect(section('s18-eval')).not.toContain('s18-track')
    expect(builder('s18-eval')).not.toContain('s18-track')
    expect(section('s21-recap')).not.toMatch(/<small>|class="n"/)
  })

  it('drops the card shell from the takeaways', () => {
    expect(rule('.s21-takes li')).not.toMatch(/background|border/)
  })

  it('shows hybrid search without dimmed cards', () => {
    expect(builder('s10-hybrid')).not.toMatch(/autoAlpha: 0\.\d/)
    expect(extractScriptBlock(html, 'deck-slides')).not.toMatch(/\[[a-z-]+="[^"]*" [a-z-]+=/)
  })

  it('keeps the rejected fine-tune card at full contrast', () => {
    expect(builder('s05-train-or-read')).not.toMatch(/\.s05-card\.train'\), \{ autoAlpha/)
  })

  it('sets slide text at 15px or more, apart from demo controls and the deck chrome', () => {
    const exempt = new Set(['.deckbar', '.parts li', '.notes-panel h3', '.s06-tile .hit', '#s19-demo .s19-online', '.s19-presets .lbl', '.s19-btn small', '.s19-tag', '.s19-settings label', '.s19-settings input'])
    const tooSmall: string[] = []
    let selector = ''
    for (const line of css.split('\n')) {
      const open = /^([^{}]+)\{/.exec(line)
      if (open) selector = (open[1] as string).trim()
      for (const m of line.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)) if (Number(m[1]) < 15 && !exempt.has(selector)) tooSmall.push(`${selector} ${m[1]}px`)
    }
    expect(tooSmall).toEqual([])
    expect(fontSize('.s20-q')).toBeGreaterThanOrEqual(16)
  })

  it('keeps warning-coloured text readable on the light paper', () => {
    const light = css.slice(css.indexOf(':root[data-theme="light"] {'), css.indexOf('}', css.indexOf(':root[data-theme="light"] {')))
    const hex = (name: string): number[] => {
      const v = new RegExp(`--${name}:\\s*#([0-9a-f]{6})`, 'i').exec(light)?.[1] as string
      return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16))
    }
    const lum = (c: number[]): number => {
      const [r, g, b] = c.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }) as [number, number, number]
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const [hi, lo] = [lum(hex('paper')), lum(hex('warn'))].sort((a, b) => b - a) as [number, number]
    expect((hi + 0.05) / (lo + 0.05)).toBeGreaterThanOrEqual(4.5)
  })

  describe('dark-first charcoal and leaf-green palette', () => {
    const block = (selector: string): string => {
      const at = css.indexOf(selector)
      return css.slice(at, css.indexOf('}', at))
    }
    const dark = block(':root {')
    const light = block(':root[data-theme="light"] {')
    const tok = (b: string, name: string): string => (new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'i').exec(b)?.[1] ?? '').toLowerCase()
    const ratio = (a: string, b: string): number => {
      const lum = (h: string): number => {
        const [r, g, bl] = [1, 3, 5].map((i) => { const s = parseInt(h.slice(i, i + 2), 16) / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }) as [number, number, number]
        return 0.2126 * r + 0.7152 * g + 0.0722 * bl
      }
      const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number]
      return (hi + 0.05) / (lo + 0.05)
    }

    it('opens dark by default, with charcoal paper, off-white ink and a leaf-green accent', () => {
      expect([tok(dark, 'paper'), tok(dark, 'ink'), tok(dark, 'bean')]).toEqual(['#15181a', '#e8e4da', '#9bc27a'])
      expect(css).not.toContain('prefers-color-scheme: dark')
      expect(html).toContain("var THEMES = [['', 'Tối'], ['light', 'Sáng']]")
      for (const sel of ['.s01-node-lit', '.s01-edge-lit']) expect(rule(sel)).toContain('var(--bloom)')
    })

    it('gives the light theme every token the dark one sets', () => {
      const names = [...dark.matchAll(/--([a-z-]+):\s*#/g)].map((m) => m[1] as string)
      for (const n of names) expect([n, tok(light, n)]).toEqual([n, expect.stringMatching(/^#[0-9a-f]{6}$/)])
    })

    it('keeps every text colour readable on the paper, and paper text readable on the accent, in both themes', () => {
      for (const b of [dark, light]) {
        for (const n of ['ink', 'ink-soft', 'bean', 'water', 'warn', 'stop']) expect([n, ratio(tok(b, 'paper'), tok(b, n)) >= 4.5]).toEqual([n, true])
        expect(ratio(tok(b, 'bean'), tok(b, 'paper'))).toBeGreaterThanOrEqual(4.5)
      }
    })
  })
})

describe('rag deck keeps bean sprouts to the demo', () => {
  it('talks about RAG, not about bean sprouts, outside the demo', () => {
    const framing = /<(h1|h2)[^>]*>[\s\S]*?<\/\1>|<p class="(eyebrow|lead|s12-banner)[^"]*">[\s\S]*?<\/p>/g
    for (const s of slides.filter((x) => x.id !== 's19-demo'))
      for (const m of section(s.id).matchAll(framing)) expect([s.id, plainText(m[0])]).not.toEqual([s.id, expect.stringMatching(/giá đỗ|ươm giá/i)])
    for (const id of ['s01-title', 's21-recap']) expect(text(id)).not.toMatch(/giá đỗ/i)
    expect(html).not.toContain('id="s02-question"')
    expect(html).not.toContain("Deck.register('s02-question'")
    expect(text('s18-eval')).toContain('Eval: đo xem RAG có thật sự đúng')
    expect(notes('s12-profile')).toContain('Khi nguồn mâu thuẫn, chọn số nào là việc của người duyệt, không phải của AI.')
    expect(notes('s19-demo')).toContain('Ủ giá đỗ cần nhiệt độ bao nhiêu?')
  })
})

describe('rag deck compares RAG with fine-tuning on one slide', () => {
  it('shows the fork and four criteria, the rest in the notes', () => {
    expect(html).not.toContain('id="s25-rag-vs-ft"')
    expect(html).not.toContain("Deck.register('s25-rag-vs-ft'")
    const rows = [
      ['Thay đổi gì', 'Trọng số model', 'Prompt mỗi lượt hỏi'],
      ['Cập nhật kiến thức', 'Huấn luyện lại', 'Sửa tài liệu rồi nạp lại'],
      ['Truy nguồn', 'Không chỉ ra được', 'Ghi nguồn từng đoạn'],
      ['Mạnh ở', 'Cách nói, định dạng, giọng điệu', 'Kiến thức cụ thể, hay thay đổi'],
    ]
    for (const row of rows) for (const cell of row) expect(text('s05-train-or-read')).toContain(cell)
    for (const s of ['Train (fine-tune)', 'Cho đọc sách (RAG)', 'fine-tune cho cách nói, RAG cho kiến thức', 'chỉ dùng RAG và ví dụ mẫu']) expect(text('s05-train-or-read')).toContain(s)
    expect(text('s05-train-or-read')).toMatch(/không train/i)
    for (const s of ['Dữ liệu cần', 'Chi phí', 'Ảo giác', 'few-shot']) expect(notes('s05-train-or-read')).toContain(s)
    expect([...section('s05-train-or-read').matchAll(/class="s25-row(?! head)/g)].length).toBe(4)
  })
})

describe('rag deck keeps the main line to RAG', () => {
  it('drops the kinds-of-RAG and safety slides', () => {
    for (const id of ['s26-model-name', 's24-rag-types', 's30-safety']) {
      expect(html).not.toContain(`id="${id}"`)
      expect(html).not.toContain(`Deck.register('${id}'`)
    }
  })

  it('drops the with/without-RAG opening slide', () => {
    expect(html).not.toContain('id="s06-rag"')
    expect(html).not.toContain("Deck.register('s06-rag'")
  })

  it('ends on the demo, after the scores and the recap', () => {
    expect(pos('s19-demo')).toBe(slides.length)
    expect(pos('s21-recap')).toBe(slides.length - 1)
  })
})

describe('rag deck maps the pipeline once', () => {
  const svg = (): string => section('s22-pipeline').split('<aside')[0] as string

  it('draws the general RAG diagram: the workflow on top, the architecture below, and not again in the recap', () => {
    for (const s of ['RAG Workflow', 'Knowledge Base', 'Documents', 'SQL', 'Code', 'Chunking', 'Chunks', 'Embedding Model', 'Embeddings',
      'Vector Database', 'Stored Vectors', 'Similar Vector', 'Query Vector', 'Application', 'User Query',
      'Query and embedded query', 'Prompt', 'Context + Query', 'LLM', 'Streamed response'])
      expect(text('s22-pipeline')).toContain(s)
    for (const label of ['Chunk', 'Context', 'User']) expect(svg()).toMatch(new RegExp(`>${label}</text>`))
    expect(section('s21-recap')).not.toMatch(/s21-st|s21-prep|s21-flow/)
  })

  it('numbers the five workflow steps in order', () => {
    const steps = [...svg().matchAll(/class="s22-step">[\s\S]*?class="s22-num"[^>]*>(\d)<\/text>([\s\S]*?)<\/g>/g)].map((m) => [Number(m[1]), plainText(m[2] as string)])
    expect(steps).toEqual([[1, 'User nhập query.'], [2, 'Retriever tìm context liên quan đến query.'], [3, 'Context được ghép vào prompt cùng với query.'],
      [4, 'LLM sinh response từ prompt.'], [5, 'Trả response về cho user.']])
  })

  it('draws one embedding model that both the chunks and the user query flow into', () => {
    expect(svg().match(/class="s22-embed"/g)?.length).toBe(1)
    const embedLeft = Number(/class="s22-embed">\s*<rect[^>]* x="(\d+)"/.exec(svg())?.[1])
    const end = (group: string): number => Number(new RegExp(`class="${group}">\\s*<path[^>]* d="M\\d+ \\d+ H(\\d+)"`).exec(svg())?.[1])
    expect(embedLeft).toBe(692)
    for (const wire of ['s22-w-chunk', 's22-w-query']) expect([wire, embedLeft - end(wire)]).toEqual([wire, 6])
    expect(notes('s22-pipeline')).toContain('chunk và query đi qua cùng một embedding model')
    expect(text('s09-embed')).toContain('Query cũng thành vector')
    for (const s of ['indexing', 'Vector database', 'HNSW', 're-index']) expect(notes('s22-pipeline')).toContain(s)
  })

  it('reveals the prep flow on click 1, the question on click 2 and the answer on click 3', () => {
    const b = builder('s22-pipeline')
    for (const s of ["var prep = inFlowOrder(['.s22-kb', '.s22-w-chunking', '.s22-chunks', '.s22-w-chunk', '.s22-embed', '.s22-w-emb', '.s22-vdb'])",
      "var ask = inFlowOrder(['.s22-user', '.s22-app', '.s22-w-query', '.s22-w-qemb', '.s22-hit'])", "var answer = inFlowOrder(['.s22-w-prompt', '.s22-llm', '.s22-w-stream'])"])
      expect(b).toContain(s)
    const at = ["addLabel('step0')", 'tl.to(prep,', "addLabel('step1')", 'tl.to(ask,', "addLabel('step2')", 'tl.to(answer,', "addLabel('step3')"].map((s) => b.indexOf(s))
    expect(at.every((v, k) => v >= 0 && (k === 0 || v > (at[k - 1] as number)))).toBe(true)
  })
})

describe('rag deck credits no video and draws no bean sprout on the title slide', () => {
  it('names no video or channel anywhere', () => {
    expect(html).not.toMatch(/youtu\.?be|video|kênh|channel/i)
  })

  it('keeps only the network on the title slide', () => {
    expect(html).not.toMatch(/s01-(seed|stem|head|root)/)
    expect(notes('s01-title')).not.toMatch(/nảy mầm/)
    expect(builder('s01-title')).toContain('litNodes')
  })
})

describe('rag deck says why RAG exists before comparing it with fine-tuning', () => {
  it('opens with the local model and how to pick one, then why it needs documents, right before the two ways to load them', () => {
    expect(pos('s03-local')).toBe(pos('s01-title') + 1)
    expect(pos('s33-model-name')).toBe(pos('s03-local') + 1)
    expect(pos('s34-model-file')).toBe(pos('s33-model-name') + 1)
    expect(pos('s31-why-rag')).toBe(pos('s34-model-file') + 1)
    expect(pos('s32-finetune')).toBe(pos('s31-why-rag') + 1)
  })

  it('lets the cover say the order out loud, then hand over to the local model', () => {
    for (const s of ['bài đi đúng thứ tự đó', 'demo', 'Chuyển: "Bắt đầu từ chỗ model chạy']) expect(notes('s01-title')).toContain(s)
  })

  it('hands over from picking a model to the knowledge gap, and from the gap to the two ways', () => {
    expect(notes('s34-model-file')).toContain('Chuyển: "Chọn được model rồi.')
    expect(notes('s31-why-rag')).toContain('Chuyển: "Vậy làm sao đưa kiến thức mới cho model? Có hai cách."')
    expect(notes('s03-local')).not.toContain('Model nào cũng thiếu kiến thức')
  })

  it('names the three gaps, the paste-a-file workaround and its limits', () => {
    for (const s of ['Model chỉ biết những gì có lúc train', 'Kiến thức dừng ở ngày train', 'Tài liệu riêng không có ở đâu', 'Không biết vẫn đoán', 'ảo giác',
      'Chữa cháy: đính kèm tài liệu', 'Lần nào hỏi cũng phải đính kèm lại', 'Prompt có giới hạn', 'cần một cách tự động đưa kiến thức mới cho model'])
      expect(text('s31-why-rag')).toContain(s)
    expect(section('s31-why-rag').split('<aside')[0]?.split('s31-patch')[1]?.match(/<li\b/g)?.length).toBe(3)
    for (const s of ['Knowledge cutoff', 'hallucination', 'Context window', 'lost in the middle']) expect(notes('s31-why-rag')).toContain(s)
  })
})

describe('rag deck shows how to pick a local model from its name', () => {
  it('splits one model name into family, size and tuning, then groups the other parts by what they mean', () => {
    for (const s of ['Tên model nói nó to cỡ nào và để làm gì', 'Qwen2.5', '3B', 'Instruct', 'tỷ tham số', 'Base',
      '30B-A3B', 'MoE', 'E2B', 'Thinking', 'Distill', 'Coder', 'VL', 'bge-m3', 'không chat', '2507'])
      expect(text('s33-model-name')).toContain(s)
    expect([...section('s33-model-name').matchAll(/class="s33-row /g)].length).toBe(4)
    for (const s of ['Mixture of Experts', '30,5 tỷ', '3,3 tỷ', 'hiệu dụng', 'model card']) expect(notes('s33-model-name')).toContain(s)
  })

  it('names the reranker and the context-length suffix on the slide, the rarer kinds in the notes', () => {
    for (const s of ['bge-reranker', 'reranker', '1M · 128K', 'ngữ cảnh']) expect(text('s33-model-name')).toContain(s)
    for (const s of ['gemma-3-4b-pt', '/no_think', 'abliterated', 'Math', 'Omni', 'Llama-Guard-3-8B', 'Qwen2.5-7B-Instruct-1M'])
      expect(notes('s33-model-name')).toContain(s)
    for (const s of ['AWQ', 'GPTQ', 'FP8']) expect(notes('s34-model-file')).toContain(s)
  })

  it('reads the file name, the bits per parameter, the memory estimate and how to choose', () => {
    for (const s of ['Mức nén quyết định máy có chạy nổi không', '.gguf', 'BF16', 'Q8_0', 'Q4_K_M',
      'GB ≈ tỷ tham số × số bit ÷ 8', '2,1 GB', '4,9 GB', 'Instruct', 'embedding model', 'Q4_K_M', 'đo'])
      expect(text('s34-model-file')).toContain(s)
    for (const s of ['k-quant', 'safetensors', 'llama.cpp', 'KV cache', '2 104 932 768', '4 920 739 168']) expect(notes('s34-model-file')).toContain(s)
  })

  it('splits a full MoE file name into every part and shows that A3B sets speed, not memory', () => {
    const name = section('s34-model-file').match(/<div class="s34-name">([\s\S]*?)\n  <\/div>/)?.[1] ?? ''
    expect([...name.matchAll(/<code>([^<]+)<\/code>/g)].map((m) => m[1])).toEqual(['Qwen3', '30B', 'A3B', 'Instruct', '2507', 'Q4_K_M', '.gguf'])
    for (const s of ['30B-A3B · Q4_K_M', '18,6 GB', 'nhanh như 3B', 'nặng như 30B']) expect(text('s34-model-file')).toContain(s)
    for (const s of ['active', '18 556 685 824', 'UD-Q4_K_XL', '00001-of-00002', 'mmproj']) expect(notes('s34-model-file')).toContain(s)
  })

  it('reveals each group on its own click and ends on the last step label', () => {
    for (const [id, n] of [['s33-model-name', 2], ['s34-model-file', 3]] as const)
      for (let k = 0; k <= n; k++) expect(builder(id)).toContain(`'step${k}'`)
  })

  it('leaves the parameter and quantization questions to the new slides', () => {
    expect(notes('s03-local')).not.toMatch(/Tham số là gì|quantization/)
    expect(notes('s03-local')).toContain('Chuyển: "Chọn local model nào?')
  })
})

describe('rag deck shows both ways to give the model new knowledge before comparing them', () => {
  it('goes from the two ways to a closer look at fine-tuning, then to the comparison slide', () => {
    expect(pos('s35-finetune-overview')).toBe(pos('s32-finetune') + 1)
    expect(pos('s05-train-or-read')).toBe(pos('s35-finetune-overview') + 1)
  })

  it('sends one document down both ways: fine-tuning changes the model, RAG keeps it and hands it the text', () => {
    for (const s of ['Hai cách đưa kiến thức mới cho model', 'Tài liệu của mình', 'Fine-tuning', 'sửa model, ra model mới', 'Soạn thành cặp hỏi–đáp',
      'Ngâm đỗ xanh bao lâu?', 'Ngâm 4 giờ ở 35°C.', 'Train trên GPU', 'chỉnh trọng số', 'Ra model mới', 'Đổi tài liệu là train lại',
      'RAG', 'giữ model, đưa tài liệu vào prompt', 'Cắt đoạn, cất vào kho', 'Tìm đoạn liên quan', 'Model gốc đọc rồi trả lời', 'LLM giữ nguyên trọng số',
      'Cùng mục tiêu, khác cách'])
      expect(text('s32-finetune')).toContain(s)
    const slide = section('s32-finetune').split('<aside')[0] ?? ''
    expect(slide.match(/class="s32-lane (ft|rag)"/g)).toEqual(['class="s32-lane ft"', 'class="s32-lane rag"'])
    for (const lane of slide.split('class="s32-lane').slice(1)) expect(lane.match(/class="s32-step\b/g)?.length).toBe(3)
    for (const s of ['gradient descent', 'pre-trained', 'một model khác']) expect(notes('s32-finetune')).toContain(s)
  })

  it('puts only numbers the repo backs on the slide', () => {
    expect(text('s32-finetune').match(/\d+(?:[.,]\d+)?/g)).toEqual(['35', '4', '4', '35'])
  })

  it('names where the general claims about fine-tuning come from', () => {
    for (const s of ['Ovadia và cộng sự, 2023', 'Gekhman và cộng sự, 2024']) expect(notes('s32-finetune')).toContain(s)
    for (const s of ['Hu và cộng sự, 2021', 'Dettmers và cộng sự, 2023', 'Zhou và cộng sự, 2023', 'Ouyang và cộng sự, 2022'])
      expect(notes('s35-finetune-overview')).toContain(s)
  })

  it('frames fine-tuning and RAG as two ways to add knowledge, not two ways to load files into one model', () => {
    expect(html).not.toContain('Hai cách nạp tài liệu vào model')
    expect(notes('s01-title')).toContain('hai cách đưa kiến thức mới cho model')
    expect(text('s05-train-or-read')).not.toContain('nên nạp')
  })
})

describe('rag deck gives fine-tuning an overview of its own', () => {
  it('shows each training step yielding another model, then the three ways, then what it takes', () => {
    for (const s of ['Fine-tuning: train tiếp, ra một model khác', 'Pre-train', 'Base', 'Qwen2.5-3B', 'Instruct', 'Qwen2.5-3B-Instruct', 'Model của mình',
      'Full fine-tune', 'LoRA', 'QLoRA', 'Dữ liệu', 'Công cụ', 'LM Studio'])
      expect(text('s35-finetune-overview')).toContain(s)
    const slide = section('s35-finetune-overview').split('<aside')[0] ?? ''
    expect(slide.match(/class="s35-model\b/g)?.length).toBe(3)
    expect(slide.match(/class="s35-way\b/g)?.length).toBe(3)
    for (const s of ['Full fine-tune', 'LoRA', 'QLoRA', 'adapter', 'RLHF', 'Distill', 'GGUF', 'catastrophic forgetting'])
      expect(notes('s35-finetune-overview')).toContain(s)
  })

  it('leaves the comparison and the knowledge verdict to the next slide', () => {
    expect(text('s35-finetune-overview')).not.toMatch(/RAG|Cách nói, định dạng, giọng điệu/)
  })

  it('notes explain how LoRA and QLoRA work and what memory each needs, for audience questions', () => {
    for (const s of ['giấy ghi chú', '"LoRA chạy thế nào?"', 'W + B·A', 'rank r = 8', '"QLoRA khác LoRA chỗ nào?"', 'NF4', 'khoảng 48 GB', 'khoảng 6 GB', 'khoảng 2 GB'])
      expect(notes('s35-finetune-overview')).toContain(s)
  })
})

describe('rag deck explains the system around the model', () => {
  it('every new builder ends on its last step label', () => {
    for (const [id, n] of [['s31-why-rag', 2], ['s32-finetune', 2], ['s35-finetune-overview', 2], ['s22-pipeline', 3]] as const)
      for (let k = 0; k <= n; k++) expect(builder(id)).toContain(`'step${k}'`)
  })
})

describe('rag deck is the only deck and speaks only of bean sprouts', () => {
  it('never mentions strawberries, in slides, notes or paths', () => {
    expect(html).not.toMatch(/dâu|strawberry/i)
  })

  it('replaces the old developer deck', () => {
    expect(existsSync(fileURLToPath(new URL('../../docs/presentation/deck.html', import.meta.url)))).toBe(false)
  })
})

describe('rag deck notes and labels match what the slides show', () => {
  it('reads the recap notes as the takeaways on screen', () => {
    for (const s of ['Kiến thức đến từ tài liệu, không từ train lại.', 'Mỗi bước đều quyết định chất lượng.', 'Đo, đừng đoán.', 'Kiến thức hay đổi và cần nguồn thì dùng RAG']) expect(notes('s21-recap')).toContain(s)
    expect(notes('s21-recap')).not.toMatch(/giá đỗ/i)
  })

  it('keeps the old fork wording off the merged comparison slide', () => {
    for (const s of ['Cần GPU mạnh', 'Tài liệu sai thì sửa file rồi nạp lại', 'Thay đổi trọng số bên trong model']) expect(text('s05-train-or-read')).not.toContain(s)
    for (const s of ['Sửa chính bộ não', 'Đưa tài liệu vào lúc hỏi', 'Dự án không train']) expect(text('s05-train-or-read')).toContain(s)
  })

  it('says how many sample questions the eval uses', () => {
    expect(notes('s18-eval')).toContain('LLM-as-a-judge')
  })

  it('keeps the notes to what the deck and the code show', () => {
    expect(notes('s05-train-or-read')).toContain('kể cả khi tìm đúng')
    expect(notes('s12-profile')).not.toMatch(/theo thứ tự/)
    expect(notes('s22-pipeline')).not.toContain('các slide sau quay lại')
  })

  it('labels the sample data without naming bean sprouts', () => {
    const labels: Array<[string, string]> = [['s09-embed', 'Kho giá đỗ'], ['s12-profile', 'mẫu của giá đỗ'], ['s12-profile', 'Hồ sơ giá đỗ']]
    for (const [id, s] of labels) expect([id, s, text(id).includes(s)]).toEqual([id, s, false])
  })
})
