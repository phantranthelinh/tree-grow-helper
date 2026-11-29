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
  ['s01-title', 'mo-dau', 1, 0.5], ['s03-local', 'mo-dau', 2, 1], ['s26-model-name', 'mo-dau', 2, 2],
  ['s04-next-word', 'rag', 3, 1], ['s05-train-or-read', 'rag', 3, 2], ['s06-rag', 'rag', 4, 1.5], ['s22-pipeline', 'rag', 2, 1.5],
  ['s07-ingest', 'nap-cat', 3, 1.5], ['s08-chunk', 'nap-cat', 3, 2], ['s09-embed', 'nap-cat', 4, 1.5],
  ['s10-hybrid', 'tim-ghep', 5, 2], ['s12-profile', 'tim-ghep', 4, 1.5], ['s13-sources', 'tim-ghep', 2, 1], ['s24-rag-types', 'tim-ghep', 2, 1],
  ['s23-beyond', 'he-thong', 2, 1], ['s29-decision', 'he-thong', 3, 1.5], ['s30-safety', 'he-thong', 4, 1.5],
  ['s18-eval', 'do-demo', 2, 1.5], ['s19-demo', 'do-demo', 0, 5], ['s20-still-wrong', 'do-demo', 2, 1.5], ['s21-recap', 'ket', 3, 1],
]

describe('gia-do deck shell', () => {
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
    expect(logic.shouldHandleKey({ ...base, key: 'n', target: { tagName: 'DIV', isContentEditable: true } })).toBe(false)
    expect(logic.shouldHandleKey({ ...base, ctrlKey: true, key: 'ArrowRight', target: null })).toBe(false)
  })

  it('matches the slide table', () => {
    expect(slides.map((s) => [s.id, s.part, s.steps, s.min])).toEqual(SLIDE_TABLE)
  })

  it('every slide has speaker notes', () => {
    for (const s of slides) expect(s.notes.trim().length).toBeGreaterThan(0)
  })

  it('has no external resources except Google Fonts', () => {
    const urls = [...html.matchAll(/\b(?:src|href)="(https?:[^"]+)"/g)].map((m) => m[1])
    for (const u of urls) expect(u).toMatch(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//)
  })

  it('slides 1-5 carry their pinned facts', () => {
    expect(text('s04-next-word')).toContain('minh hoạ')
    expect(text('s05-train-or-read')).toMatch(/không train/i)
    expect(text('s05-train-or-read')).toContain('3B')
  })

  it('slides 6-9 carry their pinned facts', () => {
    expect(text('s07-ingest')).toMatch(/người duyệt/)
    expect(text('s08-chunk')).toContain('600 ký tự')
    expect(text('s08-chunk')).toContain('gối 80')
    expect(text('s09-embed')).toContain('bge-m3')
    expect(text('s09-embed')).toContain('1024')
    expect(text('s09-embed')).toContain('minh hoạ')
  })

  it('slides 10-13 carry their pinned facts', () => {
    expect(text('s10-hybrid')).toContain('BM25')
    expect(text('s10-hybrid')).toContain('6-BAP')
    expect(notes('s10-hybrid')).toContain('MMR')
    for (const s of ['27–30°C', '22–24°C', 'ĐH Cần Thơ', 'VAAS', 'bản nháp']) expect(text('s12-profile')).toContain(s)
    expect(notes('s19-demo')).toContain('Nguồn tham khảo')
  })

  it('slides on the prompt and the guardrails carry their pinned facts', () => {
    expect(text('s12-profile')).toContain('7 ví dụ')
    expect(text('s23-beyond')).toMatch(/bật đèn/i)
    expect(text('s29-decision')).toContain('Có/Không')
    for (const s of ['часов', '小时', 'giờ']) expect(text('s23-beyond')).toContain(s)
  })

  it('every "slide N" points at the slide it means after renumbering', () => {
    const pos = (id: string): number => slides.findIndex((s) => s.id === id) + 1
    const refs = (s: string): number[] => [...s.matchAll(/[Ss]lide (\d+)/g)].map((m) => Number(m[1]))
    const found = Object.fromEntries(slides.map((s) => [s.id, refs(`${s.text} ${s.notes}`)]).filter(([, r]) => (r as number[]).length > 0))
    expect(found).toEqual({
      's05-train-or-read': [pos('s13-sources')],
      's06-rag': [pos('s12-profile')],
      's10-hybrid': [pos('s09-embed')],
      's12-profile': [pos('s06-rag'), pos('s06-rag')],
      's18-eval': [pos('s23-beyond'), pos('s23-beyond'), pos('s20-still-wrong')],
      's19-demo': [pos('s20-still-wrong')],
      's20-still-wrong': [pos('s23-beyond')],
    })
  })

  it('shows no PDF slips or unmarked foreign script on the slides', () => {
    expect(text('s06-rag')).toContain('22–24°C')
    expect(text('s06-rag')).not.toContain('22 nhiệt 24')
    expect(text('s12-profile')).not.toMatch(/0-0 giờ/)


  })

  it('slides 18, 20, 21 carry their pinned facts', () => {
    for (const s of ['12/12', '5/6', '6/6', 'chưa đo', 'một lần chạy']) expect(text('s18-eval')).toContain(s)
    expect(text('s20-still-wrong')).toMatch(/ra chợ/)
    for (const s of ['Model nhỏ, dữ liệu tốt', 'dùng RAG', 'fine-tune', 'Đo, đừng đoán']) expect(text('s21-recap')).toContain(s)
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
    expect(cfg.presets.map((p: { id: string }) => p.id)).toEqual(['bs-kb-temp', 'bs-kb-soak', 'bs-kb-banned', 'bs-kb-light', 'bs-water'])
    expect(cfg.presets.find((p: { id: string }) => p.id === 'bs-water').sides).toEqual(['right'])
    expect(cfg.bareSystemPrompt).toBe('Bạn là trợ lý nông nghiệp. Trả lời ngắn gọn bằng tiếng Việt.')
    const rec = JSON.parse(extractScriptBlock(html, 'demo-recordings'))
    expect(rec).toHaveProperty('left')
    expect(rec).toHaveProperty('right')
    expect(text('s19-demo')).toMatch(/RAG/)
    expect(text('s19-demo')).toMatch(/hồ sơ/)
    expect(text('s19-demo')).toMatch(/ví dụ mẫu/)
  })

  it('slide 18 grades both rounds with the same answer key', () => {
    const count = (s: string, needle: string) => s.split(needle).length - 1
    expect(count(text('s18-eval'), '6/6')).toBeGreaterThanOrEqual(2)
    expect(count(text('s18-eval'), '7/7')).toBeGreaterThanOrEqual(2)
    expect(text('s18-eval')).toMatch(/tiêu chí cũ/)
  })

  it('speaker notes claim only what the recordings and code show', () => {
    expect(notes('s19-demo')).not.toMatch(/27–30°C kèm dòng nguồn/)
    expect(notes('s23-beyond')).not.toMatch(/model sẽ khuyên bật đèn/)
  })

  it('loads Google Fonts without blocking the first render', () => {
    const head = html.slice(0, html.indexOf('</head>'))
    expect(head).not.toMatch(/<link[^>]+rel="stylesheet"[^>]+fonts\.googleapis\.com/)
    expect(html).toContain('fonts.googleapis.com/css2')
  })

  it('notes are complete and the talk runs about 30 minutes', () => {
    const total = slides.reduce((n, s) => n + s.min, 0)
    expect(total).toBeGreaterThanOrEqual(27)
    expect(total).toBeLessThanOrEqual(33)
    expect(total).toBe(33)
    for (const s of slides) expect(s.notes).not.toMatch(/TODO|tạm/i)
    expect(notes('s19-demo')).not.toMatch(/DEFAULT_PLANT=bean-sprout/)
    expect(notes('s19-demo')).toContain('npm start')
    expect(notes('s19-demo')).toMatch(/Enable CORS/)
  })

  it('embeds GSAP 3.13.0 and honours reduced motion', () => {
    expect(extractScriptBlock(html, 'gsap')).toContain('3.13.0')
    expect(html).toContain('prefers-reduced-motion')
    expect(html).toMatch(/<html lang="vi"/)
    expect(html).toMatch(/<title>RAG với bộ não AI<\/title>/)
  })
})

describe('gia-do deck makes a general point', () => {
  it('lists the parts in slide order and every slide names one of them', () => {
    const order = ['mo-dau', 'rag', 'nap-cat', 'tim-ghep', 'he-thong', 'do-demo', 'ket']
    const strip = [...html.matchAll(/<li data-part="([^"]+)">([^<]+)<\/li>/g)].map((m) => [m[1], m[2]])
    expect(strip).toEqual([['mo-dau', 'Mở đầu'], ['rag', 'RAG là gì'], ['nap-cat', 'Nạp &amp; cắt'], ['tim-ghep', 'Tìm &amp; ghép'], ['he-thong', 'Hệ thống'], ['do-demo', 'Đo &amp; demo'], ['ket', 'Kết']])
    expect(html).toContain("var PART_ORDER = ['mo-dau', 'rag', 'nap-cat', 'tim-ghep', 'he-thong', 'do-demo', 'ket']")
    const idx = slides.map((s) => order.indexOf(s.part))
    expect(idx.every((v, k) => v >= 0 && (k === 0 || v >= (idx[k - 1] as number)))).toBe(true)
  })

  it('frames the talk as RAG with the model chosen for the task', () => {
    expect(html).not.toContain('Không cần model mạnh')
    expect(text('s01-title')).toContain('Cho AI đọc trước khi trả lời')
    expect(text('s01-title')).not.toContain('Từ tài liệu đến câu trả lời')
    expect(text('s01-title')).toContain('RAG với bộ não AI')
    expect(text('s01-title')).not.toContain('RAG với model nhỏ')
    expect(text('s01-title')).toContain('Làm một model thông số thấp trả lời đúng nhờ dữ liệu: RAG từ nền tảng đến cách làm, và so với fine-tuning.')
    expect(section('s01-title')).toContain('<span class="nobr">fine-tuning.</span>')
    expect(rule('.nobr')).toContain('white-space: nowrap')
    expect(text('s03-local')).toContain('Model trên máy giữ dữ liệu, nhưng biết ít')
    expect(text('s03-local')).toContain('model nhỏ cộng RAG có đủ không')
    expect(text('s03-local')).not.toMatch(/\d/)
    expect(text('s21-recap')).toContain('Model nhỏ, dữ liệu tốt')
  })
})

describe('gia-do deck explains its guardrails', () => {
  it('calls them "rào chắn" and says what the foreign words mean', () => {
    expect(html).not.toMatch(/[Ll]an can/)
    expect(text('s19-demo')).toContain('rào chắn')
    expect(text('s23-beyond')).toContain('rào chắn')
  })
})

describe('gia-do deck reads on a projector', () => {
  const fontSize = (selector: string): number => Number(/font-size:\s*(\d+)px/.exec(rule(selector))?.[1])

  it('keeps the eyebrow only where it names something the title does not', () => {
    const dropped = ['s03-local', 's13-sources', 's19-demo', 's21-recap', 's26-model-name']
    for (const s of slides) expect([s.id, /class="eyebrow[\s"]/.test(section(s.id))]).toEqual([s.id, !dropped.includes(s.id)])
  })

  it('removes layers that only restate the content', () => {
    expect(html).not.toContain('s16-facts')
    expect(section('s18-eval')).not.toContain('s18-track')
    expect(builder('s18-eval')).not.toContain('s18-track')
    expect(section('s21-recap')).not.toMatch(/<small>|class="n"/)
    expect(section('s07-ingest')).not.toContain('<i>PDF</i>')
  })

  it('drops the card shell from the guardrail fixes and the takeaways', () => {
    expect(rule('.s21-takes li')).not.toMatch(/background|border/)
    expect(section('s23-beyond')).not.toContain('class="card')
  })

  it('marks dropped retrieval cards without dimming them', () => {
    expect(builder('s10-hybrid')).not.toMatch(/autoAlpha: 0\.\d/)
    expect(section('s10-hybrid')).toContain('data-out="0"')
    expect(builder('s10-hybrid')).toContain(`var cut = $$(el, '[data-k="cut"]')`)
    expect(extractScriptBlock(html, 'deck-slides')).not.toMatch(/\[[a-z-]+="[^"]*" [a-z-]+=/)
  })

  it('keeps the rejected fine-tune card at full contrast', () => {
    expect(builder('s05-train-or-read')).not.toMatch(/\.s05-card\.train'\), \{ autoAlpha/)
  })

  it('sets slide text at 15px or more, apart from demo controls and the deck chrome', () => {
    const exempt = new Set(['.deckbar', '.parts li', '.notes-panel h3', '.s06-tile .hit', '#s19-demo .s19-online', '.s19-presets .lbl', '.s19-btn small', '.s19-light', '.s19-tag', '.s19-settings label', '.s19-settings input'])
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
      for (const sel of ['.s01-seed ellipse', '.s01-node-lit', '.s01-edge-lit']) expect(rule(sel)).toContain('var(--bloom)')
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

describe('gia-do deck keeps bean sprouts to the demo', () => {
  it('talks about RAG, not about bean sprouts, outside the demo', () => {
    const framing = /<(h1|h2)[^>]*>[\s\S]*?<\/\1>|<p class="(eyebrow|lead|s12-banner)[^"]*">[\s\S]*?<\/p>/g
    for (const s of slides.filter((x) => x.id !== 's19-demo'))
      for (const m of section(s.id).matchAll(framing)) expect([s.id, plainText(m[0])]).not.toEqual([s.id, expect.stringMatching(/giá đỗ|ươm giá/i)])
    for (const id of ['s01-title', 's21-recap']) expect(text(id)).not.toMatch(/giá đỗ/i)
    expect(html).not.toContain('id="s02-question"')
    expect(html).not.toContain("Deck.register('s02-question'")
    expect(text('s18-eval')).toContain('Vòng mới nhất, model 3B đạt mọi tiêu chí')
    expect(text('s12-profile')).toContain('Khi nguồn mâu thuẫn, chọn số nào là việc của người duyệt, không phải của AI.')
    expect(notes('s19-demo')).toContain('Ủ giá đỗ cần nhiệt độ bao nhiêu?')
  })
})

describe('gia-do deck compares RAG with fine-tuning on one slide', () => {
  it('shows the fork and four criteria, the rest in the notes', () => {
    expect(html).not.toContain('id="s25-rag-vs-ft"')
    expect(html).not.toContain("Deck.register('s25-rag-vs-ft'")
    const rows = [
      ['Thay đổi gì', 'Trọng số model', 'Đề bài mỗi lượt hỏi'],
      ['Cập nhật kiến thức', 'Huấn luyện lại', 'Sửa tài liệu rồi nạp lại'],
      ['Truy nguồn', 'Không chỉ ra được', 'Ghi nguồn từng đoạn'],
      ['Mạnh ở', 'Cách nói, định dạng, giọng điệu', 'Kiến thức cụ thể, hay thay đổi'],
    ]
    for (const row of rows) for (const cell of row) expect(text('s05-train-or-read')).toContain(cell)
    for (const s of ['Train (fine-tune)', 'Cho đọc sách (RAG)', 'fine-tune cho cách nói, RAG cho kiến thức', 'chỉ dùng RAG và ví dụ mẫu']) expect(text('s05-train-or-read')).toContain(s)
    expect(text('s05-train-or-read')).toMatch(/không train/i)
    for (const s of ['Dữ liệu cần', 'Chi phí', 'Ảo giác', '/api/setup/rag/rebuild', 'src/agent/replyNotes.ts', 'src/domain/fewshot.ts']) expect(notes('s05-train-or-read')).toContain(s)
    expect([...section('s05-train-or-read').matchAll(/class="s25-row(?! head)/g)].length).toBe(4)
  })
})

describe('gia-do deck reads a model name and file on one slide', () => {
  /** Each `<div class="sNN-name" data-name>` row, with its `<code>` parts and separators read back in order. */
  const named = (id: string, cls: string): Array<[string, string]> =>
    [...section(id).matchAll(new RegExp(`<div class="${cls}" data-name="([^"]+)">([\\s\\S]*?)</div>`, 'g'))].map((m) => [
      m[1] as string,
      [...(m[2] as string).matchAll(/<code>([^<]+)<\/code>|<span class="s2[67]-sep">([^<]+)<\/span>/g)].map((p) => p[1] ?? p[2]).join(''),
    ])

  it('merges the name and the file slides', () => {
    expect(html).not.toContain('id="s27-model-file"')
    expect(html).not.toContain("Deck.register('s27-model-file'")
    expect(plainText(/<h2 class="slide-title">([\s\S]*?)<\/h2>/.exec(section('s26-model-name'))?.[1] ?? '')).toBe('Đọc tên file là biết model nặng bao nhiêu')
  })

  it('splits the project model name and its file path', () => {
    expect(named('s26-model-name', 's26-name')).toEqual([['Qwen2.5-3B-Instruct', 'Qwen2.5-3B-Instruct']])
    expect(named('s26-model-name', 's27-name')).toEqual([['Qwen/Qwen2.5-3B-Instruct-GGUF/qwen2.5-3b-instruct-q4_k_m.gguf', 'Qwen/Qwen2.5-3B-Instruct-GGUF/qwen2.5-3b-instruct-q4_k_m.gguf']])
    for (const s of ['3 tỷ tham số', 'Base', 'BF16', 'Q8_0', 'Q4_K_M', '16 bit', '8 bit', 'GB ≈ tỷ tham số × số bit ÷ 8',
      'Dự án dùng: bge-m3 để embedding, Qwen2.5-3B để trả lời.', 'Tên cho biết cỡ và kiểu model. Hợp việc hay không thì phải đo.'])
      expect(text('s26-model-name')).toContain(s)
    for (const s of ['gemma', 'Qwen3', 'Llama', 'mmproj']) expect(text('s26-model-name')).not.toContain(s)
  })

  it('keeps the other names and the measured file sizes in the notes', () => {
    for (const s of ['gemma-4-E2B-it', 'Qwen3-30B-A3B', 'MoE', 'huggingface.co/google/gemma-4-E2B-it', '634 553 760', '986 833 248', '2 104 932 768', '3 427 877 696', '4 920 739 168', 'LM Studio'])
      expect(notes('s26-model-name')).toContain(s)
  })
})

describe('gia-do deck ends on its own map', () => {
  it('lists the same pipeline stations on the map and in the recap', () => {
    const labels = (markup: string) => [...markup.matchAll(/class="s2[12]-st"[^>]*>([^<]+)/g)].map((m) => (m[1] as string).trim())
    expect(labels(section('s22-pipeline')).length).toBe(10)
    expect(labels(section('s21-recap'))).toEqual(labels(section('s22-pipeline')))
  })

  it('numbers every station that has a slide of its own', () => {
    const numbered = [...section('s22-pipeline').matchAll(/data-slide="([^"]+)"/g)].map((m) => m[1])
    expect(numbered).toEqual(['s07-ingest', 's08-chunk', 's09-embed', 's09-embed', 's10-hybrid', 's10-hybrid', 's12-profile', 's13-sources'])
  })
})

describe('gia-do deck explains the system around the model', () => {
  it('s29 shows one decision with three branches on bean sprout examples', () => {
    for (const s of ['Model chỉ chọn một trong hai', 'Trả lời', 'Đọc', 'Điều khiển',
      'Ngâm đỗ làm giá bao lâu là đúng?', 'Nhiệt độ buồng ươm thế nào?', 'Tưới khay giá esp32-01 trong 30 giây.',
      'Bạn xác nhận thực hiện: "Bật bơm nước thiết bị esp32-01"? (Có/Không)', '3 bước'])
      expect(text('s29-decision')).toContain(s)
    for (const s of ['src/agent/orchestrator.ts', 'src/agent/decision.ts', 'src/agent/streamParser.ts', 'src/agent/confirmation.ts', 'MAX_TOOL_STEPS', 'src/mcp/knownTools.ts'])
      expect(notes('s29-decision')).toContain(s)
  })

  it('s30 lists four safety layers in plain words', () => {
    expect(section('s30-safety').split('<aside')[0]?.match(/<li\b/g)?.length).toBe(4)
    for (const s of ['Thà hỏi thừa hơn chạy nhầm', '30 phút', 'yêu cầu mới', 'bịa']) expect(text('s30-safety')).toContain(s)
    for (const s of ['src/mcp/policy.ts', 'READ_PREFIXES', 'src/agent/confirmation.ts', 'PENDING_TTL_MS', 'sanitizeArgs', 'src/mcp/args.ts'])
      expect(notes('s30-safety')).toContain(s)
    expect(text('s30-safety')).not.toMatch(/sanitizeArgs|pendingAction|regex/)
  })

  it('every new builder ends on its last step label', () => {
    for (const [id, n] of [['s23-beyond', 2], ['s29-decision', 3], ['s30-safety', 4]] as const)
      for (let k = 0; k <= n; k++) expect(builder(id)).toContain(`'step${k}'`)
  })
})

describe('gia-do deck is the only deck and speaks only of bean sprouts', () => {
  it('never mentions strawberries, in slides, notes or paths', () => {
    expect(html).not.toMatch(/dâu|strawberry/i)
  })

  it('replaces the old developer deck', () => {
    expect(existsSync(fileURLToPath(new URL('../../docs/presentation/deck.html', import.meta.url)))).toBe(false)
  })
})

describe('gia-do deck notes and labels match what the slides show', () => {
  it('reads the recap notes as the takeaways on screen', () => {
    for (const s of ['Model nhỏ, dữ liệu tốt', 'Kiến thức hay đổi và cần nguồn thì dùng RAG', 'Đo, đừng đoán', 'Lĩnh vực nào cũng đi đúng các bước này']) expect(notes('s21-recap')).toContain(s)
    expect(notes('s21-recap')).not.toMatch(/giá đỗ/i)
  })

  it('keeps the old fork wording off the merged comparison slide', () => {
    for (const s of ['Cần GPU mạnh', 'Tài liệu sai thì sửa file rồi nạp lại', 'Thay đổi trọng số bên trong model']) expect(text('s05-train-or-read')).not.toContain(s)
    for (const s of ['Sửa chính bộ não', 'Đưa tài liệu vào lúc hỏi', 'Dự án không train']) expect(text('s05-train-or-read')).toContain(s)
  })

  it('says how many sample questions the eval uses', () => {
    expect(text('s18-eval')).toContain('12 câu hỏi mẫu')
  })

  it('keeps the notes to what the deck and the code show', () => {
    expect(notes('s05-train-or-read')).toContain('kể cả khi tìm đúng')
    expect(notes('s12-profile')).not.toMatch(/theo thứ tự/)
    expect(notes('s22-pipeline')).not.toContain('các slide sau quay lại')
  })

  it('labels the sample data without naming bean sprouts', () => {
    const labels: Array<[string, string]> = [['s06-rag', 'Kho giá đỗ'], ['s09-embed', 'Kho giá đỗ'], ['s12-profile', 'mẫu của giá đỗ'], ['s12-profile', 'Hồ sơ giá đỗ'], ['s23-beyond', 'giá đỗ tắt đèn']]
    for (const [id, s] of labels) expect([id, s, text(id).includes(s)]).toEqual([id, s, false])
  })
})
