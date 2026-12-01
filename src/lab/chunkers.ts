import { cosineSimilarity } from '../rag/store'
import { chunkDocument } from '../rag/textChunk'

export const CHUNK_STRATEGIES = ['recursive', 'fixed', 'semantic', 'structure'] as const
export type ChunkStrategy = (typeof CHUNK_STRATEGIES)[number]

export interface SizeOptions {
  size: number
  overlap: number
}

/** Same clamp as the production chunker: an overlap of half the size or more would never advance. */
function clampOverlap(size: number, overlap: number): number {
  return Math.max(0, Math.min(overlap, Math.ceil(size / 2) - 1))
}

/** Windows of `size` characters, each starting `size - overlap` after the last, blind to words and sentences. */
export function fixedChunks(text: string, { size, overlap }: SizeOptions): string[] {
  const norm = text.replace(/\s+/g, ' ').trim()
  if (norm.length === 0) return []
  const step = size - clampOverlap(size, overlap)
  const chunks: string[] = []
  for (let start = 0; start < norm.length; start += step) {
    chunks.push(norm.slice(start, start + size))
    if (start + size >= norm.length) break
  }
  return chunks
}

/** The chunker production uses for documents: lines, then sentences, then words. */
export function recursiveChunks(text: string, { size, overlap }: SizeOptions): string[] {
  return chunkDocument(text, { size, overlap })
}

/** A short paragraph with no closing punctuation reads as a heading ("2.1 Nhiệt độ", "BÀI TRUYỀN THÔNG 1:"). */
function isHeading(paragraph: string): boolean {
  return paragraph.length <= 120 && !/[.!?;…]$/.test(paragraph)
}

/**
 * One chunk per paragraph (blank-line separated), with each heading folded into the paragraph after it so it never
 * stands alone. A paragraph longer than `size` is split further by the recursive chunker.
 */
export function structureChunks(text: string, opts: SizeOptions): string[] {
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter((p) => p.length > 0)
  const sections: string[] = []
  let heading = ''
  for (const p of paragraphs) {
    if (isHeading(p)) {
      heading = heading ? `${heading} ${p}` : p
      continue
    }
    sections.push(heading ? `${heading} ${p}` : p)
    heading = ''
  }
  if (heading) sections.push(heading)
  return sections.flatMap((s) => (s.length <= opts.size ? [s] : recursiveChunks(s, opts)))
}

export interface SemanticInput {
  sentences: string[]
  /** One embedding per sentence, same order. */
  embeddings: number[][]
  size: number
  /** Break at the boundaries whose similarity falls in this lowest percentage. Default 20. */
  breakPercentile?: number
}

/** Linear-interpolated percentile of an unsorted list. */
function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b)
  if (sorted.length === 0) return -Infinity
  const pos = (Math.min(100, Math.max(0, p)) / 100) * (sorted.length - 1)
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  const a = sorted[lo] as number
  const b = sorted[hi] as number
  return a + (b - a) * (pos - lo)
}

/**
 * Semantic chunking: walk the sentences and start a new chunk where two neighbouring sentences are less alike than
 * the `breakPercentile` threshold (a topic shift), or where the next sentence would push the chunk past `size`.
 * No overlap. `threshold` is returned so the page can show where the cut-off fell.
 */
export function semanticChunks({ sentences, embeddings, size, breakPercentile = 20 }: SemanticInput): {
  chunks: string[]
  threshold: number
} {
  if (sentences.length === 0) return { chunks: [], threshold: 0 }
  const sims = sentences
    .slice(1)
    .map((_, i) => cosineSimilarity(embeddings[i] ?? [], embeddings[i + 1] ?? []))
  const threshold = percentile(sims, breakPercentile)
  const chunks: string[] = []
  let cur: string[] = [sentences[0] as string]
  for (let i = 1; i < sentences.length; i++) {
    const s = sentences[i] as string
    const topicShift = (sims[i - 1] ?? 1) < threshold
    const tooLong = [...cur, s].join(' ').length > size
    if (topicShift || tooLong) {
      chunks.push(cur.join(' '))
      cur = [s]
    } else {
      cur.push(s)
    }
  }
  chunks.push(cur.join(' '))
  return { chunks, threshold: Number.isFinite(threshold) ? threshold : 0 }
}

export interface ChunkView {
  text: string
  length: number
  /** Leading characters repeated from the end of the previous chunk. */
  overlapChars: number
  /** Starts with a lowercase letter, i.e. inside a sentence. */
  startsMid: boolean
  /** Ends without sentence-closing punctuation. */
  endsMid: boolean
}

const MIN_OVERLAP = 8

function sharedOverlap(prev: string, cur: string): number {
  for (let k = Math.min(prev.length, cur.length); k >= MIN_OVERLAP; k--) {
    if (prev.endsWith(cur.slice(0, k))) return k
  }
  return 0
}

function startsLowercase(text: string): boolean {
  const ch = text.trimStart()[0]
  return ch !== undefined && ch !== ch.toUpperCase() && ch === ch.toLowerCase()
}

export function annotateChunks(chunks: string[]): ChunkView[] {
  return chunks.map((text, i) => ({
    text,
    length: text.length,
    overlapChars: i > 0 ? sharedOverlap(chunks[i - 1] as string, text) : 0,
    startsMid: startsLowercase(text),
    endsMid: !/[.!?;:…"”')\]]$/.test(text.trimEnd()),
  }))
}

export interface ChunkStats {
  count: number
  avgLen: number
  minLen: number
  maxLen: number
  /** Chunks that start or end inside a sentence. */
  midCuts: number
}

export function chunkStats(views: ChunkView[]): ChunkStats {
  const lens = views.map((v) => v.length)
  return {
    count: views.length,
    avgLen: lens.length === 0 ? 0 : Math.round(lens.reduce((a, c) => a + c, 0) / lens.length),
    minLen: lens.length === 0 ? 0 : Math.min(...lens),
    maxLen: lens.length === 0 ? 0 : Math.max(...lens),
    midCuts: views.filter((v) => v.startsMid || v.endsMid).length,
  }
}
