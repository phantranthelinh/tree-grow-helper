import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { extractScriptBlock } from '../../scripts/deck-blocks'

export const DECK_PATH = fileURLToPath(new URL('../../docs/presentation/gia-do-deck.html', import.meta.url))

export interface SlideInfo {
  id: string
  part: string
  steps: number
  min: number
  text: string
  notes: string
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' }

export function plainText(fragment: string): string {
  return fragment
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, e: string) => ENTITIES[e] ?? '')
    .replace(/\s+/g, ' ')
    .trim()
}

function attr(tag: string, name: string): string {
  const m = tag.match(new RegExp(`\\b${name}="([^"]*)"`))
  if (!m) throw new Error(`missing ${name} in ${tag}`)
  return m[1] as string
}

export const html = readFileSync(DECK_PATH, 'utf8')

export const css = html.slice(html.indexOf('<style>'), html.indexOf('</style>'))

export const slides: SlideInfo[] = [...html.matchAll(/(<section class="slide"[^>]*>)([\s\S]*?)<\/section>/g)].map(([, open, body]) => {
  const tag = open as string
  const inner = body as string
  const aside = inner.match(/(<aside class="notes"[^>]*>)([\s\S]*?)<\/aside>/)
  return {
    id: attr(tag, 'id'),
    part: attr(tag, 'data-part'),
    steps: Number(attr(tag, 'data-steps')),
    min: aside ? Number(attr(aside[1] as string, 'data-min')) : NaN,
    text: plainText(aside ? inner.replace(aside[0], ' ') : inner),
    notes: aside ? plainText(aside[2] as string) : '',
  }
})

/** Runs the deck's pure logic block in a sandbox and returns its `DeckLogic` global. */
export function deckLogic<T>(): T {
  const ctx = vm.createContext({})
  vm.runInContext(extractScriptBlock(html, 'deck-logic'), ctx)
  const logic = (ctx as { DeckLogic?: T }).DeckLogic
  if (!logic) throw new Error('deck-logic did not define DeckLogic')
  return logic
}

export function slideById(id: string): SlideInfo {
  const s = slides.find((x) => x.id === id)
  if (!s) throw new Error(`no slide ${id}`)
  return s
}

export const text = (id: string): string => slideById(id).text
export const notes = (id: string): string => slideById(id).notes
/** 1-based position of a slide, the number a "slide N" reference must use. */
export const pos = (id: string): number => slides.indexOf(slideById(id)) + 1

/** Raw markup of one slide, without its closing tag. */
export function section(id: string): string {
  const start = html.indexOf(`<section class="slide" id="${id}"`)
  if (start < 0) throw new Error(`no slide ${id}`)
  return html.slice(start, html.indexOf('</section>', start))
}

/** Source of one slide's builder, up to the next `Deck.register`. */
export function builder(id: string): string {
  const at = html.indexOf(`Deck.register('${id}'`)
  if (at < 0) throw new Error(`no builder ${id}`)
  return html.slice(at, html.indexOf('Deck.register(', at + 10))
}

/** Body of the CSS rule whose line starts with `selector {`. */
export function rule(selector: string): string {
  const at = css.indexOf(`\n${selector} {`)
  if (at < 0) throw new Error(`no rule ${selector}`)
  return css.slice(at, css.indexOf('}', at))
}
