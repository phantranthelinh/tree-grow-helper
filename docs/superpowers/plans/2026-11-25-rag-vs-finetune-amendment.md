# RAG vs Fine-tuning Amendment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Apply the approved 2026-11-25 amendment.
- Bean sprouts stay as the demo but are not the topic of any slide.
- Slide 2 goes.
- A new RAG vs fine-tuning comparison slide comes in.
- The recap carries the new message.

**Architecture:** In-place edits to the single-file deck plus one new section (`s25-rag-vs-ft`, with its CSS block and builder), pinned by the shared deck tests.

**Tech Stack:** HTML/CSS, GSAP 3.13.0 inline, vitest with `tests/presentation/deckHarness.ts`, the private-Chromium browser check `scratchpad/deck-check.cjs`.

**Spec:** `docs/superpowers/specs/2026-11-20-rag-deck-restructure-design.md`, section "Sửa đổi 2026-11-25".

## Global Constraints

- Every Global Constraint of `docs/superpowers/plans/2026-11-20-rag-deck-restructure.md` still holds: copy rules, 15px minimum, no card shells, an eyebrow only for a technique, LF file with no `git stash`, no `\s` in template literals, and the `$$` replacement-string trap in `String.replace`.
- Outside `s19-demo`, no slide title, h1, eyebrow, lead or banner says "giá đỗ". `s01-title` and `s21-recap` do not say it anywhere.
- Quoted content (document text, real answers, scores) stays verbatim.
- Total minutes stay 30.5: `s03-local` and `s05-train-or-read` go to 1, and `s25-rag-vs-ft` is 2.
- Final order, 19 slides: s01, s03, s04, s05, **s25**, s06, s22, s07, s08, s09, s10, s12, s13, s23, s24, s18, s19, s20, s21.

## Review Focus

1. **A deleted `s02-question` still has a builder** (`Deck.register('s02-question'`). The runtime must not throw when the section is missing. Pin: no builder or CSS for s02 remains, and the browser check shows `pageerrors: []`.
2. **A "slide N" still points at the old slide 2, or at s03–s05 after the shift.** Pin: the renumbering test.
3. **The new comparison table overflows 1280×720,** with seven rows and three columns. Pin: the browser check's overflow list.
4. **The demo's first preset still assumes the audience saw the bean question on slide 2.** The demo stays self-explanatory, because its notes name the question. Pin: the notes test below.

---

### Task 1: Remove the bean framing and slide 2

**Files:**
- Modify the deck: delete section `s02-question`, its CSS block `/* 2 · question */` and its builder.
- Modify `s01-title`, `s03-local`, `s05-train-or-read`, `s12-profile`, `s18-eval`, `s19-demo` (notes only) and `s21-recap`.
- Modify the test file.

- [ ] **Step 1: Write the failing tests.**
  - `SLIDE_TABLE`: drop the s02 row; `s03-local` min 1; `s05-train-or-read` min 1. Do not add s25 yet.
  - In `frames the talk…`, drop the s02 assertion. Replace the s01 lead assertion with:
    `expect(text('s01-title')).toContain('Làm một model thông số thấp trả lời đúng nhờ dữ liệu: RAG từ nền tảng đến cách làm, và so với fine-tuning.')`
  - In `removes layers…`, drop the two s02 lines.
  - In the eyebrow test, drop `s02-question` from the dropped list.
  - Renumbering map:
    - remove `s02-question`;
    - `s12-profile` becomes `[pos('s06-rag'), pos('s06-rag')]`;
    - `s19-demo` becomes `[pos('s20-still-wrong')]`.
  - In `slides 18, 20, 21`, the s21 list becomes `['Model nhỏ, dữ liệu tốt', 'dùng RAG', 'fine-tune', 'Đo, đừng đoán']`.
  - Add:

```ts
it('talks about RAG, not about bean sprouts, outside the demo', () => {
  const framing = /<(h1|h2)[^>]*>[\s\S]*?<\/\1>|<p class="(eyebrow|lead|s12-banner)[^"]*">[\s\S]*?<\/p>/g
  for (const s of slides.filter((x) => x.id !== 's19-demo'))
    for (const m of section(s.id).matchAll(framing)) expect([s.id, plainText(m[0])]).not.toEqual([s.id, expect.stringMatching(/giá đỗ/i)])
  for (const id of ['s01-title', 's21-recap']) expect(text(id)).not.toMatch(/giá đỗ/i)
  expect(html).not.toContain('id="s02-question"')
  expect(html).not.toContain("Deck.register('s02-question'")
  expect(text('s18-eval')).toContain('Chấm bài: model nhỏ đã đủ chưa')
  expect(text('s12-profile')).toContain('Khi nguồn mâu thuẫn, chọn số nào là việc của người duyệt, không phải của AI.')
  expect(notes('s19-demo')).toContain('Ủ giá đỗ cần nhiệt độ bao nhiêu?')
})
```

- [ ] **Step 2: Run** `npx vitest run tests/presentation/`. Expected: the new test, the slide table and the renumbering test FAIL.
- [ ] **Step 3: Implement.**
  - Delete s02 with its CSS block and builder.
  - s01 lead: exact text from Step 1.
  - s18 title: "Chấm bài: model nhỏ đã đủ chưa". Table header text: "12 câu hỏi mẫu" wherever "12 câu giá đỗ" appeared.
  - s12 banner: exact text from Step 1.
  - s21:
    - takeaway 1: "<b>Model nhỏ, dữ liệu tốt.</b> Với một việc hẹp, RAG kỹ giúp model nhỏ trả lời đúng; khi đó dùng model lớn là lãng phí."
    - takeaway 2: "<b>Kiến thức hay đổi và cần nguồn thì dùng RAG.</b> Cần đổi cách nói thì mới nghĩ tới fine-tune."
    - takeaway 3: unchanged.
    - final line: "Lĩnh vực nào cũng đi đúng các bước này: thay bộ tài liệu và ví dụ mẫu."
  - s12 notes: "Trả lời câu hỏi ở slide 2" becomes "Trả lời câu hỏi soạn sẵn đầu tiên của demo".
  - s19 notes: "câu của slide 2" becomes "câu hỏi soạn sẵn đầu tiên".
  - Set minutes for s03 and s05 to 1. Rewrite the s01 notes to the new purpose.
- [ ] **Step 4: Run** the deck tests, then `node <scratchpad>/deck-check.cjs s01-title,s03-local,s12-profile,s18-eval,s21-recap`. Expected: PASS; `pageerrors: []`; no other lines.
- [ ] **Step 5: Commit** `docs(presentation): drop the bean-sprout framing and the opening question slide`.

### Task 2: The RAG vs fine-tuning slide

**Files:** Modify the deck: new section `s25-rag-vs-ft` right after `s05-train-or-read` (part `rag`, `data-steps="2"`, notes `data-min="2"`, no eyebrow), a CSS block `/* 5b · RAG vs fine-tuning */` before the s06 block, and a builder before `Deck.register('s06-rag'`. Test file.

- [ ] **Step 1: Write the failing tests.**
  - `SLIDE_TABLE`: insert `['s25-rag-vs-ft', 'rag', 2, 2]` after s05. The total test still expects 30.5.
  - Eyebrow dropped list: add `s25-rag-vs-ft`.
  - Add:

```ts
it('compares RAG and fine-tuning criterion by criterion', () => {
  const rows = [
    ['Thay đổi gì', 'Trọng số model', 'Đề bài mỗi lượt hỏi'],
    ['Dữ liệu cần', 'Nhiều cặp hỏi–đáp mẫu soạn sẵn', 'Tài liệu gốc đã duyệt'],
    ['Chi phí', 'GPU và thời gian huấn luyện', 'Embedding và lưu trữ'],
    ['Cập nhật kiến thức', 'Huấn luyện lại', 'Sửa tài liệu rồi nạp lại'],
    ['Truy nguồn', 'Không chỉ ra được', 'Ghi nguồn từng đoạn'],
    ['Ảo giác với dữ liệu riêng', 'Vẫn có thể bịa', 'Giảm khi tìm đúng đoạn, vẫn sai khi tìm lệch'],
    ['Mạnh ở', 'Cách nói, định dạng, giọng điệu', 'Kiến thức cụ thể, hay thay đổi'],
  ]
  for (const row of rows) for (const cell of row) expect(text('s25-rag-vs-ft')).toContain(cell)
  expect(text('s25-rag-vs-ft')).toContain('fine-tune cho cách nói, RAG cho kiến thức')
  expect(text('s25-rag-vs-ft')).toContain('Dự án chỉ dùng RAG và ví dụ mẫu')
  expect(text('s25-rag-vs-ft')).not.toMatch(/\d/)
  for (const f of ['/api/setup/rag/rebuild', 'src/agent/replyNotes.ts', 'src/domain/fewshot.ts']) expect(notes('s25-rag-vs-ft')).toContain(f)
})
```

- [ ] **Step 2: Run.** Expected: FAIL (no s25).
- [ ] **Step 3: Implement s25.**
  - Title: "RAG và fine-tuning".
  - A three-column table (Tiêu chí, Fine-tuning, RAG) with the seven rows exactly as in the test: plain rows with dividers, no card shells, all text at 15px or more. Enter shows the header; step 1 shows rows 1–4; step 2 shows rows 5–7 and the bottom line.
  - Bottom line: "Kết hợp được: fine-tune cho cách nói, RAG cho kiến thức. Dự án chỉ dùng RAG và ví dụ mẫu."
  - Notes: "Mở", "Ý chính", and "Nguồn" (the project files where the project does the RAG side: rebuild endpoint, `replyNotes.ts` sources line, `fewshot.ts` as the stand-in for fine-tuning the way of speaking). "Có thể bị hỏi": "Khi nào nên fine-tune?" Answer: when the model must follow a format or tone that examples cannot teach; the knowledge still comes from RAG.
  - s05 notes: shorten, since the comparison now lives on s25.
- [ ] **Step 4: Run** the deck tests, then the browser check with `s05-train-or-read,s25-rag-vs-ft,s06-rag`. Expected: PASS; the check is clean.
- [ ] **Step 5: Commit** `docs(presentation): RAG vs fine-tuning comparison slide`.

### Task 3: Whole-deck check

- [ ] **Step 1:** Run `npm test` and `npm run typecheck`. Expected: all pass, and tsc prints nothing.
- [ ] **Step 2:** Run `node <scratchpad>/deck-check.cjs all`. Expected: `counter at end: 19 / 19` and `pageerrors: []`, with no other lines. Look at the screenshots of s01, s03, s25, s12, s18 and s21 in both themes.
- [ ] **Step 3:** Commit any fix as `docs(presentation): fixes from the whole-deck check`.
