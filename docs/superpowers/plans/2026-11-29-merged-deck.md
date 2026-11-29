# Gộp deck và đổi cây mặc định — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Một deck duy nhất `docs/presentation/gia-do-deck.html` (gộp slide trùng, thêm phần "Hệ thống" lấy ý từ deck dev, không còn dâu tây), xoá `deck.html`, và cây mặc định của server là `bean-sprout`.

**Architecture:** Deck là một file HTML tự chứa: mỗi slide là `<section class="slide" id data-part data-steps>` kèm `<aside class="notes" data-min>`, animation đăng ký bằng `Deck.register(id, fn)` trả về GSAP timeline có nhãn `step0…stepN`. Test đọc HTML qua `tests/presentation/deckHarness.ts` (`text`, `notes`, `section`, `builder`, `rule`, `pos`, `slides`). Mỗi task sửa HTML và test cùng lúc, giữ `npm test` xanh sau từng task.

**Tech Stack:** HTML/CSS, GSAP 3.13.0 nội tuyến, vitest, TypeScript (tsx).

**Spec:** `docs/superpowers/specs/2026-11-29-merged-deck-design.md` (đọc kèm `2026-11-20-rag-deck-restructure-design.md` cho giọng văn và mục "Tránh").

## Global Constraints

- Làm trên nhánh mới `deck-merge` (đang ở `main`).
- Mọi chữ hiển thị và ghi chú bằng tiếng Việt; dùng "rào chắn" (không "lan can"), "model" (không "mô hình").
- Không thêm thư viện, không tài nguyên ngoài trừ Google Fonts; deck vẫn một file.
- Chữ nội dung slide ≥ 15px (test `sets slide text at 15px or more`).
- Không sửa `src/**` ngoài `src/config.ts:83`.
- Mọi con số trên slide truy được về file trong repo; ghi chú mỗi slide có **Mở / Ý chính / Nguồn**, không có `TODO`/`tạm`.
- Tổng `data-min` cuối cùng 31–33 (bảng dưới cho ra 33); `s19-demo` giữ `data-min="5"`.
- Toàn file deck không khớp `/dâu|strawberry/i` (Task 5 thêm test).
- Mỗi "slide N" trong slide/ghi chú và mỗi số `<b>N</b>` ở `s22-pipeline` phải bằng `pos(id)` của slide nó trỏ tới; test `every "slide N" points…` và `numbers every pipeline station…` kiểm. Task nào đổi thứ tự slide thì sửa các số này trong cùng task.

**Bảng slide cuối cùng** (`[id, part, steps, min]`, theo thứ tự):

```
s01-title mo-dau 1 0.5 | s03-local mo-dau 2 1 | s26-model-name mo-dau 2 2 |
s04-next-word rag 3 1 | s05-train-or-read rag 3 2 | s06-rag rag 4 1.5 | s22-pipeline rag 2 1.5 |
s07-ingest nap-cat 3 1.5 | s08-chunk nap-cat 3 2 | s09-embed nap-cat 4 1.5 |
s10-hybrid tim-ghep 5 2 | s12-profile tim-ghep 4 1.5 | s13-sources tim-ghep 2 1 | s24-rag-types tim-ghep 2 1 |
s23-beyond he-thong 2 1 | s29-decision he-thong 3 1.5 | s30-safety he-thong 4 1.5 |
s18-eval do-demo 2 1.5 | s19-demo do-demo 0 5 | s20-still-wrong do-demo 2 1.5 | s21-recap ket 3 1
```

## Review Focus

1. **Thanh phần 7 mục tràn dòng** ở khung 1280×720: thêm "Hệ thống" có thể đẩy `counter`/nút ra ngoài. Mong đợi: thanh vẫn một dòng. Task 4 thêm test `.parts li` không đổi `font-size` và kiểm bằng mắt (bước mở trình duyệt).
2. **Slide gộp bị chật** (s26 = tên + đường dẫn + mức nén + ước lượng; s05 = ngã rẽ + bảng 4 hàng): chữ chồng lên nhau hoặc tràn khung. Mong đợi: mọi phần tử nằm trong 1280×720 ở cả hai theme. Task 2 và 3 có bước kiểm bằng mắt bằng Claude in Chrome (screenshot từng step).
3. **Lùi slide (prev) vào slide mới** gọi `enter-end`: builder thiếu nhãn `stepN` cuối thì lùi về bị trắng. Mong đợi: lùi vào s29/s30/s26/s05/s23 hiện trạng cuối đầy đủ. Test kiểm mỗi builder có đủ nhãn `step0…step{steps}`.
4. **Chế độ giảm chuyển động** (`prefers-reduced-motion`): slide mới phải hiện đầy đủ khi không có animation. Mong đợi: dùng helper `reveal`/`popIn` sẵn có (đã tôn trọng reduced motion), không tự viết `gsap.set` ẩn vĩnh viễn. Reduced motion đi chung đường code với lùi slide (`seek`/`enter-end`, khoảng dòng 1701 của deck), nên bước kiểm bằng mắt lùi vào từng slide mới thay cho việc giả lập reduced motion.
5. **Chữ lạ trong slide mới**: s29 trích câu xác nhận có dấu ngoặc kép; không được lọt chữ Nga/Trung ngoài phần s23 đã đánh dấu. Task 4 thêm s29/s30 vào kiểm `foreign` của deck-t6.

---

### Task 1: Cây mặc định là giá đỗ

**Files:**
- Modify: `src/config.ts:83`, `docker-compose.yml:38`, `.env.example` (dòng `DEFAULT_PLANT=`), `CLAUDE.md:10`, `README.md:7`
- Test: `tests/config.test.ts`

- [ ] **Step 1: Write the failing test** — thêm vào `tests/config.test.ts`:

```ts
describe('config.defaultPlant', () => {
  afterEach(() => vi.unstubAllEnvs())
  it('is bean-sprout when DEFAULT_PLANT is unset', async () => {
    vi.stubEnv('DEFAULT_PLANT', undefined as unknown as string) // or delete + restore process.env.DEFAULT_PLANT
    vi.resetModules()
    expect((await import('../src/config')).config.defaultPlant).toBe('bean-sprout')
  })
  it('still honours DEFAULT_PLANT=strawberry', async () => {
    vi.stubEnv('DEFAULT_PLANT', 'strawberry')
    vi.resetModules()
    expect((await import('../src/config')).config.defaultPlant).toBe('strawberry')
  })
})
```

- [ ] **Step 2: Run** `npx vitest run tests/config.test.ts` — Expected: FAIL (`'strawberry'` ≠ `'bean-sprout'`).
- [ ] **Step 3: Implement** — `src/config.ts:83` `?? 'bean-sprout'`; `docker-compose.yml:38` `${DEFAULT_PLANT:-bean-sprout}`; `.env.example` `DEFAULT_PLANT=bean-sprout`. `CLAUDE.md:10` thành: "Phase 1 runs **bean sprouts by default** (`DEFAULT_PLANT=bean-sprout`); strawberry stays available as a profile (`DEFAULT_PLANT=strawberry`). A new plant = a new JSON profile, no code change." `README.md:7` thành: "Giai đoạn 1 mặc định chạy **cây giá đỗ** (`DEFAULT_PLANT=bean-sprout`); dâu tây vẫn có sẵn (`DEFAULT_PLANT=strawberry`). Thêm cây khác = thêm 1 file profile JSON." Các đoạn khác của CLAUDE.md/README nói về bộ dâu tây giữ nguyên.
- [ ] **Step 4: Run** `npm test && npm run typecheck` — Expected: PASS toàn bộ.
- [ ] **Step 5: Commit** — `git add src/config.ts docker-compose.yml .env.example CLAUDE.md README.md tests/config.test.ts && git commit -m "feat(config): default plant is bean-sprout"`

---

### Task 2: Gộp "Ý nghĩa tên model" + "Định dạng và mức nén" thành "Tên và file model"

**Files:**
- Modify: `docs/presentation/gia-do-deck.html` (section `s26-model-name`, xoá section `s27-model-file`, builder `s26-model-name`, xoá builder `s27-model-file`, CSS `.s26-*`/`.s27-*` không còn dùng)
- Test: `tests/presentation/giaDoDeck.test.ts` (`SLIDE_TABLE`, tổng phút, describe `reads model names and files`)

**Interfaces:** Produces section id `s26-model-name` (giữ id), `data-steps="2"`, `data-min="2"`. Không còn id `s27-model-file`.

- [ ] **Step 1: Write the failing test** — thay describe `gia-do deck reads model names and files` bằng:

```ts
describe('gia-do deck reads a model name and file on one slide', () => {
  it('merges the name and the file slides', () => {
    expect(html).not.toContain('id="s27-model-file"')
    expect(html).not.toContain("Deck.register('s27-model-file'")
    expect(plainText(/<h2 class="slide-title">([\s\S]*?)<\/h2>/.exec(section('s26-model-name'))?.[1] ?? '')).toBe('Tên và file model')
  })
  it('splits the project model name and its file path', () => {
    // giữ helper `named` cũ cho class s26-name và s27-name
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
```

Trong `SLIDE_TABLE`: bỏ hàng `s27-model-file`, sửa `s26-model-name` thành `['s26-model-name', 'mo-dau', 2, 2]`. Trong `notes are complete…`: `expect(total).toBe(31.5)`.

- [ ] **Step 2: Run** `npx vitest run tests/presentation` — Expected: FAIL (s27 còn tồn tại, tiêu đề cũ).
- [ ] **Step 3: Implement** — section `s26-model-name` (không eyebrow), theo thứ tự: tiêu đề "Tên và file model"; một hàng `.s26-name` cho `Qwen2.5-3B-Instruct` (giữ nguyên markup hàng đầu hiện có, kể cả `.s26-own` "Dự án dùng"); hàng `.s27-name` đường dẫn GGUF (nguyên markup cũ); cột `.s27-levels` ba mức nén; dòng `.s27-cap` "Dự án dùng: bge-m3 để embedding, Qwen2.5-3B để trả lời." (bỏ cột `.s27-files` và 5 thanh file); `.s27-rule` ước lượng; `.s26-line`. Ghi chú: gộp hai ghi chú cũ — Ý chính giải thích tên (B, Instruct/Base), GGUF, mức nén; đoạn "Có thể bị hỏi" mang phần gemma E2B / Qwen3 A3B / MoE / 2507 và danh sách 5 file với số byte (giữ khoảng trắng nghìn như `634 553 760`); Nguồn giữ hai model card và thư mục model LM Studio. Builder: lúc vào hiện tiêu đề, hàng tên, đường dẫn (tái dùng hiệu ứng từng mảnh `code`/`small` của hai builder cũ); `step0` → cột mức nén + thanh; `step1` → caption + ước lượng + `.s26-line`; kết thúc `addLabel('step2')`. Xoá builder `s27-model-file` và CSS `.s27-files`, `.s27-f*` không còn dùng. Sửa mọi "slide N"/`<b>N</b>` lệch vì bớt một slide.
- [ ] **Step 4: Run** `npx vitest run tests/presentation` — Expected: PASS.
- [ ] **Step 5: Kiểm bằng mắt (Claude in Chrome, không dùng Playwright)** — chạy nền `python -m http.server 8000 -d docs/presentation`; trong Chrome mở tab mới `http://localhost:8000/gia-do-deck.html` (`tabs_context_mcp` trước, rồi `tabs_create_mcp`), cửa sổ cỡ 1280×800 (`resize_window`). Đi tới slide 3 bằng phím `→`, chụp (`computer` screenshot) ở mỗi step; bấm `#btn-theme` để đổi Sáng và chụp lại; từ slide 4 bấm `←` để lùi vào slide 3 (trạng thái cuối, cùng đường code với reduced motion). Mong đợi: không chồng chữ, không tràn khung. Không bấm gì gây hộp thoại.
- [ ] **Step 6: Commit** — `git commit -am "docs(presentation): one slide for the model name and file"`

---

### Task 3: Gộp "Train hay cho đọc sách?" + "RAG và fine-tuning"

**Files:**
- Modify: `docs/presentation/gia-do-deck.html` (section + builder `s05-train-or-read`; xoá section + builder `s25-rag-vs-ft`; CSS `.s05-*`, `.s25-*`)
- Test: `tests/presentation/giaDoDeck.test.ts` (`SLIDE_TABLE`, tổng, `slides 1-5…`, `compares RAG with fine-tuning`, danh sách `dropped` của eyebrow)

**Interfaces:** Produces `s05-train-or-read` với `data-steps="3"`, `data-min="2"`; giữ eyebrow "Fine-tune hay RAG", tiêu đề "“Train” hay cho đọc sách?". Không còn id `s25-rag-vs-ft`.

- [ ] **Step 1: Write the failing test** — thay describe `compares RAG with fine-tuning`:

```ts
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
```

`SLIDE_TABLE`: bỏ `s25-rag-vs-ft`, `s05-train-or-read` thành `['s05-train-or-read', 'rag', 3, 2]`; tổng `30.5`; bỏ `'s25-rag-vs-ft'` khỏi mảng `dropped`.

- [ ] **Step 2: Run** `npx vitest run tests/presentation` — Expected: FAIL.
- [ ] **Step 3: Implement** — trong `s05-train-or-read`: giữ eyebrow, tiêu đề, `.lead`, ngã rẽ SVG và hai thẻ (thu nhỏ/dời lên nếu cần chỗ); thêm bảng `.s25-table` chỉ 4 hàng ở trên (markup hàng cũ, bỏ phân lớp `a`/`b`); thay `.s05-verdict` bằng một dòng: "Kết hợp được: fine-tune cho cách nói, RAG cho kiến thức. Dự án không train, chỉ dùng RAG và ví dụ mẫu." Ghi chú: Mở/Ý chính của s05 nối với Ý chính của s25; ba hàng bị bỏ (Dữ liệu cần, Chi phí, Ảo giác với dữ liệu riêng) viết thành câu trong Ý chính; Nguồn gộp hai Nguồn cũ; "Có thể bị hỏi" gộp, giữ "(dòng "Nguồn tham khảo", slide N)" trỏ `s13-sources`. Builder: `step0` vẽ đường + hai thẻ; `step1` gạch thẻ fine-tune (giữ đủ độ tương phản: không tween `autoAlpha` lên `.s05-card.train`) và hiện 4 hàng bảng lần lượt; `step2` hiện dòng kết luận; kết thúc `addLabel('step3')`. Xoá builder và CSS `s25` không còn dùng (giữ `.s25-table`, `.s25-row`). Sửa "slide N"/`<b>N</b>` lệch.
- [ ] **Step 4: Run** `npx vitest run tests/presentation` — Expected: PASS.
- [ ] **Step 5: Kiểm bằng mắt** như Task 2 (Claude in Chrome), slide 5, mọi step, hai theme, lùi vào từ slide 6.
- [ ] **Step 6: Commit** — `git commit -am "docs(presentation): one slide for fine-tune versus RAG"`

---

### Task 4: Phần "Hệ thống": viết lại s23, thêm s29 và s30

**Files:**
- Modify: `docs/presentation/gia-do-deck.html` (thanh `#parts`, `PART_ORDER`, section + builder `s23-beyond`, chuyển `s24-rag-types` lên trước `s23-beyond`, thêm section + builder + CSS `s29-decision`, `s30-safety`)
- Test: `tests/presentation/giaDoDeck.test.ts`, `tests/presentation/deck-t6.test.ts`

**Interfaces:**
- Part mới `he-thong`, nhãn "Hệ thống", nằm giữa `tim-ghep` và `do-demo`: `var PART_ORDER = ['mo-dau', 'rag', 'nap-cat', 'tim-ghep', 'he-thong', 'do-demo', 'ket']`.
- `s23-beyond`: part `he-thong`, steps 2, min 1. `s29-decision`: part `he-thong`, steps 3, min 1.5. `s30-safety`: part `he-thong`, steps 4, min 1.5. Thứ tự: `s13-sources, s24-rag-types, s23-beyond, s29-decision, s30-safety, s18-eval`.

- [ ] **Step 1: Write the failing tests**

`giaDoDeck.test.ts`: `SLIDE_TABLE` = bảng cuối cùng ở Global Constraints; tổng `33`; trong `lists the parts…` thêm `'he-thong'` vào `order`, thêm `['he-thong', 'Hệ thống']` vào `strip`, sửa chuỗi `PART_ORDER`; trong `slides on the prompt and the guardrails…` bỏ `Có/Không` khỏi s23 và thêm `expect(text('s29-decision')).toContain('Có/Không')`; thêm `'s30-safety'` vào mảng `dropped` (s29 giữ eyebrow); `every "slide N"…` giữ nguyên bảng mong đợi (pos tự tính). Thêm:

```ts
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
    expect(section('s30-safety').match(/<li\b/g)?.length).toBe(4)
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
```

`deck-t6.test.ts`: `[s.part, s.steps, s.min]` → `['he-thong', 2, 1]`; `keeps the pinned facts` thay `'Có/Không'` bằng `'cây ưa sáng'`, notes bỏ `src/mcp/policy.ts`; `explains the guardrails` bỏ `'MCP'`; label list `['step0','step1','step2']`; trong `shows no unmarked foreign script` thêm kiểm `foreign` cho `section('s29-decision')` và `section('s30-safety')` (trước `<aside`) không khớp.

- [ ] **Step 2: Run** `npx vitest run tests/presentation` — Expected: FAIL.
- [ ] **Step 3: Implement thanh phần** — thêm `<li data-part="he-thong">Hệ thống</li>` sau `tim-ghep`, sửa `PART_ORDER`. Không đổi `font-size` của `.parts li`; nếu tràn thì giảm `gap`/padding.
- [ ] **Step 4: Implement s23** — dời section `s24-rag-types` lên trước `s23-beyond` (và builder theo cùng thứ tự). `s23-beyond`: `data-part="he-thong" data-steps="2"`, eyebrow "Few-shot · Guardrails", giữ tiêu đề; xoá hàng `r3` (MCP). Hàng `r1` dòng đầu: `Ví dụ của cây ưa sáng: “Bật đèn cho cây.” → <code>set_light · on: true</code> <span class="s23-no">✗ với giá đỗ</span>`. Ghi chú `data-min="1"`: Mở "RAG đưa đúng tài liệu cho model. Hai việc ngoài RAG giữ model nhỏ đi đúng đường: ví dụ mẫu và rào chắn; slide sau là quyền điều khiển thiết bị."; Ý chính giữ (1) và (2) cũ, thay "Bộ của dâu tây có…" bằng "Bộ ví dụ của một cây ưa sáng có 'Bật đèn cho cây'; dùng bộ đó cho giá đỗ là dạy nó bật đèn, trong khi giá phải ươm trong tối."; bỏ (3). Nguồn: `src/domain/fewshot.ts` (không gọi tên bộ), eval r0/r4 bean, `normalizeHourUnits`, `MESSAGE_PATTERN`. "Có thể bị hỏi": giữ câu chữ Nga/Trung; câu tên bệnh đổi "một ví dụ dâu tây" thành "một ví dụ của cây khác"; bỏ câu "Model tự bật bơm…" (chuyển sang s29). Builder: `step0` hàng 1, `step1` hàng 2 + hiệu ứng `.s23-x`, kết thúc `addLabel('step2')`.
- [ ] **Step 5: Implement s29-decision** (sau s23) — eyebrow "Agent · MCP"; tiêu đề "Model chỉ chọn một trong hai"; một dòng dưới tiêu đề: "Mỗi lượt, model trả về một quyết định: trả lời, hoặc gọi một công cụ." Ba nhánh cạnh nhau, mỗi nhánh: nhãn, câu hỏi mẫu (bubble user), kết quả:
  - **Trả lời** — "Ngâm đỗ làm giá bao lâu là đúng?" → "Trả lời ngay từ tài liệu."
  - **Đọc** — "Nhiệt độ buồng ươm thế nào?" → `get_latest_sensor` "chạy ngay, kết quả đưa lại cho model."
  - **Điều khiển** — "Tưới khay giá esp32-01 trong 30 giây." → bubble ai `Bạn xác nhận thực hiện: "Bật bơm nước thiết bị esp32-01"? (Có/Không)` → "Chỉ chạy khi lượt sau trả lời "có"."
  - Dòng cuối: "Tối đa 3 bước mỗi lượt; chỉ nhánh đọc quay lại cho model quyết định tiếp."
  Ghi chú `data-min="1.5"`: Ý chính kể ba nhánh; cho dev: quyết định là JSON theo schema, LM Studio ép lúc sinh, Zod kiểm lúc nhận, sai thì thử lại một lần rồi câu dự phòng; chỉ field `message` được stream ra ngoài. Nguồn: `src/agent/orchestrator.ts` (`runAgentLoop`), `src/agent/decision.ts`, `src/agent/streamParser.ts`, `src/agent/confirmation.ts` (`summarizeAction` sinh câu xác nhận), `MAX_TOOL_STEPS` (mặc định 3, `src/config.ts`), `src/mcp/knownTools.ts` (12 công cụ, 6 đọc 6 điều khiển). Có thể bị hỏi: "Model tự bật bơm được không?" (câu cũ của s23). Builder: lúc vào hiện tiêu đề + dòng mở; `step0`/`step1`/`step2` lần lượt từng nhánh (nhánh điều khiển hiện bubble xác nhận sau cùng); `addLabel('step3')`. Dùng `reveal`/`popIn` sẵn có. Câu hỏi mẫu lấy nguyên văn từ bộ `BEAN_SPROUT` trong `src/domain/fewshot.ts` (Ví dụ 2, 3; câu tưới từ s23 cũ) — kiểm lại trước khi dán.
- [ ] **Step 6: Implement s30-safety** (sau s29) — không eyebrow; tiêu đề "Các lớp an toàn khi điều khiển thiết bị"; `<ol class="s30-layers">` 4 `<li>`, mỗi mục một vế đậm + một câu:
  1. **Công cụ lạ coi là điều khiển.** Chỉ tên bắt đầu như get_, list_… mới được coi là đọc. Thà hỏi thừa hơn chạy nhầm.
  2. **Lệnh chờ có hạn.** Quá 30 phút chưa xác nhận thì lệnh bị bỏ.
  3. **Chỉ "có" mới chạy.** "có / ừ / ok / đồng ý…" thì chạy, "không / huỷ / thôi…" thì huỷ, câu khác coi là yêu cầu mới.
  4. **Bỏ tham số tự bịa.** Tham số model bịa ra, không có trong mô tả công cụ, bị bỏ trước khi gửi tới thiết bị.
  Trước khi viết mục 3, đọc `src/agent/confirmation.ts:40-60` và `src/agent/orchestrator.ts:340-360` để chắc "câu khác coi là yêu cầu mới" đúng; nếu khác thì viết theo code. Ghi chú `data-min="1.5"`: Nguồn `src/mcp/policy.ts` (`READ_PREFIXES`, danh sách đọc/điều khiển), `PENDING_TTL_MS` / `pendingTtlMs` (`src/config.ts`), `src/agent/confirmation.ts` (hai biểu thức xác nhận/huỷ), `sanitizeArgs` trong `src/mcp/args.ts`. Builder: mỗi step hiện một mục; `addLabel('step4')`.
- [ ] **Step 7: Sửa số slide** — "slide N" và `<b>N</b>` lệch do dời s24/s23 và thêm hai slide (s18 "chưa đo (slide N)" trỏ s23).
- [ ] **Step 8: Run** `npx vitest run tests/presentation` — Expected: PASS.
- [ ] **Step 9: Kiểm bằng mắt** như Task 2 (Claude in Chrome) — slide 15, 16, 17 mọi step, lùi vào từng slide (trạng thái cuối đầy đủ), hai theme; thanh dưới đáy một dòng.
- [ ] **Step 10: Commit** — `git commit -am "docs(presentation): system part with the decision and safety slides"`

---

### Task 5: Bỏ dâu tây khỏi deck, xoá deck cũ

**Files:**
- Modify: `docs/presentation/gia-do-deck.html` (ghi chú `s07-ingest`, section + ghi chú `s18-eval`, ghi chú `s19-demo`)
- Delete: `docs/presentation/deck.html`
- Test: `tests/presentation/giaDoDeck.test.ts`

- [ ] **Step 1: Write the failing test** — thêm:

```ts
describe('gia-do deck is the only deck and speaks only of bean sprouts', () => {
  it('never mentions strawberries, in slides, notes or paths', () => {
    expect(html).not.toMatch(/dâu|strawberry/i)
  })
  it('replaces the old developer deck', () => {
    expect(existsSync(fileURLToPath(new URL('../../docs/presentation/deck.html', import.meta.url)))).toBe(false)
  })
})
```

Trong `slides 18, 20, 21…` bỏ `'52/52'`. Trong `notes are complete…` thay dòng `DEFAULT_PLANT=bean-sprout` bằng `expect(notes('s19-demo')).not.toMatch(/DEFAULT_PLANT/)` và `expect(notes('s19-demo')).toContain('npm start')`.

- [ ] **Step 2: Run** `npx vitest run tests/presentation` — Expected: FAIL.
- [ ] **Step 3: Implement**
  - `s07-ingest` Nguồn: bỏ vế "; tính cả dâu tây thì 12 trên 14 bản được giữ" (câu kết ở "chỉ xoá, không viết thêm.").
  - `s18-eval`: xoá thẻ "Dâu tây" trong `.s18-side` (còn thẻ "4 câu khó thêm sau"; chỉnh CSS `.s18-side` nếu bố cục hai thẻ không còn hợp); Ý chính bỏ câu "Dâu tây có bộ 52 câu…"; Nguồn bỏ vế "dâu tây `data/eval/r4-strawberry-…`".
  - `s19-demo` "Chuẩn bị trước buổi nói": (1) thành "Khởi động server (`npm start`); cây mặc định là giá đỗ."; (5) bỏ "với `DEFAULT_PLANT=bean-sprout`".
  - `git rm docs/presentation/deck.html`.
  - Chạy `grep -niE "dâu|strawberry" docs/presentation/gia-do-deck.html` — Expected: không dòng nào.
- [ ] **Step 4: Run** `npm test && npm run typecheck` — Expected: PASS toàn bộ.
- [ ] **Step 5: Kiểm bằng mắt** như Task 2 (Claude in Chrome) — slide 18 (bố cục còn một thẻ), hai theme. Xong thì dừng server `http.server`.
- [ ] **Step 6: Commit** — `git add -A docs/presentation tests/presentation && git commit -m "docs(presentation): bean sprouts only, retire the developer deck"`

---

### Task 6: Ghi lại spec và dọn tham chiếu

**Files:**
- Modify: `docs/superpowers/specs/2026-11-19-gia-do-presentation-design.md:13-15,30` (ghi chú rằng `deck.html` đã gộp vào deck này theo spec 2026-11-29)
- Add: `docs/superpowers/specs/2026-11-29-merged-deck-design.md`, plan này

- [ ] **Step 1:** Ở dòng 30 của spec 2026-11-19, thay "Không thay hay xoá `deck.html` cũ." bằng "~~Không thay hay xoá `deck.html` cũ.~~ Đã gộp và xoá theo `2026-11-29-merged-deck-design.md`."
- [ ] **Step 2: Run** `grep -rn "presentation/deck.html" --include=*.ts --include=*.md . | grep -v node_modules` — Expected: chỉ còn trong các spec/plan lịch sử, không trong `scripts/` hay `tests/`.
- [ ] **Step 3: Run** `npm test` — Expected: PASS.
- [ ] **Step 4: Commit** — `git add docs/superpowers && git commit -m "docs: merged deck spec and plan"`
