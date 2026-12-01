/**
 * Self-contained RAG Lab page: inline CSS + vanilla JS, no build step, no external assets. Everything it shows comes
 * from /api/lab/*. Written with String.raw so the client code keeps its regex and "\n" escapes; the client code
 * itself must therefore avoid backticks and "${".
 */
export function renderLabPage(): string {
  return PAGE
}

const PAGE = String.raw`<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>RAG Lab</title>
<style>
  :root {
    color-scheme: light dark;
    --bg: #f5f6f8; --card: #ffffff; --ink: #1b1f24; --muted: #667085; --line: #e3e6ea; --soft: #f0f2f5;
    --accent: #2f7d32; --accent-ink: #ffffff; --accent-soft: #e8f3e8;
    --ov: #fde68a; --ov-ink: #713f12; --cut: #d92d20;
    --ok: #067647; --ok-bg: #dcfae6; --mmr: #5925dc; --mmr-bg: #ebe9fe; --no: #b42318; --no-bg: #fee4e2;
    --out: #475467; --out-bg: #eaecf0; --lex: #026aa2; --lex-bg: #e0f2fe;
    --mono: ui-monospace, SFMono-Regular, Consolas, monospace;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #14161a; --card: #1c1f25; --ink: #e7e9ec; --muted: #98a2b3; --line: #2c313a; --soft: #232730;
      --accent: #5cb860; --accent-ink: #0c130c; --accent-soft: #1d2b1e;
      --ov: #5c4a12; --ov-ink: #fde68a; --cut: #f97066;
      --ok: #75e0a7; --ok-bg: #0f2e1f; --mmr: #bdb4fe; --mmr-bg: #2a2150; --no: #fda29b; --no-bg: #3a1714;
      --out: #cfd4dc; --out-bg: #2c313a; --lex: #7cd4fd; --lex-bg: #0b2a3d;
    }
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--ink); font: 15px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  a { color: var(--accent); }
  code { font-family: var(--mono); font-size: .9em; }
  .wrap { max-width: 1440px; margin: 0 auto; padding: 20px 16px 80px; }
  .top { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 12px; margin-bottom: 12px; }
  h1 { margin: 0; font-size: 1.6rem; letter-spacing: -.01em; }
  .sub { margin: 2px 0 0; color: var(--muted); }
  .status { display: flex; align-items: center; gap: 8px; font-size: .88rem; color: var(--muted); flex-wrap: wrap; }
  .dot { width: 10px; height: 10px; border-radius: 50%; background: var(--line); display: inline-block; }
  .dot.ok { background: var(--ok); } .dot.down { background: var(--cut); }
  nav.steps { position: sticky; top: 0; z-index: 5; display: flex; gap: 6px; padding: 8px 0; background: var(--bg); margin-bottom: 8px; }
  nav.steps a { text-decoration: none; color: var(--ink); background: var(--card); border: 1px solid var(--line); border-radius: 999px; padding: 4px 12px; font-size: .88rem; }
  nav.steps a b { color: var(--accent); margin-right: 4px; }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 18px; margin-bottom: 18px; scroll-margin-top: 52px; }
  .sec-head { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
  .sec-head h2 { margin: 0; font-size: 1.2rem; }
  .sec-head p { margin: 0; color: var(--muted); }
  .step-n { display: inline-grid; place-items: center; width: 26px; height: 26px; border-radius: 50%; background: var(--accent); color: var(--accent-ink); font-weight: 700; font-size: .9rem; align-self: center; }
  .controls { display: flex; flex-wrap: wrap; gap: 10px 18px; align-items: flex-end; margin-bottom: 12px; }
  .controls label { display: flex; flex-direction: column; gap: 4px; font-size: .78rem; font-weight: 600; color: var(--muted); }
  .controls label.check { flex-direction: row; align-items: center; gap: 6px; font-size: .9rem; color: var(--ink); font-weight: 500; }
  select, input[type=number], input[type=text] { font: inherit; color: inherit; background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 7px 10px; }
  input[type=number] { width: 92px; }
  .check input[type=number] { width: 76px; padding: 4px 8px; }
  button { font: inherit; font-weight: 600; border: 1px solid var(--line); background: var(--soft); color: var(--ink); border-radius: 8px; padding: 8px 16px; cursor: pointer; }
  button.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); }
  button:disabled { opacity: .55; cursor: wait; }
  .muted { color: var(--muted); }
  .err { background: var(--no-bg); color: var(--no); border-radius: 8px; padding: 8px 12px; margin: 8px 0; }
  .doc-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
  .doc-tabs button { font-weight: 500; padding: 6px 12px; }
  .doc-tabs button.on { background: var(--accent-soft); border-color: var(--accent); color: var(--ink); }
  .doc-tabs small { color: var(--muted); margin-left: 6px; }
  .cols { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); }
  .col { border: 1px solid var(--line); border-radius: 12px; overflow: hidden; display: flex; flex-direction: column; min-width: 0; }
  .col > header { padding: 10px 12px; background: var(--soft); border-bottom: 1px solid var(--line); }
  .col > header h3 { margin: 0; font-size: 1rem; }
  .col > header p { margin: 2px 0 0; font-size: .84rem; color: var(--muted); }
  .stats { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: .84rem; margin-top: 6px; }
  .stats b { font-variant-numeric: tabular-nums; }
  .list { padding: 10px; display: flex; flex-direction: column; gap: 8px; max-height: 68vh; overflow: auto; }
  .chunk { border: 1px solid var(--line); border-radius: 10px; padding: 8px 10px; background: var(--card); }
  .chunk.mid { border-left: 3px solid var(--cut); }
  .chunk header { display: flex; gap: 8px; align-items: center; font-size: .78rem; color: var(--muted); margin-bottom: 4px; flex-wrap: wrap; }
  .chunk header b { color: var(--ink); }
  .chunk p { margin: 0; font-size: .9rem; white-space: pre-wrap; overflow-wrap: anywhere; }
  mark.ov { background: var(--ov); color: var(--ov-ink); border-radius: 3px; padding: 0 1px; }
  .cut { color: var(--cut); font-weight: 700; margin: 0 2px; }
  .tag { font-size: .72rem; border-radius: 999px; padding: 1px 8px; font-weight: 600; }
  .tag.warn { background: var(--no-bg); color: var(--no); }
  .tag.ov { background: var(--ov); color: var(--ov-ink); }
  .legend { display: flex; flex-wrap: wrap; gap: 14px; font-size: .82rem; color: var(--muted); margin: 0 0 10px; }
  .ask { display: flex; gap: 8px; margin-bottom: 8px; }
  .ask input { flex: 1; font-size: 1rem; padding: 10px 12px; }
  .presets { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
  .presets button { font-weight: 500; font-size: .85rem; padding: 5px 10px; border-radius: 999px; }
  ol.pipeline { display: flex; flex-wrap: wrap; gap: 6px; list-style: none; padding: 0; margin: 0 0 14px; counter-reset: step; }
  ol.pipeline li { counter-increment: step; background: var(--soft); border-radius: 8px; padding: 6px 10px; font-size: .84rem; }
  ol.pipeline li::before { content: counter(step) ". "; color: var(--accent); font-weight: 700; }
  ol.pipeline li.off { opacity: .45; text-decoration: line-through; }
  .search-block { margin-bottom: 18px; }
  .search-block h3 { margin: 0 0 4px; font-size: 1rem; }
  .search-block .meta { font-size: .84rem; color: var(--muted); margin-bottom: 8px; }
  .tbl { overflow-x: auto; border: 1px solid var(--line); border-radius: 10px; }
  table { width: 100%; border-collapse: collapse; font-size: .86rem; }
  th, td { text-align: left; padding: 7px 10px; border-bottom: 1px solid var(--line); vertical-align: top; }
  th { background: var(--soft); font-size: .76rem; text-transform: uppercase; letter-spacing: .03em; color: var(--muted); white-space: nowrap; }
  td.num { font-family: var(--mono); white-space: nowrap; font-variant-numeric: tabular-nums; }
  td.num small, td small { color: var(--muted); display: block; font-family: inherit; }
  tr.picked td { background: var(--ok-bg); }
  tr.row { cursor: pointer; }
  .src { font-weight: 600; font-size: .82rem; }
  .grp { font-weight: 500; font-size: .72rem; color: var(--muted); border: 1px solid var(--line); border-radius: 999px; padding: 0 6px; margin-left: 4px; }
  .txt .full { display: none; } tr.open .txt .full { display: inline; } tr.open .txt .short { display: none; }
  .txt { white-space: pre-wrap; overflow-wrap: anywhere; max-width: 720px; }
  .pill { display: inline-block; font-size: .74rem; font-weight: 700; border-radius: 999px; padding: 1px 8px; margin: 0 4px 2px 0; white-space: nowrap; }
  .pill.ok { background: var(--ok-bg); color: var(--ok); border: 1px solid var(--ok); }
  .pill.mmr { background: var(--mmr-bg); color: var(--mmr); } .pill.no { background: var(--no-bg); color: var(--no); }
  .pill.out { background: var(--out-bg); color: var(--out); } .pill.lex { background: var(--lex-bg); color: var(--lex); }
  .more { margin-top: 8px; }
  .stale { position: relative; opacity: .5; }
  .stale::before { content: "Cấu hình đã đổi — bấm lại để cập nhật"; position: sticky; top: 52px; display: block; z-index: 2; background: var(--no-bg); color: var(--no); font-weight: 600; font-size: .85rem; padding: 6px 10px; border-radius: 8px; margin-bottom: 8px; opacity: 1; }
  .answer-body { padding: 12px; white-space: pre-wrap; min-height: 120px; font-size: .95rem; overflow-wrap: anywhere; }
  .answer-body.wait { color: var(--muted); font-style: italic; }
  .caret::after { content: "▍"; animation: blink 1s steps(1) infinite; color: var(--accent); }
  @keyframes blink { 50% { opacity: 0; } }
  details { border-top: 1px solid var(--line); padding: 8px 12px; font-size: .84rem; }
  details pre { white-space: pre-wrap; font-family: var(--mono); font-size: .78rem; max-height: 360px; overflow: auto; background: var(--soft); padding: 8px; border-radius: 8px; overflow-wrap: anywhere; }
  .row-actions { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; flex-wrap: wrap; }
  @media (max-width: 640px) { .ask { flex-direction: column; } .txt { max-width: 70vw; } }
</style>
</head>
<body>
<div class="wrap">
  <div class="top">
    <div>
      <h1>RAG Lab</h1>
      <p class="sub">Chunking → retrieval &amp; re-rank → LLM trả lời, trên dữ liệu thật của cây <b id="plant">…</b></p>
    </div>
    <div class="status"><span class="dot" id="dot"></span><span id="status">Đang kiểm tra…</span><span>· embedding <code id="embed">—</code></span><a href="/setup">/setup</a></div>
  </div>
  <nav class="steps"><a href="#s1"><b>1</b>Chunking</a><a href="#s2"><b>2</b>Retrieval &amp; re-rank</a><a href="#s3"><b>3</b>Trước / sau RAG</a></nav>

  <section class="card" id="s1">
    <div class="sec-head"><span class="step-n">1</span><h2>Chunking</h2><p>Tài liệu được chia thành chunk thế nào trước khi embedding.</p></div>
    <div class="controls">
      <label>Strategy A<select id="stratA"></select></label>
      <label>Strategy B (so sánh)<select id="stratB"></select></label>
      <label>Chunk size (ký tự)<input id="size" type="number" min="100" max="4000" step="50"></label>
      <label class="check"><input id="ovOn" type="checkbox" checked> Overlap <input id="ov" type="number" min="0" max="2000" step="10"> ký tự</label>
      <label>Semantic breakpoint (%)<input id="pct" type="number" min="1" max="99" value="20"></label>
      <button id="btnChunk" class="primary" type="button">Chunk</button>
    </div>
    <p class="legend"><span><mark class="ov">vàng</mark> = overlap lặp lại từ chunk trước</span><span><span class="cut">✂</span> = cắt giữa câu</span></p>
    <div class="doc-tabs" id="docTabs"></div>
    <div id="chunkErr"></div>
    <div class="cols" id="chunkCols"></div>
  </section>

  <section class="card" id="s2">
    <div class="sec-head"><span class="step-n">2</span><h2>Retrieval &amp; re-rank</h2><p>Câu hỏi tìm ra chunk nào, và mỗi bước giữ hay bỏ chunk nào.</p></div>
    <form class="ask" id="askForm"><input id="q" type="text" autocomplete="off" value="Ủ giá đỗ cần nhiệt độ bao nhiêu?"><button id="btnSearch" class="primary" type="submit">Search</button></form>
    <div class="presets" id="presets"></div>
    <div class="controls">
      <label class="check"><input id="hybrid" type="checkbox" checked> Hybrid: dense + BM25 (RRF)</label>
      <label class="check"><input id="mmr" type="checkbox" checked> MMR (λ <span id="lambdaV">0.7</span>)</label>
      <label class="check"><input id="incProfile" type="checkbox" checked> Gồm hồ sơ cây + bệnh (như production)</label>
    </div>
    <ol class="pipeline" id="pipeline">
      <li><b>Dense</b>: cosine giữa embedding câu hỏi và từng chunk</li>
      <li id="pBm25"><b>BM25</b>: điểm khớp từ khoá</li>
      <li id="pRrf"><b>RRF</b>: gộp hai bảng xếp hạng</li>
      <li><b>Margin</b>: bỏ chunk kém top-1 quá <span id="marginV">0.15</span> (trừ chunk BM25 xếp trong top-K)</li>
      <li id="pMmr"><b>MMR</b>: chọn <span id="topkV">4</span> chunk vừa sát câu hỏi vừa khác nhau</li>
    </ol>
    <div id="searchErr"></div>
    <div id="searchOut"></div>
  </section>

  <section class="card" id="s3">
    <div class="sec-head"><span class="step-n">3</span><h2>Trước / sau RAG</h2><p>Cùng model, cùng system prompt; chỉ khác có khối tri thức (các chunk được chọn ở bước 2) hay không.</p></div>
    <div class="row-actions"><button id="btnAnswer" class="primary" type="button">Hỏi LLM</button><span class="muted" id="answerHint"></span></div>
    <div id="answerErr"></div>
    <div class="cols" id="answerCols"></div>
  </section>
</div>

<script>
(function () {
  'use strict';
  var STRATS = {
    recursive: { name: 'Recursive', blurb: 'Dòng → câu → từ, overlap theo câu. Production đang dùng cho tài liệu.' },
    fixed: { name: 'Fixed-size', blurb: 'Cắt đúng mỗi N ký tự, không xét câu hay từ.' },
    semantic: { name: 'Semantic', blurb: 'Embedding từng câu, cắt ở chỗ hai câu liền nhau ít giống nhau nhất. Không overlap.' },
    structure: { name: 'Structure', blurb: 'Theo đoạn văn và heading; đoạn dài cắt tiếp bằng recursive. Hồ sơ cây được chunking kiểu này.' }
  };
  var ORDER = ['recursive', 'fixed', 'semantic', 'structure'];
  var PRESETS = [
    'Ủ giá đỗ cần nhiệt độ bao nhiêu?',
    'Ngâm đỗ xanh làm giá bao lâu, nước bao nhiêu độ?',
    'Nước kẹo làm giá là gì, có nguy hiểm không?',
    '6-BAP là gì?',
    'Bao lâu thì tưới giá một lần?',
    'Giá đỗ có cần chiếu đèn hay phơi nắng không?'
  ];
  var GROUP = { doc: 'tài liệu', profile: 'hồ sơ cây', disease: 'bệnh' };
  var ROW_LIMIT = 12;

  var S = { info: null, doc: null, chunks: {}, search: {}, showAll: {} };
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fixed(n, d) { return typeof n === 'number' ? n.toFixed(d) : '—'; }

  async function getJson(url) {
    var res = await fetch(url);
    var body = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(body.message || ('HTTP ' + res.status));
    return body;
  }
  async function postJson(url, data) {
    var res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
    var body = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(body.message || (body.error ? body.error : 'HTTP ' + res.status));
    return body;
  }
  function showErr(id, err) { $(id).innerHTML = err ? '<div class="err">' + esc(err.message || err) + '</div>' : ''; }
  function busy(btn, on, label) {
    if (!btn.dataset.label) btn.dataset.label = btn.textContent;
    btn.disabled = on;
    btn.textContent = on ? label : btn.dataset.label;
  }

  // ---- controls -------------------------------------------------------------
  function strategies() {
    var a = $('stratA').value, b = $('stratB').value;
    return b && b !== a ? [a, b] : [a];
  }
  function chunkCfg(strategy) {
    return {
      strategy: strategy,
      size: Number($('size').value) || 600,
      overlap: $('ovOn').checked ? (Number($('ov').value) || 0) : 0,
      breakPercentile: Number($('pct').value) || 20
    };
  }
  function searchCfg(strategy) {
    var c = chunkCfg(strategy);
    c.question = $('q').value.trim();
    c.hybrid = $('hybrid').checked;
    c.mmr = $('mmr').checked;
    c.includeProfile = $('incProfile').checked;
    return c;
  }
  function slot(strategy) { return strategies()[0] === strategy ? 'A' : 'B'; }

  // ---- 1. chunking ------------------------------------------------------------
  function renderTabs() {
    var docs = (S.info && S.info.sources) || [];
    $('docTabs').innerHTML = docs.map(function (d) {
      return '<button type="button" data-doc="' + esc(d.id) + '" class="' + (d.id === S.doc ? 'on' : '') + '" title="' + esc(d.title) + '">' +
        esc(d.short) + '<small>' + d.length.toLocaleString('vi-VN') + ' ký tự</small></button>';
    }).join('');
  }
  function chunkCard(c, i) {
    var ov = Math.min(c.overlapChars, c.text.length);
    var mid = c.startsMid || c.endsMid;
    var body = (c.startsMid ? '<span class="cut" title="Bắt đầu giữa câu">✂</span>' : '') +
      (ov ? '<mark class="ov" title="Overlap: lặp lại từ cuối chunk trước">' + esc(c.text.slice(0, ov)) + '</mark>' : '') +
      esc(c.text.slice(ov)) +
      (c.endsMid ? '<span class="cut" title="Kết thúc giữa câu">✂</span>' : '');
    var tags = (mid ? '<span class="tag warn">cắt giữa câu</span>' : '') + (ov ? '<span class="tag ov">overlap ' + ov + '</span>' : '');
    return '<article class="chunk' + (mid ? ' mid' : '') + '"><header><b>#' + (i + 1) + '</b><span>' + c.length + ' ký tự</span>' + tags + '</header><p>' + body + '</p></article>';
  }
  function statsLine(st) {
    return '<span><b>' + st.count + '</b> chunk</span><span>TB <b>' + st.avgLen + '</b> ký tự (' + st.minLen + '–' + st.maxLen + ')</span>' +
      '<span><b>' + st.midCuts + '</b> chunk cắt giữa câu</span>';
  }
  function renderChunks() {
    $('chunkCols').innerHTML = strategies().map(function (s) {
      var res = S.chunks[s];
      var head = '<header><h3>' + slot(s) + ' · ' + esc(STRATS[s].name) + '</h3><p>' + esc(STRATS[s].blurb) + '</p>';
      if (!res) return '<div class="col">' + head + '</header><div class="list muted">Đang chunking…</div></div>';
      if (res.error) return '<div class="col">' + head + '</header><div class="list"><div class="err">' + esc(res.error) + '</div></div></div>';
      var doc = res.docs.filter(function (d) { return d.id === S.doc; })[0] || res.docs[0];
      if (!doc) return '<div class="col">' + head + '</header><div class="list muted">Không có tài liệu.</div></div>';
      var thr = typeof doc.threshold === 'number' ? '<span>ngưỡng cosine <b>' + fixed(doc.threshold, 3) + '</b></span>' : '';
      return '<div class="col">' + head +
        '<div class="stats"><span class="muted">Tài liệu này:</span>' + statsLine(doc.stats) + thr + '</div>' +
        '<div class="stats"><span class="muted">Cả ' + res.docs.length + ' tài liệu:</span>' + statsLine(res.total) + '</div></header>' +
        '<div class="list">' + doc.chunks.map(chunkCard).join('') + '</div></div>';
    }).join('');
  }
  async function runChunk() {
    var btn = $('btnChunk');
    busy(btn, true, 'Đang chunking…');
    showErr('chunkErr', null);
    S.chunks = {};
    renderChunks();
    try {
      var list = strategies();
      for (var i = 0; i < list.length; i++) {
        var s = list[i];
        try { S.chunks[s] = await postJson('/api/lab/chunks', chunkCfg(s)); }
        catch (err) { S.chunks[s] = { error: err.message }; }
        renderChunks();
      }
    } finally { busy(btn, false); }
  }

  // ---- 2. retrieval & re-rank -------------------------------------------------
  function outcomeCell(r, labels, trace) {
    var rescued = r.rescued ? '<span class="pill lex" title="Dense kém top-1 quá margin nhưng BM25 xếp trong top-K nên được giữ">BM25 cứu</span>' : '';
    switch (r.outcome) {
      case 'picked':
        return '<span class="pill ok">✓ chọn #' + r.pick + '</span>' + rescued +
          (trace.lambda < 1 && r.similarTo ? '<small>giống nhất chunk đã chọn: ' + fixed(r.similarTo.sim, 2) + '</small>' : '');
      case 'mmr':
        return '<span class="pill mmr">✗ MMR</span><small>trùng ý ' + esc(labels[r.similarTo && r.similarTo.id] || '') + ' (' + fixed(r.similarTo && r.similarTo.sim, 2) + ')</small>';
      case 'margin':
        return '<span class="pill no">✗ margin</span><small>kém top-1 ' + fixed(trace.top1 - r.dense, 3) + '</small>';
      case 'min_score':
        return '<span class="pill no">✗ min score</span>';
      default:
        return '<span class="pill out">' + (trace.lambda < 1 ? 'ngoài pool MMR' : 'ngoài top-K') + '</span>' + rescued;
    }
  }
  function rowHtml(r, labels, trace) {
    var preview = r.text.length > 170 ? r.text.slice(0, 170) + '…' : r.text;
    return '<tr class="row' + (r.outcome === 'picked' ? ' picked' : '') + '">' +
      '<td>' + outcomeCell(r, labels, trace) + '</td>' +
      '<td><div class="src">' + esc(r.label) + '<span class="grp">' + esc(GROUP[r.group] || r.group) + '</span></div>' +
      '<div class="txt"><span class="short">' + esc(preview) + '</span><span class="full">' + esc(r.text) + '</span></div></td>' +
      '<td class="num">' + fixed(r.dense, 3) + '<small>#' + (r.denseRank + 1) + '</small></td>' +
      '<td class="num">' + (!trace.hybrid ? '<span class="muted">tắt</span>' : typeof r.lexical === 'number' ? fixed(r.lexical, 2) + '<small>#' + (r.lexRank + 1) + '</small>' : '<span class="muted">—</span>') + '</td>' +
      '<td class="num">' + (trace.hybrid ? '#' + (r.fusedRank + 1) : '<span class="muted">—</span>') + '</td></tr>';
  }
  function renderSearch() {
    $('searchOut').classList.remove('stale');
    var hybrid = $('hybrid').checked, mmr = $('mmr').checked;
    $('pBm25').classList.toggle('off', !hybrid);
    $('pRrf').classList.toggle('off', !hybrid);
    $('pMmr').innerHTML = mmr ? '<b>MMR</b>: chọn <span id="topkV">' + topK() + '</span> chunk vừa sát câu hỏi vừa khác nhau' : '<b>Top-K</b>: lấy ' + topK() + ' chunk đầu (MMR tắt)';
    $('searchOut').innerHTML = strategies().map(function (s) {
      var res = S.search[s];
      var title = '<h3>' + slot(s) + ' · ' + esc(STRATS[s].name) + '</h3>';
      if (!res) return '<div class="search-block">' + title + '<div class="meta">Đang tìm…</div></div>';
      if (res.error) return '<div class="search-block">' + title + '<div class="err">' + esc(res.error) + '</div></div>';
      var labels = {};
      res.rows.forEach(function (r) { labels[r.id] = r.label; });
      var picked = res.rows.filter(function (r) { return r.outcome === 'picked'; }).sort(function (a, b) { return a.pick - b.pick; });
      var all = !!S.showAll[s];
      var rows = res.rows.filter(function (r, i) { return all || i < ROW_LIMIT || r.outcome === 'picked'; });
      var more = res.rows.length > rows.length || all
        ? '<button type="button" class="more" data-more="' + s + '">' + (all ? 'Thu gọn' : 'Xem tất cả ' + res.rows.length + ' chunk') + '</button>' : '';
      return '<div class="search-block">' + title +
        '<div class="meta">' + res.storeSize + ' chunk trong vector store · top-1 dense ' + fixed(res.trace.top1, 3) +
        ' · được chọn: ' + picked.map(function (r) { return esc(r.label); }).join(', ') + ' · bấm một dòng để xem cả chunk</div>' +
        '<div class="tbl"><table><thead><tr><th>Kết quả</th><th>Chunk</th><th>Dense</th><th>BM25</th><th>RRF</th></tr></thead><tbody>' +
        rows.map(function (r) { return rowHtml(r, labels, res.trace); }).join('') + '</tbody></table></div>' + more + '</div>';
    }).join('');
  }
  function topK() { return (S.info && S.info.retrieval.topK) || 4; }
  async function runSearch() {
    if (!$('q').value.trim()) { $('q').focus(); return false; }
    var btn = $('btnSearch');
    busy(btn, true, 'Đang tìm…');
    showErr('searchErr', null);
    S.search = {};
    renderSearch();
    var ok = true;
    try {
      var list = strategies();
      for (var i = 0; i < list.length; i++) {
        var s = list[i];
        try { S.search[s] = await postJson('/api/lab/search', searchCfg(s)); }
        catch (err) { S.search[s] = { error: err.message }; ok = false; }
        renderSearch();
      }
    } finally { busy(btn, false); }
    return ok;
  }

  // ---- 3. before / after RAG --------------------------------------------------
  async function streamAnswer(body, on) {
    var res = await fetch('/api/lab/answer', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) {
      var j = await res.json().catch(function () { return {}; });
      throw new Error(j.message || ('HTTP ' + res.status));
    }
    var reader = res.body.getReader(), dec = new TextDecoder(), buf = '';
    for (;;) {
      var step = await reader.read();
      if (step.done) break;
      buf += dec.decode(step.value, { stream: true });
      var cut;
      while ((cut = buf.indexOf('\n\n')) >= 0) {
        var frame = buf.slice(0, cut), ev = 'message', data = '';
        buf = buf.slice(cut + 2);
        frame.split('\n').forEach(function (line) {
          if (line.indexOf('event: ') === 0) ev = line.slice(7);
          else if (line.indexOf('data: ') === 0) data += line.slice(6);
        });
        if (data) on(ev, JSON.parse(data));
      }
    }
  }
  function chunkLabel(strategy, id) {
    var res = S.search[strategy];
    var row = res && res.rows && res.rows.filter(function (r) { return r.id === id; })[0];
    return row ? row.label : id;
  }
  function promptText(messages) {
    return messages.map(function (m) { return '── ' + m.role + ' ──\n' + m.content; }).join('\n\n');
  }
  async function runAnswers() {
    if (!(await runSearch())) return;
    var btn = $('btnAnswer');
    busy(btn, true, 'Đang hỏi LLM…');
    showErr('answerErr', null);
    $('answerCols').classList.remove('stale');
    var list = strategies();
    var jobs = [{ mode: 'none', strategy: list[0], title: 'Không RAG', sub: 'Chỉ câu hỏi, không có chunk nào' }].concat(list.map(function (s) {
      return { mode: 'rag', strategy: s, title: 'Có RAG · ' + slot(s) + ' · ' + STRATS[s].name, sub: topK() + ' chunk từ bước 2' };
    }));
    $('answerCols').innerHTML = jobs.map(function (j, i) {
      return '<div class="col"><header><h3>' + esc(j.title) + '</h3><p id="ansMeta' + i + '">' + esc(j.sub) + '</p></header>' +
        '<div class="answer-body wait" id="ans' + i + '">Chờ tới lượt…</div>' +
        '<details><summary>Xem prompt gửi cho LLM</summary><pre id="ansPrompt' + i + '">—</pre></details></div>';
    }).join('');
    try {
      for (var i = 0; i < jobs.length; i++) {
        var j = jobs[i], out = $('ans' + i), meta = $('ansMeta' + i);
        out.textContent = 'Đang chờ LLM…';
        out.classList.add('wait');
        var text = '';
        try {
          await streamAnswer(Object.assign(searchCfg(j.strategy), { mode: j.mode }), function (ev, data) {
            if (ev === 'prompt') {
              $('ansPrompt' + i).textContent = promptText(data.messages);
              if (j.mode === 'rag') meta.textContent = 'Dùng ' + data.chunkIds.length + ' chunk: ' + data.chunkIds.map(function (id) { return chunkLabel(j.strategy, id); }).join(', ');
            } else if (ev === 'token') {
              if (!text) { out.classList.remove('wait'); out.classList.add('caret'); }
              text += data.text;
              out.textContent = text;
            } else if (ev === 'done') {
              meta.textContent += ' · ' + (data.ms / 1000).toFixed(1) + ' giây';
            } else if (ev === 'error') {
              throw new Error(data.message);
            }
          });
          if (!text) { out.textContent = '(LLM không trả về chữ nào)'; }
        } catch (err) {
          out.innerHTML = '<div class="err">' + esc(err.message) + '</div>';
        } finally {
          out.classList.remove('caret');
          out.classList.remove('wait');
        }
      }
    } finally { busy(btn, false); }
  }

  // ---- wiring -----------------------------------------------------------------
  function markStale() {
    ['searchOut', 'answerCols'].forEach(function (id) { if ($(id).innerHTML) $(id).classList.add('stale'); });
  }
  function fillSelects() {
    $('stratA').innerHTML = ORDER.map(function (s) { return '<option value="' + s + '">' + STRATS[s].name + '</option>'; }).join('');
    $('stratB').innerHTML = '<option value="">— không so sánh —</option>' + ORDER.map(function (s) { return '<option value="' + s + '">' + STRATS[s].name + '</option>'; }).join('');
    $('stratA').value = 'recursive';
    $('stratB').value = 'fixed';
  }
  async function loadInfo() {
    try {
      S.info = await getJson('/api/lab/info');
    } catch (err) {
      $('status').textContent = 'Không đọc được /api/lab/info: ' + err.message;
      $('dot').className = 'dot down';
      return;
    }
    var info = S.info;
    $('plant').textContent = info.plantName;
    $('embed').textContent = info.embedModel || '—';
    $('dot').className = 'dot ' + (info.ready ? 'ok' : 'down');
    $('status').textContent = info.ready ? 'LLM sẵn sàng' : 'Chưa kết nối LLM: chỉ xem được chunking fixed-size / recursive / structure';
    $('size').value = info.defaults.size;
    $('ov').value = info.defaults.overlap;
    $('lambdaV').textContent = info.retrieval.mmrLambda;
    $('marginV').textContent = info.retrieval.relMargin;
    $('topkV').textContent = info.retrieval.topK;
    var ctu = info.sources.filter(function (d) { return /ctu/.test(d.short); })[0];
    S.doc = (ctu || info.sources[0] || {}).id || null;
    renderTabs();
  }

  document.addEventListener('DOMContentLoaded', async function () {
    fillSelects();
    $('presets').innerHTML = PRESETS.map(function (q) { return '<button type="button" data-q="' + esc(q) + '">' + esc(q) + '</button>'; }).join('');
    $('presets').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-q]');
      if (!b) return;
      $('q').value = b.dataset.q;
      runSearch();
    });
    $('docTabs').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-doc]');
      if (!b) return;
      S.doc = b.dataset.doc;
      renderTabs();
      renderChunks();
    });
    $('searchOut').addEventListener('click', function (e) {
      var more = e.target.closest('button[data-more]');
      if (more) { S.showAll[more.dataset.more] = !S.showAll[more.dataset.more]; renderSearch(); return; }
      var tr = e.target.closest('tr.row');
      if (tr) tr.classList.toggle('open');
    });
    ['stratA', 'stratB', 'size', 'ovOn', 'ov', 'pct'].forEach(function (id) {
      $(id).addEventListener('change', function () { markStale(); runChunk(); });
    });
    ['hybrid', 'mmr', 'incProfile'].forEach(function (id) {
      $(id).addEventListener('change', function () {
        if (Object.keys(S.search).length) runSearch(); else markStale();
      });
    });
    $('btnChunk').addEventListener('click', runChunk);
    $('askForm').addEventListener('submit', function (e) { e.preventDefault(); runSearch(); });
    $('btnAnswer').addEventListener('click', runAnswers);
    await loadInfo();
    if (S.info) runChunk();
  });
})();
</script>
</body>
</html>
`
