import { describe, expect, it } from 'vitest'
import { chunkDocument } from '../rag/textChunk'
import {
  annotateChunks,
  chunkStats,
  fixedChunks,
  recursiveChunks,
  semanticChunks,
  structureChunks,
} from './chunkers'

describe('fixedChunks', () => {
  it('cuts every `size` chars, stepping back by the overlap, ignoring sentence ends', () => {
    const text = 'abcdefghij'.repeat(3) // 30 chars
    const chunks = fixedChunks(text, { size: 12, overlap: 4 })
    expect(chunks[0]).toBe('abcdefghijab')
    expect(chunks[1]).toBe('ijabcdefghij') // starts 8 chars in: 12 - 4
    expect(chunks.at(-1)?.endsWith('hij')).toBe(true)
  })

  it('with no overlap the chunks tile the text exactly', () => {
    const text = 'Một hai ba. Bốn năm sáu. Bảy tám chín.'
    expect(fixedChunks(text, { size: 10, overlap: 0 }).join('')).toBe(text)
  })

  it('clamps the overlap below half the size so it always advances', () => {
    const chunks = fixedChunks('x'.repeat(50), { size: 10, overlap: 9 })
    expect(chunks.length).toBeLessThan(20)
  })
})

describe('recursiveChunks', () => {
  it('is the production document chunker', () => {
    const text = 'Câu một dài vừa phải. '.repeat(40)
    expect(recursiveChunks(text, { size: 200, overlap: 40 })).toEqual(chunkDocument(text, { size: 200, overlap: 40 }))
  })
})

describe('structureChunks', () => {
  const doc = [
    '2.1 Nhiệt độ',
    '',
    'Giá cần ấm. Ủ ở 27 - 30°C cho kết quả tốt nhất.',
    '',
    'Nước: tưới đều mỗi ngày bằng nước sạch.',
  ].join('\n')

  it('keeps one chunk per paragraph and folds a short heading into the paragraph after it', () => {
    expect(structureChunks(doc, { size: 600, overlap: 0 })).toEqual([
      '2.1 Nhiệt độ Giá cần ấm. Ủ ở 27 - 30°C cho kết quả tốt nhất.',
      'Nước: tưới đều mỗi ngày bằng nước sạch.',
    ])
  })

  it('splits a paragraph longer than the size with the recursive chunker', () => {
    const long = 'Câu này nói về tưới nước cho giá. '.repeat(30)
    const chunks = structureChunks(`Đầu đề\n\n${long}`, { size: 200, overlap: 0 })
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.every((c) => c.length <= 200 + 40)).toBe(true)
  })
})

describe('semanticChunks', () => {
  const sentences = ['A1.', 'A2.', 'A3.', 'B1.', 'B2.', 'B3.']
  // Two topics: A-sentences point one way, B-sentences another.
  const embeddings = [
    [1, 0],
    [0.99, 0.1],
    [0.98, 0.15],
    [0.1, 1],
    [0.12, 0.99],
    [0.15, 0.98],
  ]

  it('breaks where neighbouring sentences are least alike', () => {
    const { chunks } = semanticChunks({ sentences, embeddings, size: 600, breakPercentile: 20 })
    expect(chunks).toEqual(['A1. A2. A3.', 'B1. B2. B3.'])
  })

  it('also breaks when a chunk would grow past the size', () => {
    const { chunks } = semanticChunks({ sentences, embeddings, size: 8, breakPercentile: 20 })
    expect(chunks.every((c) => c.length <= 8)).toBe(true)
    expect(chunks.length).toBeGreaterThan(2)
  })

  it('returns a single sentence as one chunk', () => {
    expect(semanticChunks({ sentences: ['Chỉ một câu.'], embeddings: [[1, 0]], size: 600 }).chunks).toEqual([
      'Chỉ một câu.',
    ])
  })
})

describe('annotateChunks', () => {
  it('measures the text a chunk repeats from the end of the previous one', () => {
    const [first, second] = annotateChunks(['Câu một. Câu hai kết thúc.', 'Câu hai kết thúc. Câu ba.'])
    expect(first?.overlapChars).toBe(0)
    expect(second?.overlapChars).toBe('Câu hai kết thúc.'.length)
  })

  it('flags chunks that start or end in the middle of a sentence', () => {
    const [a, b] = annotateChunks(['Giá đỗ cần nhiệt độ ấm và', 'độ ẩm cao để nảy mầm.'])
    expect(a).toMatchObject({ endsMid: true, startsMid: false })
    expect(b).toMatchObject({ endsMid: false, startsMid: true })
  })
})

describe('chunkStats', () => {
  it('summarises count, lengths and mid-sentence cuts', () => {
    const stats = chunkStats(annotateChunks(['Một hai.', 'ba bốn năm', 'Sáu.']))
    expect(stats).toEqual({ count: 3, avgLen: 7, minLen: 4, maxLen: 10, midCuts: 1 })
  })
})
