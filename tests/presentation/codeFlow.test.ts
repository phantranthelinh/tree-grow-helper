import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = (p: string): string => fileURLToPath(new URL(`../../${p}`, import.meta.url))
const html = readFileSync(root('docs/presentation/code-flow.html'), 'utf8')

describe('code-flow diagram', () => {
  it('cites only source files that exist', () => {
    const paths = [...new Set([...html.matchAll(/\bsrc\/[\w/.-]+\.ts\b/g)].map((m) => m[0]))]
    expect(paths.length).toBeGreaterThan(10)
    for (const p of paths) expect([p, existsSync(root(p))]).toEqual([p, true])
  })

  it('names functions and routes the source still defines', () => {
    const defined: Array<[string, string]> = [
      ['http/routes.chat.ts', "'/chat/stream'"], ['agent/orchestrator.ts', 'chatEvents('], ['rag/retrieve.ts', 'function retrieve('],
      ['llm/prompt.ts', 'function assembleMessages('], ['agent/decision.ts', "'reply'"], ['mcp/policy.ts', 'function classifyTool('],
      ['agent/replyNotes.ts', 'function withReplyNotes('], ['mcp/client.ts', 'callTool('], ['agent/confirmation.ts', 'function executeAction('],
      ['memory/sessions.ts', 'append('], ['http/sse.ts', 'function writeSseEvent('],
      ['index.ts', 'app.listen('], ['setup/llmConfig.ts', 'function loadLlmConfig('], ['setup/probe.ts', 'function testLlmConnection('],
      ['setup/init.ts', 'function applyLlmConfig('], ['setup/init.ts', 'function runInitPipeline('], ['setup/init.ts', 'function rebuildRag('],
      ['setup/impl.ts', 'new Orchestrator('], ['setup/state.ts', 'setReady('], ['mcp/client.ts', 'listTools('], ['rag/buildStore.ts', 'function ingestAll('],
      ['http/routes.setup.ts', "'/api/setup/connect'"], ['http/routes.setup.ts', "'/api/setup/rag/rebuild'"],
    ]
    for (const [file, name] of defined) expect([file, readFileSync(root(`src/${file}`), 'utf8').includes(name)]).toEqual([file, true])
  })

  it('shows on the startup page the phases AppState really has, and the static tool count', () => {
    const state = readFileSync(root('src/setup/state.ts'), 'utf8')
    for (const phase of ['waiting_config', 'connecting', 'initializing', 'ready'])
      expect([phase, html.includes(`>${phase}</text>`), state.includes(`'${phase}'`)]).toEqual([phase, true, true])
    const known = readFileSync(root('src/mcp/knownTools.ts'), 'utf8').match(/name: '/g)?.length
    expect(html).toContain(`dùng ${known} công cụ tĩnh`)
  })

  it('loads nothing but Google Fonts from outside', () => {
    const urls = [...html.matchAll(/\bhttps?:\/\/[^'"\s)]+/g)].map((m) => m[0]).filter((u) => !u.startsWith('http://www.w3.org/'))
    for (const u of urls) expect(u).toMatch(/^https:\/\/fonts\.googleapis\.com\//)
  })
})
