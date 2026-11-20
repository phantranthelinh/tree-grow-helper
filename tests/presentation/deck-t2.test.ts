import { describe, expect, it } from 'vitest'
import { extractScriptBlock } from '../../scripts/deck-blocks'
import { html, notes, pos, section, text } from './deckHarness'

describe('slide 6 comparison and the pipeline map', () => {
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
    const lane = (n: number) => [...section('s22-pipeline').split('class="s22-lane"')[n]!.matchAll(/class="s22-st"( data-slide="([^"]+)")?>([^<]+)(?:<b>(\d+)<\/b>)?/g)]
    expect(lane(1).map((m) => (m[3] as string).trim())).toEqual(['Nạp tài liệu', 'Cắt đoạn', 'Embedding', 'Lưu'])
    expect(lane(2).map((m) => (m[3] as string).trim())).toEqual(['Câu hỏi', 'Embedding câu hỏi', 'Tìm', 'Ghép đề', 'Model sinh câu trả lời', 'Ghi nguồn'])
    for (const m of [...lane(1), ...lane(2)]) if (m[2]) expect(Number(m[4])).toBe(pos(m[2] as string))
  })
})
