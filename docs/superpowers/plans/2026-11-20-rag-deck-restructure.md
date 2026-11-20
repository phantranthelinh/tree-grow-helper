# RAG-first Deck Restructure Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the 17-slide deck into the approved 19-slide talk "Từ tài liệu đến câu trả lời: RAG với model nhỏ", with RAG as the spine and bean sprouts only as the worked example.

**Architecture:** Edit the existing single-file deck in place. Existing slides keep their ids and builders; three old slides come back from git (`b328740`), three non-RAG slides merge into one new slide, two slides are new. Every task changes `docs/presentation/gia-do-deck.html` and pins what it changed in `tests/presentation/giaDoDeck.test.ts`.

**Tech Stack:** hand-written HTML/CSS, GSAP 3.13.0 inlined, vitest + `node:vm` for deck logic, Playwright browser tool for visual checks.

**Spec:** `docs/superpowers/specs/2026-11-20-rag-deck-restructure-design.md`

## Global Constraints

- Files: deck `docs/presentation/gia-do-deck.html`, tests `tests/presentation/giaDoDeck.test.ts`. No change under `src/**`, no new dependency, demo logic and `demo-recordings` untouched.
- Old slide source: `git show b328740:docs/presentation/gia-do-deck.html` holds sections `s08-chunk`, `s11-select`, `s13-sources`, their CSS blocks (`/* 8 · chunking */`, `/* 11 · selection */`, `/* 13 · sources */`) and builders `Deck.register('s08-chunk' | 's11-select' | 's13-sources', …)`.
- Copy: Vietnamese, formal register, no casual phrasing. Use "rào chắn" (never "lan can") and "model" (never "mô hình"). The string "Không cần model mạnh" must not appear anywhere.
- Every number on a slide traces to a repo file named in that slide's notes, or sits under a visible "minh hoạ" label. No cost or speed figures.
- Projector rules, enforced by the existing `gia-do deck reads on a projector` tests:
  - Slide CSS font sizes are 15px or more, except the exempt selectors already listed in that test.
  - No card shells (border plus background) around text-only groups.
  - No bars that are full in every row.
  - Nothing dimmed below readable contrast.
  - An eyebrow only where it names a technique the title does not.
- Every "slide N" in slide text and notes must equal the target's position. The `every "slide N" points at…` test computes targets with `pos(id)`. After any insert or removal, update the numbers in the deck and the expected id map in that test.
- Every slide keeps `<aside class="notes" data-min>` with "Mở", "Ý chính", "Nguồn". The final total is 30.5 minutes.
- The deck file is LF. Never run `git stash` on it: `core.autocrlf=true` rewrites it to CRLF. Never put `\s` inside a JS template literal in tests, because it silently becomes `s`. Use `indexOf` slicing, as `section()` does.
- When a builder is removed, check whether a helper declared between builders (like `shake`) is still used. Removing a used one breaks every later builder at runtime, and vitest does not run builders.

**Browser check.** Each task runs this with `mcp__plugin_nod-workflow_browser__browser_run_code_unsafe`, setting `IDS` to the slides it touched (Task 8: all).
- It loads each slide at its end state, with reduced motion, in light and dark.
- It returns, per slide: page errors, content text under 15px, contrast below 4.5:1 (3:1 for large text), and elements overflowing the slide.
- It saves a screenshot per slide, and the executor looks at each one.

```js
async (page) => {
  const IDS = ['s01-title']  // set per task
  const deck = 'file:///D:/workspace/ai-server/docs/presentation/gia-do-deck.html'
  const dir = 'C:/Users/theli/AppData/Local/Temp/claude/dc62b41af6943922/ccddf2a3-ac74-468a-ae2c-5da963df59f4/scratchpad/check/'
  const errors = []; page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1280, height: 720 })
  const measure = () => {
    const slide = document.querySelector('.slide.is-active')
    const rgba = (c) => { let m = c.match(/^rgba?\(([^)]+)\)/); if (m) { const p = m[1].split(/[\s,\/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p[3] ?? 1] } m = c.match(/^color\(srgb ([^)]+)\)/); if (m) { const p = m[1].split(/[\s\/]+/).filter(Boolean).map(Number); return [p[0] * 255, p[1] * 255, p[2] * 255, p[3] ?? 1] } return null }
    const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
    const blend = (t, a, b) => [0, 1, 2].map((i) => t[i] * a + b[i] * (1 - a))
    const bgOf = (el) => { const chain = []; for (let n = el; n; n = n.parentElement) chain.unshift(n); let bg = [255, 255, 255]; for (const n of chain) { const c = rgba(getComputedStyle(n).backgroundColor); if (c && c[3] > 0) bg = blend(c, c[3], bg) } return bg }
    const out = { small: [], low: [], overflow: [] }; const sb = slide.getBoundingClientRect()
    for (const el of slide.querySelectorAll('*')) {
      if (el.closest('aside.notes, svg, .s06-tile, #s19-demo')) continue
      const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim()
      if (!own || !el.getClientRects().length) continue
      const cs = getComputedStyle(el); let op = 1
      for (let n = el; n && n !== slide.parentElement; n = n.parentElement) op *= Number(getComputedStyle(n).opacity)
      if (op < 0.05 || cs.visibility === 'hidden') continue
      const fs = parseFloat(cs.fontSize), col = rgba(cs.color), bg = bgOf(el)
      const [x, y] = [lum(blend(col, col[3] * op, bg)), lum(bg)].sort((a, b) => b - a)
      const large = fs >= 24 || (fs >= 18.66 && Number(cs.fontWeight) >= 700)
      if (fs < 15) out.small.push(`${fs}px ${own.slice(0, 30)}`)
      if ((x + 0.05) / (y + 0.05) < (large ? 3 : 4.5)) out.low.push(own.slice(0, 30))
      const b = el.getBoundingClientRect(); if (b.right > sb.right + 1 || b.bottom > sb.bottom + 1) out.overflow.push(own.slice(0, 30))
    }
    return out
  }
  const report = []
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: scheme })
    for (const id of IDS) {
      await page.goto(`${deck}?c=${Date.now()}#${id}`); await page.waitForTimeout(500)
      const steps = await page.evaluate((i) => Number(document.getElementById(i).dataset.steps), id)
      for (let i = 0; i < steps; i++) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(120) }
      await page.waitForTimeout(250)
      const r = await page.evaluate(measure)
      if (r.small.length + r.low.length + r.overflow.length) report.push(`${scheme} ${id} ${JSON.stringify(r)}`)
      await page.screenshot({ path: `${dir}${scheme}-${id}.png` })
    }
  }
  await page.emulateMedia({ reducedMotion: 'no-preference', colorScheme: 'light' })
  for (const id of IDS) { await page.goto(`${deck}?a=${Date.now()}#${id}`); await page.waitForTimeout(1500); for (let i = 0; i < 5; i++) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(900) } }
  report.push(`pageerrors: ${JSON.stringify(errors)}`)
  return report.join('\n')
}
```

Expected for every task: `pageerrors: []` and no other lines. The demo slide's `ERR_CONNECTION_REFUSED` console errors are not page errors and are fine.

## Review Focus

1. **A builder references a selector or helper that a task removed.** The deck then throws for every later slide. Covered by the browser check's `pageerrors` (Tasks 3–7) and the full walk in Task 8.
2. **A hidden-at-start element is never revealed.** Reduced motion seeks to the step label, so a forgotten reveal leaves content invisible. Covered by checking the screenshots in each browser check.
3. **New layouts overlap or overflow at 1280×720,** most likely the map, the merged slide and the strategies table. Covered by the overflow list in the browser check.
4. **New text in dark mode falls below contrast,** for example warning-coloured labels on panels. Covered by the dark pass of the browser check.
5. **The part strip and `PART_ORDER` disagree,** which lights the wrong section in the progress bar. Covered by the part-order test in Task 1.

---

### Task 1: Parts, title and the "chọn model theo việc" opening

**Files:** Modify `docs/presentation/gia-do-deck.html` (`<title>`, `#parts` list, `var PART_ORDER`, every section's `data-part`, `s01-title`, `s03-local`, `s21-recap` takeaway 1, notes of s01/s03/s21). Test: `tests/presentation/giaDoDeck.test.ts`.

**Interfaces:**
- Produces part keys `mo-dau | rag | nap-cat | tim-ghep | do-demo | ket`.
- Produces module-scope test helpers `css`, `section(id)`, `builder(id)`, `rule(selector)`, hoisted out of the `reads on a projector` describe so later tasks use them anywhere.

- [ ] **Step 1: Hoist the helpers, then write the failing tests.**
  - In `SLIDE_TABLE`, set the parts: s04–s06 `rag`; s07, s09 `nap-cat`; s10, s12, s14, s16, s17 `tim-ghep`; s18–s20 `do-demo`. Change the s04 minutes from 2 to 1.
  - In the GSAP test, expect `<title>RAG với model nhỏ</title>`.
  - Replace the body of `gia-do deck makes a general point` with:

```ts
it('lists the parts in slide order and every slide names one of them', () => {
  const strip = [...html.matchAll(/<li data-part="([^"]+)">([^<]+)<\/li>/g)].map((m) => [m[1], m[2]])
  expect(strip).toEqual([['mo-dau', 'Mở đầu'], ['rag', 'RAG là gì'], ['nap-cat', 'Nạp &amp; cắt'], ['tim-ghep', 'Tìm &amp; ghép'], ['do-demo', 'Đo &amp; demo'], ['ket', 'Kết']])
  expect(html).toContain("var PART_ORDER = ['mo-dau', 'rag', 'nap-cat', 'tim-ghep', 'do-demo', 'ket']")
  const idx = slides.map((s) => ['mo-dau', 'rag', 'nap-cat', 'tim-ghep', 'do-demo', 'ket'].indexOf(s.part))
  expect(idx.every((v, k) => v >= 0 && (k === 0 || v >= (idx[k - 1] as number)))).toBe(true)
})

it('frames the talk as RAG with the model chosen for the task', () => {
  expect(html).not.toContain('Không cần model mạnh')
  expect(text('s01-title')).toContain('Từ tài liệu đến câu trả lời')
  expect(text('s01-title')).toContain('RAG với model nhỏ')
  expect(text('s01-title')).toContain('Nền tảng, cách làm, và khi nào một model nhỏ là đủ. Ví dụ: kỹ thuật ươm giá đỗ.')
  expect(text('s03-local')).toContain('Chọn model theo việc')
  expect(text('s03-local')).toContain('model nhỏ cộng RAG có đủ không')
  expect(text('s03-local')).not.toMatch(/\d/)
  expect(text('s21-recap')).toContain('Chọn model theo việc')
  expect(text('s21-recap')).toContain('Giá đỗ chỉ là ví dụ')
})
```

- [ ] **Step 2: Run** `npx vitest run tests/presentation/`.
  Expected: the slide table, title, parts and framing tests FAIL.
- [ ] **Step 3: Implement.**
  - Part strip labels: Mở đầu, RAG là gì, Nạp &amp; cắt, Tìm &amp; ghép, Đo &amp; demo, Kết. Mirror the keys in `PART_ORDER`.
  - `<title>RAG với model nhỏ</title>`.
  - s01:
    - eyebrow "AI chạy trên máy · RAG";
    - h1 "Từ tài liệu đến câu trả lời" with a second line "RAG với model nhỏ". Same `h1`, may be a smaller accent line. The h1 must fit in 3 lines without touching the lead.
    - lead exactly as in the test.
  - s03:
    - title "Chọn model theo việc";
    - keep the cloud and local lists;
    - trade line "Đổi lại: model nhỏ, biết ít. Với một việc cụ thể, model nhỏ cộng RAG có đủ không?"
  - s21 takeaway 1: "<b>Chọn model theo việc.</b> Việc hẹp, có RAG tốt thì model nhỏ có thể đủ; dùng model lớn là lãng phí."
  - Rewrite the notes of s01, s03 and s21 to the new thesis. Keep the "Nguồn" lines.
- [ ] **Step 4: Run** `npx vitest run tests/presentation/`. Then run the browser check with `IDS = ['s01-title', 's03-local', 's21-recap']`.
  Expected: tests PASS; check clean.
- [ ] **Step 5: Commit** `docs(presentation): RAG-first title, parts and the model-for-the-task opening`.

### Task 2: RAG vs plain LLM on slide 6, and the pipeline map

**Files:** Modify the deck (section `s06-rag` and its builder; new section `s22-pipeline` after `s06-rag`, with CSS block and builder). Test file.

**Interfaces:**
- Produces section `s22-pipeline` (part `rag`, `data-steps="2"`, notes `data-min="1.5"`).
- Produces station markup `<span class="s22-st" data-slide="<target id>">Label <b>N</b></span>`, with `N` = position of the target. Stations whose slide does not exist yet carry no `data-slide` and no number; Tasks 3 and 5 add them.
- Lane 1 labels, in order: Nạp tài liệu, Cắt đoạn, Embedding, Lưu.
- Lane 2 labels, in order: Câu hỏi, Embedding câu hỏi, Tìm, Ghép đề, Model sinh câu trả lời, Ghi nguồn.

- [ ] **Step 1: Write the failing tests.**
  - In `SLIDE_TABLE`, set s06 to `['s06-rag', 'rag', 4, 1.5]` and insert `['s22-pipeline', 'rag', 2, 1.5]` after it.
  - Add:

```ts
it('compares the same question with and without RAG, quoting the 20/11 recordings', () => {
  const rec = JSON.parse(extractScriptBlock(html, 'demo-recordings'))
  const bare = 'Ủ giá đỗ thường được thực hiện ở nhiệt độ phòng (khoảng 20-25°C)'
  const full = 'nhiệt độ ngâm và trồng nên nằm trong khoảng 27-30°C'
  expect(rec.left['bs-kb-temp']).toContain(bare)
  expect(rec.right['bs-kb-temp']).toContain(full)
  expect(text('s06-rag')).toContain(bare)
  expect(text('s06-rag')).toContain(full)
  expect(notes('s06-rag')).toContain('demo-recordings')
})

it('numbers every pipeline station with the slide that explains it', () => {
  const pos = (id: string): number => slides.findIndex((s) => s.id === id) + 1
  const lane = (n: number) => [...section('s22-pipeline').split('class="s22-lane"')[n]!.matchAll(/class="s22-st"( data-slide="([^"]+)")?>([^<]+)(?:<b>(\d+)<\/b>)?/g)]
  expect(lane(1).map((m) => (m[3] as string).trim())).toEqual(['Nạp tài liệu', 'Cắt đoạn', 'Embedding', 'Lưu'])
  expect(lane(2).map((m) => (m[3] as string).trim())).toEqual(['Câu hỏi', 'Embedding câu hỏi', 'Tìm', 'Ghép đề', 'Model sinh câu trả lời', 'Ghi nguồn'])
  for (const m of [...lane(1), ...lane(2)]) if (m[2]) expect(Number(m[4])).toBe(pos(m[2] as string))
})
```

- [ ] **Step 2: Run** the deck tests. Expected: both new tests and the slide table FAIL.
- [ ] **Step 3: Implement.**
  - s06: add a fourth step that sets the two recorded answers side by side, headed "Cùng model 3B, cùng câu hỏi". Label the left "Không có RAG" and the right "Có RAG". Notes cite `demo-recordings` (key `bs-kb-temp`, 20/11).
  - s22:
    - eyebrow "RAG pipeline", title "Chuẩn bị một lần, chạy mỗi câu hỏi";
    - lane 1 labelled "Chuẩn bị một lần", lane 2 "Mỗi câu hỏi", each wrapped in `class="s22-lane"`;
    - step 0 lights lane 1, step 1 lights lane 2;
    - stations at 15px or more, no card shells.
  - Numbers now: Nạp tài liệu → `s07-ingest`; Embedding and Lưu → `s09-embed`; Embedding câu hỏi and Tìm → `s10-hybrid`; Ghép đề → `s12-profile`. "Câu hỏi" and "Model sinh câu trả lời" never carry a number.
  - Shift every "slide N" after slide 6 by one, and update the renumbering test map if a reference was added. In `removes layers that only restate the content`, replace the literal `/slide 15/g` with a match on `` `slide ${slides.findIndex((s) => s.id === 's19-demo') + 1}` `` so it follows the demo's position.
- [ ] **Step 4: Run** the deck tests, then the browser check with `IDS = ['s06-rag', 's22-pipeline']`. Expected: PASS; check clean.
- [ ] **Step 5: Commit** `docs(presentation): RAG vs plain LLM on one question, and the pipeline map`.

### Task 3: Document loading and chunking

**Files:** Modify the deck: section `s07-ingest`; restore `s08-chunk` after it, with its CSS block and builder from `b328740`; add station numbers. Test file.

**Interfaces:**
- Consumes the `s22-st` station markup from Task 2.
- Produces section `s08-chunk` (part `nap-cat`, `data-steps="3"`, `data-min="2"`).

- [ ] **Step 1: Write the failing tests.**
  - In `SLIDE_TABLE`, set s07 to `['s07-ingest', 'nap-cat', 3, 1.5]` and insert `['s08-chunk', 'nap-cat', 3, 2]` after it.
  - In `slides 6-9 carry their pinned facts`, replace the two `notes('s09-embed')` chunk assertions with:

```ts
for (const s of ['600', '80', 'Kích thước cố định', 'Đệ quy', 'Theo nghĩa', 'Theo cấu trúc', 'token']) expect(text('s08-chunk')).toContain(s)
expect(notes('s08-chunk')).toContain('src/rag/textChunk.ts')
expect(notes('s08-chunk')).toContain('src/rag/ingest.ts')
for (const s of ['opendataloader', 'Crawl4AI', 'source_url', 'category', 'grow', 'HỆ THỐNG ƯƠM RAU MẦM SẠCH TỰ ĐỘNG', '30oC']) expect(text('s07-ingest')).toContain(s)
```

  - In the eyebrow test, the slides with an eyebrow after this task are s01, s04, s05, s06, s22, s07, s08, s10, s12, s14, s16, s17, s18, s20. Change the dropped list to match.
- [ ] **Step 2: Run** the deck tests. Expected: FAIL (s08 missing; s07 facts missing).
- [ ] **Step 3: Implement.**
  - **s07:**
    - eyebrow "Document loading";
    - name the loader per source: PDF → opendataloader-pdf; trang web → Crawl4AI (dự phòng cheerio); hồ sơ cây, danh mục bệnh → JSON soạn tay.
    - Add a step showing the real record from `data/docs/bean-sprout.jsonl` line 2. Show the fields `source_url` (shortened), `plant`, `category: "grow"`, `title`, and `text` (first words, then "…"). This record has no `date`, so do not show one; the notes say `date` is optional and empty for these PDFs.
    - Cleaning line: "`30oC` → `30°C`" (`src/rag/scrape/markdown.ts`).
  - **s08:**
    - restore the section, CSS and builder;
    - eyebrow "Chunking";
    - raise `.s08-src` and `.s08-chunk h4` to 15px;
    - add step 2: a four-row strategy list ("Kích thước cố định", "Đệ quy", "Theo nghĩa", "Theo cấu trúc") marking what the project uses. "Đệ quy" (tài liệu: dòng → câu → từ) and "Theo cấu trúc" (hồ sơ cây: mỗi mục một phần, nhãn ở đầu) are used; the other two are not.
    - parameter line: "600 ký tự · gối 80 · đo bằng ký tự, không phải token".
    - The notes keep the "Do đó" explanation and add the tail merge (< 1/3) and the < 40-character drop.
    - Remove the chunking sentence from s09's notes.
  - Map: "Cắt đoạn" gets `data-slide="s08-chunk"`. Update every shifted "slide N".
- [ ] **Step 4: Run** the deck tests, then the browser check with `IDS = ['s22-pipeline', 's07-ingest', 's08-chunk']`. Expected: PASS; check clean.
- [ ] **Step 5: Commit** `docs(presentation): document loading and chunking strategies, with the project's choices`.

### Task 4: Embedding and storage

**Files:** Modify the deck (section `s09-embed`, its CSS and builder). Test file.

- [ ] **Step 1: Write the failing tests.**
  - In `SLIDE_TABLE`, set s09 to `['s09-embed', 'nap-cat', 4, 1.5]`.
  - Add to the pinned facts:

```ts
for (const s of ['1024', '0,95', 'vector DB', 'RAM', '30 đoạn']) expect(text('s09-embed')).toContain(s)
for (const s of ['src/rag/embedCache.ts', 'src/rag/dedupe.ts', 'src/rag/store.ts', '/api/setup/rag/rebuild']) expect(notes('s09-embed')).toContain(s)
```

- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** a fourth step listing:
  - "Cache theo nội dung và tên model";
  - "Bỏ đoạn gần trùng: cosine > 0,95";
  - "Lưu: so từng đoạn trong RAM, không dùng vector DB. Kho giá đỗ có 30 đoạn";
  - "Sửa tài liệu xong thì nạp lại, không khởi động lại server".

  The title may become "Embedding và lưu trữ". Keep the map and its "minh hoạ" tag.
- [ ] **Step 4: Run** the deck tests, then the browser check with `IDS = ['s09-embed']`. Expected: PASS; check clean.
- [ ] **Step 5: Commit** `docs(presentation): embedding cache, dedupe and in-memory storage`.

### Task 5: Retrieval, augmentation and sources

**Files:** Modify the deck: `s10-hybrid` absorbs the `s11-select` content from `b328740`; `s12-profile` gains the prompt structure; restore `s13-sources` after `s12-profile`; station numbers. Test file.

**Interfaces:**
- Produces section `s13-sources` (part `tim-ghep`, `data-steps="2"`, `data-min="1"`).
- `s10-hybrid` becomes `data-steps="5"`, `data-min="2"`; `s12-profile` becomes `data-steps="4"`.

- [ ] **Step 1: Write the failing tests.**
  - `SLIDE_TABLE`: `['s10-hybrid', 'tim-ghep', 5, 2]`, `['s12-profile', 'tim-ghep', 4, 1.5]`, then insert `['s13-sources', 'tim-ghep', 2, 1]`.
  - Add:

```ts
for (const s of ['BM25', '6-BAP', 'MMR', '0,15', 'λ = 0,7', 'minh hoạ', 'câu hỏi trước']) expect(text('s10-hybrid')).toContain(s)
for (const s of ['RAG_REL_MARGIN', 'RAG_MMR_LAMBDA', 'k = 60', 'prevQuery']) expect(notes('s10-hybrid')).toContain(s)
for (const s of ['Đề bài gửi model', 'Luật trả lời', '7 ví dụ mẫu', 'Tài liệu tìm được', 'Câu hỏi', '27–30°C', '22–24°C']) expect(text('s12-profile')).toContain(s)
for (const s of ['Nguồn tham khảo', 's3-cdn.ninhbinh.gov.vn', '23', '3 cặp']) expect(text('s13-sources')).toContain(s)
expect(notes('s13-sources')).toContain('src/agent/replyNotes.ts')
```

  - In the eyebrow test, s12 keeps its eyebrow and s13 has none.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **s10.** Steps 0–2 are today's real hybrid steps for the nước kẹo question. The chip row is dropped, because the left list's 0,46 row already says it was kept by keyword. Steps 3–4 bring in the `s11-select` card pool and rules under the heading "Chọn 4 đoạn · minh hoạ trên câu hỏi nhiệt độ": step 3 is the 0,15 margin line, step 4 the MMR ticks and the near-duplicate card. Add the line "Truy vấn được ghép thêm câu hỏi trước đó" (`retrieve.ts`, `prevQuery`). Font fixes: raise `.s11-card .why` to 15px.
  - **s12.**
    - eyebrow "Augmentation";
    - title "Ghép đề bài: khi hai cuốn sách cãi nhau";
    - new step 0 shows the "Đề bài gửi model" sheet: Luật trả lời, Khoảng tối ưu (hồ sơ cây), 7 ví dụ mẫu của giá đỗ, Tài liệu tìm được (4 đoạn, mỗi đoạn có nhãn và nguồn), Câu hỏi;
    - the conflict steps follow.
  - **s13.** Restore it, drop its eyebrow, and keep all CSS sizes at 15px or more.
  - Map: Embedding câu hỏi and Tìm → `s10-hybrid`; Ghép đề → `s12-profile`; Ghi nguồn → `s13-sources`. Update every shifted "slide N". Remove the now-duplicate sources paragraph from s19's notes only if `notes('s19-demo')` still contains "Nguồn tham khảo" afterwards; that test stays.
- [ ] **Step 4: Run** the deck tests, then the browser check with `IDS = ['s22-pipeline', 's10-hybrid', 's12-profile', 's13-sources']`. Expected: PASS; check clean.
- [ ] **Step 5: Commit** `docs(presentation): retrieval with filtering and MMR, prompt assembly, sources`.

### Task 6: One "Ngoài RAG" slide replaces few-shot, MCP and guardrails

**Files:** Modify the deck: new section `s23-beyond` where `s14-fewshot` was; remove `s14-fewshot`, `s16-mcp`, `s17-guardrails` with their CSS blocks and builders, and `shake` if nothing else uses it. Test file.

**Interfaces:**
- Produces section `s23-beyond` (part `tim-ghep`, `data-steps="3"`, `data-min="1.5"`).
- The struck-word marks are renamed to `s23-x` with `.was`/`.now`; the gloss words carry `lang="ru"` / `lang="zh"`.

- [ ] **Step 1: Write the failing tests.**
  - `SLIDE_TABLE`: replace the three rows with `['s23-beyond', 'tim-ghep', 3, 1.5]`.
  - Rewrite the tests that name the removed slides:
    - **Pinned facts:**

```ts
for (const s of ['bật đèn', 'tắt đèn', 'Có/Không', 'часов', '小时', 'giờ', 'rào chắn']) expect(text('s23-beyond')).toContain(s)
for (const s of ['src/domain/fewshot.ts', 'src/mcp/policy.ts', 'MESSAGE_PATTERN', 'normalizeHourUnits']) expect(notes('s23-beyond')).toContain(s)
```

    - **Guardrails test:**

```ts
expect(html).not.toMatch(/[Ll]an can/)
for (const s of ['Few-shot', 'Guardrails', 'MCP', 'Chặn chữ Nga, chữ Trung', 'đều nghĩa là "giờ"']) expect(text('s23-beyond')).toContain(s)
expect(text('s19-demo')).toContain('rào chắn')
```

    - **Foreign-script test:** target `section('s23-beyond')`. Strip `<span class="now">…</span>` and `<span lang="ru|zh">…</span>` and expect no Cyrillic or CJK left. Rebuild `before` from the `s23-x` marks and expect no CJK, no Cyrillic and no `/\dgiờ/`.
    - **Removes-layers test:** drop the `s16-mcp` lines.
    - **Card-shell test:** replace `.s17-fix` with `expect(section('s23-beyond')).not.toContain('class="card')`.
    - **Eyebrow test:** s23 has one; s14, s16 and s17 are gone.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement s23.**
  - eyebrow "Few-shot · Guardrails · MCP", title "Ngoài RAG: giữ model nhỏ đi đúng đường".
  - Three ideas, revealed one per step. Lay them out in rows of text with one real example each, not three look-alike tiles:
    1. **Ví dụ mẫu:** "Mỗi cây một bộ ví dụ". Dâu tây: “Bật đèn cho cây.” → `set_light · on: true` ✗ với giá đỗ. Giá đỗ: “Tắt đèn khu ươm giá.” → `set_light · on: false` ✓.
    2. **Rào chắn, heading "Chặn chữ Nga, chữ Trung":**
       - the r0 snippet "…trong khoảng 4 <s23-x giờ→часов>…, tổng thời gian tưới 48<s23-x  giờ.→小时。>", with the morph and the strike kept;
       - the gloss line "часов (tiếng Nga) và 小时 (tiếng Trung) đều nghĩa là "giờ".";
       - the fix line "Sửa: đổi "h" thành "giờ" trong tài liệu; bảng chữ cho phép chặn chữ Nga, chữ Trung."
    3. **Điều khiển thiết bị có hỏi lại:** “Tưới khay giá esp32-01 trong 30 giây.” → "Bạn xác nhận thực hiện: "Bật bơm nước thiết bị esp32-01"? (Có/Không)", plus the line "Đọc thì chạy ngay; điều khiển chỉ chạy khi người dùng trả lời "có"."
  - Notes merge the three old notes: sources, the 12-tool and 30-minute facts, the r0/r4 `bs-kb-soak` sources, and the "Có thể bị hỏi" answers.
  - Remove the three old sections, CSS blocks and builders. Update every "slide N": s18's "chưa đo (slide N)" and s20's few-shot reference now point at `s23-beyond`.
- [ ] **Step 4: Run** the deck tests, then the browser check with `IDS = ['s12-profile', 's23-beyond', 's18-eval', 's19-demo']`. Expected: PASS; `pageerrors: []` matters most here.
- [ ] **Step 5: Commit** `docs(presentation): one "Ngoài RAG" slide for examples, guardrails and device control`.

### Task 7: Types of RAG, measurement framing, boundary, recap

**Files:** Modify the deck: new section `s24-rag-types` after `s23-beyond`; `s18-eval`, `s20-still-wrong`, `s21-recap` and their notes. Test file.

**Interfaces:**
- Consumes the `s22-pipeline` lane labels from Task 2.
- Produces section `s24-rag-types` (part `tim-ghep`, `data-steps="2"`, `data-min="1"`). This is the final 19-slide order.

- [ ] **Step 1: Write the failing tests.** Set `SLIDE_TABLE` to the final table:

```ts
['s01-title', 'mo-dau', 1, 0.5], ['s02-question', 'mo-dau', 2, 1], ['s03-local', 'mo-dau', 2, 1.5],
['s04-next-word', 'rag', 3, 1], ['s05-train-or-read', 'rag', 2, 1.5], ['s06-rag', 'rag', 4, 1.5], ['s22-pipeline', 'rag', 2, 1.5],
['s07-ingest', 'nap-cat', 3, 1.5], ['s08-chunk', 'nap-cat', 3, 2], ['s09-embed', 'nap-cat', 4, 1.5],
['s10-hybrid', 'tim-ghep', 5, 2], ['s12-profile', 'tim-ghep', 4, 1.5], ['s13-sources', 'tim-ghep', 2, 1], ['s23-beyond', 'tim-ghep', 3, 1.5], ['s24-rag-types', 'tim-ghep', 2, 1],
['s18-eval', 'do-demo', 2, 1.5], ['s19-demo', 'do-demo', 0, 6], ['s20-still-wrong', 'do-demo', 2, 1.5], ['s21-recap', 'ket', 3, 1],
```

  Add:

```ts
it('places the project among the kinds of RAG', () => {
  for (const s of ['RAG cơ bản', 'RAG nâng cao', 'Hybrid', 'Đa phương thức', 'BM25', 'MMR', 'reranker', 'viết lại truy vấn', 'ảnh']) expect(text('s24-rag-types')).toContain(s)
  for (const s of ['imageOutput', 'src/rag/retrieve.ts', 'src/rag/ingestDocs.ts']) expect(notes('s24-rag-types')).toContain(s)
})

it('frames the eval as the decision and the errors as the boundary', () => {
  expect(text('s18-eval')).toContain('bộ câu hỏi của chính việc đó')
  expect(text('s20-still-wrong')).toContain('cân nhắc model lớn hơn')
  expect(text('s20-still-wrong')).not.toMatch(/model lớn (hơn )?(sẽ|chắc chắn)/)
})

it('ends on the same map as slide 7, without slide numbers', () => {
  const labels = (html: string) => [...html.matchAll(/class="s2[12]-st"[^>]*>([^<]+)/g)].map((m) => (m[1] as string).trim())
  expect(labels(section('s21-recap'))).toEqual(labels(section('s22-pipeline')))
  expect(section('s21-recap')).not.toMatch(/<b>\d+<\/b>|<small>/)
  for (const s of ['Chọn model theo việc', 'quản lý dữ liệu', 'Đo, đừng đoán', 'Giá đỗ chỉ là ví dụ']) expect(text('s21-recap')).toContain(s)
})
```

  In the notes-total test, add `expect(total).toBe(30.5)`. Update the `slides 18, 20, 21` pinned facts to drop 'sách đúng'. Add `s24-rag-types` to the eyebrow test's dropped list.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **s24:**
    - title "Các loại RAG, và dự án đứng ở đâu", no eyebrow;
    - step 0 lists the four kinds with one line each: RAG cơ bản: tìm top-k rồi đưa thẳng vào model. RAG nâng cao: xếp hạng lại, viết lại truy vấn, lọc theo metadata. Hybrid: từ khoá + nghĩa. Đa phương thức: chữ, bảng, ảnh.
    - step 1 marks the project. Có: Hybrid (BM25 + RRF). Một phần: MMR (đa dạng hoá, không phải reranker), ghép câu hỏi trước vào truy vấn, lọc theo cây lúc nạp. Không: reranker riêng, viết lại truy vấn bằng LLM, đa phương thức (PDF chỉ lấy chữ, ảnh bị bỏ).
    - Notes cite `retrieve.ts`, `ingestDocs.ts` (`sameCrop`) and `scrape/pdf.ts` (`imageOutput: 'off'`).
  - **s18:** keep the table; add the line "Đo trên bộ câu hỏi của chính việc đó. Đạt thì model nhỏ là đủ cho việc này."
  - **s20:**
    - title "Ranh giới: chỗ model nhỏ vẫn sai";
    - add the line "Gặp loại câu này nhiều thì mới cân nhắc model lớn hơn, và đo lại.";
    - notes say a larger model is not measured here.
  - **s21:**
    - replace the chip rows with the two lanes of s22, same labels and order, classes `s21-st`, no numbers; stations light up in step 0;
    - takeaways: 1 as in Task 1; 2 "Chất lượng RAG nằm ở dữ liệu: chọn nguồn, duyệt, cắt, ghi nguồn. Hai nguồn nói khác nhau thì người phải chọn."; 3 unchanged;
    - final line "Giá đỗ chỉ là ví dụ. Lĩnh vực khác đi đúng các bước này, chỉ thay bộ tài liệu, hồ sơ và ví dụ mẫu."
  - Update every "slide N" and the renumbering test map to the final positions.
- [ ] **Step 4: Run** the deck tests, then the browser check with `IDS = ['s24-rag-types', 's18-eval', 's20-still-wrong', 's21-recap']`. Expected: PASS; check clean.
- [ ] **Step 5: Commit** `docs(presentation): kinds of RAG, eval as the decision, boundary and recap`.

### Task 8: Whole-deck verification and publish

**Files:** none changed unless a check fails.

- [ ] **Step 1:** Run `npm test` and `npm run typecheck`.
  Expected: all files pass; `tsc --noEmit` prints nothing.
- [ ] **Step 2:** Run the browser check with `IDS` set to all 19 slide ids in order.
  Expected: `pageerrors: []` and no other lines. Look at every screenshot in both themes for overlap, clipping and hidden content.
- [ ] **Step 3:** Walk the deck once with the arrow key from slide 1 to the end, with no reduced motion.
  Expected: the counter reaches `19 / 19`, and no page errors.
- [ ] **Step 4:** Republish with the Artifact tool:
  - `file_path` = the deck;
  - `url` = `https://claude.ai/artifact/Jf71Jb1WYZFMkwTyK6TopT`.

  Expected: a new version at the same URL, titled "RAG với model nhỏ".
- [ ] **Step 5:** Commit any fix made in this task as `docs(presentation): fixes from the whole-deck check`. Nothing to commit means nothing failed.
