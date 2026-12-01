import { type PlantProfile, plantDisplayName } from '../domain/profiles'
import type { ChatMessage, LlmEngine } from '../llm'
import { assembleMessages, buildSystemPrompt, knowledgeLabel } from '../llm/prompt'
import { classifyTool, confirmsBeforeRead } from '../mcp/policy'
import type { PendingAction, SessionStore } from '../memory/sessions'
import type { InMemoryVectorStore } from '../rag/store'
import type { RetrievedChunk } from '../rag/retrieve'
import { NativeRetriever, ragOptionsOf } from '../rag/retriever'
import { createPendingAction, detectConfirmation, executeAction } from './confirmation'
import { bigramDocFreq, withReplyNotes } from './replyNotes'
import {
  EXHAUSTED_FALLBACK,
  FALLBACK_REPLY,
  PROSE_ANSWER_INSTRUCTION,
  READ_SUMMARY_FALLBACK,
  callReadTool,
  decideBuffered,
  decideStreaming,
  emitRemainder,
  hasForeignScript,
  isTruncatedReply,
  remember,
  replyTextOf,
  sanitizeToolArgs,
  toView,
} from './shared'
import type { ChatAgent, ChatResult, ChatStreamEvent, OrchestratorDeps, PendingActionView } from './types'

// Kept importable from here: tests and callers predate the shared module.
export { hasForeignScript, isTruncatedReply, replyTextOf }
export type { ChatAgent, ChatResult, ChatStreamEvent, OrchestratorDeps, PendingActionView }

export class Orchestrator implements ChatAgent {
  private docFreq?: Map<string, number>

  constructor(private readonly deps: OrchestratorDeps) {}

  /**
   * The reply plus its range statement and sources line (replyNotes), for a reply decided before any tool ran
   * this turn. A reply after a tool result reads device data, not the chunks retrieved for the question.
   */
  private withNotes(reply: string, step: number, question: string, chunks: readonly RetrievedChunk[]): string {
    if (step > 0) return reply
    // Built once per orchestrator; a RAG rebuild makes a new orchestrator (withRag), so it never goes stale.
    this.docFreq ??= bigramDocFreq(this.deps.store.all().map((r) => r.text))
    return withReplyNotes(reply, { question, chunks, docFreq: this.docFreq, profile: this.deps.profile })
  }

  /** Handle one chat turn (buffered: the full reply arrives at once). */
  async handleChat(userId: string, sessionId: string, message: string): Promise<ChatResult> {
    let result: ChatResult = { reply: FALLBACK_REPLY, pendingAction: null }
    for await (const event of this.chatEvents(userId, sessionId, message, 'buffered')) {
      if (event.type === 'done') result = { reply: event.reply, pendingAction: event.pendingAction }
    }
    return result
  }

  /** Handle one chat turn as an event stream (tokens as the LLM generates them). */
  handleChatStream(
    userId: string,
    sessionId: string,
    message: string,
    opts?: { signal?: AbortSignal },
  ): AsyncGenerator<ChatStreamEvent, void, unknown> {
    return this.chatEvents(userId, sessionId, message, 'stream', opts?.signal)
  }

  /** Confirm/cancel a pending action via the explicit endpoint. */
  async confirm(userId: string, sessionId: string, actionId: string, approved: boolean): Promise<ChatResult> {
    const { sessions, mcp } = this.deps
    const pending = sessions.getPending(userId, sessionId)
    if (!pending || pending.id !== actionId) {
      return { reply: 'Không tìm thấy hành động đang chờ xác nhận.', pendingAction: null }
    }
    sessions.clearPending(userId, sessionId)
    if (!approved) {
      const reply = `Đã hủy: ${pending.summary}.`
      remember(this.deps.sessions, userId, sessionId, `[huỷ] ${pending.summary}`, reply)
      return { reply, pendingAction: null }
    }
    const text = await this.runConfirmedAction(userId, sessionId, pending)
    remember(this.deps.sessions, userId, sessionId, `[xác nhận] ${pending.summary}`, text)
    return { reply: text, pendingAction: null }
  }

  /**
   * Return a clone that runs against a different SessionStore, sharing every
   * other dep. Lets the OpenAI facade drive the unchanged agent core with a
   * per-request ephemeral store instead of the persistent one.
   */
  withSessions(sessions: SessionStore): Orchestrator {
    return new Orchestrator({ ...this.deps, sessions })
  }

  /** LLM engine this orchestrator serves with — reused by a RAG rebuild (no new engine). */
  get engine(): LlmEngine {
    return this.deps.llm
  }

  /** The session store this orchestrator persists to — used by the OpenAI facade to seed/read server-side memory. */
  get sessions(): SessionStore {
    return this.deps.sessions
  }

  /**
   * Return a clone with a rebuilt knowledge base: new vector store + reloaded
   * profile, every other dep shared. Used by rebuildRag to hot-swap RAG without
   * touching MCP, the LLM engine, or sessions.
   */
  withRag(store: InMemoryVectorStore, profile: PlantProfile): Orchestrator {
    return new Orchestrator({ ...this.deps, store, profile })
  }

  /**
   * Run a confirmed pending action and return the Vietnamese reply. A control
   * action executes the device command; a user-facing read runs the sensor tool
   * then summarizes the result through one LLM turn.
   */
  private async runConfirmedAction(userId: string, sessionId: string, pending: PendingAction): Promise<string> {
    if (pending.kind === 'read') {
      return this.executeReadPending(userId, sessionId, pending)
    }
    const exec = await executeAction(this.deps.mcp, pending)
    return exec.text
  }

  /** Anchor a user-facing sensor read as a pending offer and build the (Có/Không) prompt. */
  private anchorReadOffer(
    userId: string,
    sessionId: string,
    tool: string,
    args: Record<string, unknown>,
    message?: string,
  ): { reply: string; view: PendingActionView } {
    const pending = createPendingAction(tool, args, 'read')
    this.deps.sessions.setPending(userId, sessionId, pending)
    const lead = message ? `${message}\n\n` : ''
    return { reply: `${lead}Bạn có muốn mình ${pending.summary} không? (Có/Không)`, view: toView(pending) }
  }

  /** Prompt for turning a raw sensor result into a Vietnamese answer (shared by both read paths). */
  private buildReadSummaryMessages(
    userId: string,
    sessionId: string,
    pending: PendingAction,
    resultText: string,
  ): ChatMessage[] {
    const { sessions, profile, tools, fewshot } = this.deps
    const system = buildSystemPrompt({ profile, tools, fewshot })
    const history = sessions.getHistory(userId, sessionId)
    return [
      { role: 'system', content: system },
      ...history,
      {
        role: 'user',
        content: `[Kết quả ${pending.tool}]\n${resultText}\nHãy tóm tắt và trả lời người dùng bằng tiếng Việt, ngắn gọn, so với khoảng tối ưu của ${plantDisplayName(profile)} nếu phù hợp.`,
      },
    ]
  }

  /** Execute a confirmed sensor read and turn the raw result into a Vietnamese answer. */
  private async executeReadPending(userId: string, sessionId: string, pending: PendingAction): Promise<string> {
    const toolCall = await callReadTool(this.deps.mcp, pending.tool, pending.args)
    if (toolCall.routeError) return toolCall.text
    const messages = this.buildReadSummaryMessages(userId, sessionId, pending, toolCall.text)
    const text = await this.deps.llm.complete(messages, { temperature: this.deps.replyTemp })
    return text || READ_SUMMARY_FALLBACK
  }

  /** Streaming twin of executeReadPending: yields summary tokens, returns the final text. */
  private async *executeReadPendingEvents(
    userId: string,
    sessionId: string,
    pending: PendingAction,
    signal?: AbortSignal,
  ): AsyncGenerator<ChatStreamEvent, string, unknown> {
    const toolCall = await callReadTool(this.deps.mcp, pending.tool, pending.args)
    if (toolCall.routeError) {
      // Route/URL MCP sai hoặc tool không tồn tại: báo thẳng, đừng nhờ LLM tóm tắt.
      yield { type: 'token', text: toolCall.text }
      return toolCall.text
    }
    const messages = this.buildReadSummaryMessages(userId, sessionId, pending, toolCall.text)
    let text = ''
    for await (const delta of this.deps.llm.completeStream(messages, { temperature: this.deps.replyTemp, signal })) {
      text += delta
      yield { type: 'token', text: delta }
    }
    if (!text) {
      text = READ_SUMMARY_FALLBACK
      yield { type: 'token', text }
    }
    return text
  }

  /**
   * One chat turn as an event stream — the single core behind both public
   * paths. Buffered mode keeps the original non-streaming LLM calls so
   * POST /chat behavior is unchanged at the provider level; only 'stream'
   * mode uses the streaming LLM methods. The last event on the success path
   * is always `done`; errors propagate to the caller (no error events, and
   * a failed/aborted turn is not remembered).
   */
  private async *chatEvents(
    userId: string,
    sessionId: string,
    message: string,
    mode: 'buffered' | 'stream',
    signal?: AbortSignal,
  ): AsyncGenerator<ChatStreamEvent, void, unknown> {
    const { llm, store, sessions, profile, tools, fewshot, maxToolSteps } = this.deps

    // 1) Resolve any pending confirmation via free-text yes/no.
    const pending = sessions.getPending(userId, sessionId)
    if (pending) {
      const intent = detectConfirmation(message)
      if (intent === 'affirm') {
        let text: string
        if (mode === 'stream' && pending.kind === 'read') {
          yield { type: 'tool_status', tool: pending.tool, note: `Đang đọc cảm biến (${pending.tool})…` }
          text = yield* this.executeReadPendingEvents(userId, sessionId, pending, signal)
        } else {
          text = await this.runConfirmedAction(userId, sessionId, pending)
          yield { type: 'token', text }
        }
        sessions.clearPending(userId, sessionId)
        remember(this.deps.sessions, userId, sessionId, message, text)
        yield { type: 'done', reply: text, pendingAction: null }
        return
      }
      if (intent === 'negate') {
        sessions.clearPending(userId, sessionId)
        const reply = `Đã hủy: ${pending.summary}.`
        remember(this.deps.sessions, userId, sessionId, message, reply)
        yield { type: 'token', text: reply }
        yield { type: 'done', reply, pendingAction: null }
        return
      }
      // Unknown -> treat as a new request; drop the stale pending action.
      sessions.clearPending(userId, sessionId)
    }

    // 2) Normal agent loop.
    const system = buildSystemPrompt({ profile, tools, fewshot })
    const history = sessions.getHistory(userId, sessionId)
    const prevQuery = [...history].reverse().find((m) => m.role === 'user')?.content
    let ragContext = ''
    let ragChunks: RetrievedChunk[] = []
    try {
      const retriever = this.deps.retriever ?? new NativeRetriever(llm, ragOptionsOf(this.deps))
      const rag = await retriever.retrieve(store, message, typeof prevQuery === 'string' ? prevQuery : undefined)
      ragContext = rag.contextText
      ragChunks = rag.chunks
    } catch (err) {
      console.warn(`[rag] truy hồi thất bại (${(err as Error).message}) — tiếp tục không có ngữ cảnh tri thức.`)
    }
    const messages: ChatMessage[] = assembleMessages({
      system,
      history,
      ragContext,
      knowledgeLabel: knowledgeLabel(profile),
      userMessage: message,
    })

    let finalReply: string | undefined
    let pendingView: PendingActionView | null = null
    // The reply branch below shadows `message` with the decision's text.
    const question = message

    for (let step = 0; step < maxToolSteps; step++) {
      const { decision, emittedText } =
        mode === 'stream'
          ? yield* decideStreaming(this.deps, messages, signal)
          : { decision: await decideBuffered(this.deps, messages), emittedText: '' }
      if (!decision) {
        finalReply = FALLBACK_REPLY
        yield* emitRemainder(finalReply, emittedText)
        break
      }

      if (decision.type === 'reply' || !decision.tool) {
        // A reply may still carry a confirm-before-read tool as an OFFER to anchor
        // (symptom question → advice + an offer to check sensors), so a follow-up
        // "có" runs it deterministically. Only sensor reads are anchored this way —
        // a control tool named on a reply is ignored (never executed from a reply).
        if (decision.tool && confirmsBeforeRead(decision.tool)) {
          const args = sanitizeToolArgs(this.deps.tools, decision.tool, decision.args ?? {})
          // A cut-off lead-in ("… gồm:") must not be followed by a sources line as if it were an answer.
          const advice =
            decision.message && !isTruncatedReply(decision.message)
              ? this.withNotes(decision.message, step, question, ragChunks)
              : decision.message
          const offer = this.anchorReadOffer(userId, sessionId, decision.tool, args, advice)
          finalReply = offer.reply
          pendingView = offer.view
          // The streamed message is a prefix of the offer reply; the notes and the
          // "(Có/Không)" question still need to go out.
          yield* emitRemainder(finalReply, emittedText)
          break
        }
        const message = decision.message ?? ''
        if (isTruncatedReply(message) || hasForeignScript(message)) {
          // The model abandoned its answer inside the JSON "message" string (empty or a dangling-colon
          // lead-in) or code-switched into another script. Regenerate it at replyTemp (0.3) instead of
          // shipping the fragment; decisionTemp (0.1) + the JSON constraint is what produced the stub.
          // The regeneration still carries the JSON-demanding system prompt, so its answer is unwrapped
          // with replyTextOf and, in stream mode, sent whole: a streamed decision object would leak JSON.
          // The fragment already went out in stream mode, so the client is reset before re-speaking.
          const proseMessages: ChatMessage[] = [...messages, { role: 'user', content: PROSE_ANSWER_INSTRUCTION }]
          let text: string
          if (mode === 'stream') {
            if (emittedText) yield { type: 'reset' }
            text = ''
            for await (const delta of llm.completeStream(proseMessages, { temperature: this.deps.replyTemp, signal })) {
              text += delta
            }
          } else {
            text = await llm.complete(proseMessages, { temperature: this.deps.replyTemp })
          }
          const repaired = replyTextOf(text)
          finalReply = repaired ? this.withNotes(repaired, step, question, ragChunks) : FALLBACK_REPLY
          yield { type: 'token', text: finalReply }
          break
        }
        // In stream mode the message already went out, so the notes leave as one more token frame.
        finalReply = message ? this.withNotes(message, step, question, ragChunks) : FALLBACK_REPLY
        yield* emitRemainder(finalReply, emittedText)
        break
      }

      const toolName = decision.tool
      const args = sanitizeToolArgs(this.deps.tools, toolName, decision.args ?? {})

      if (classifyTool(toolName) === 'control') {
        const pending = createPendingAction(toolName, args, 'control')
        sessions.setPending(userId, sessionId, pending)
        const lead = decision.message && !hasForeignScript(decision.message) ? `${decision.message}\n\n` : ''
        finalReply = `${lead}Bạn xác nhận thực hiện: "${pending.summary}"? (Có/Không)`
        pendingView = toView(pending)
        yield { type: 'token', text: finalReply }
        break
      }

      // Read-only tool — internal (list_devices, get_*_rule…) OR a directly
      // requested sensor read: execute automatically and feed the result back
      // into the loop. Sensor reads are only OFFERED (Có/Không) when the model
      // attaches them to a reply decision (handled above); a direct request for
      // the data IS the user's consent, so we don't gate it behind a confirm.
      yield { type: 'tool_status', tool: toolName, note: `Đang đọc dữ liệu (${toolName})…` }
      const toolCall = await callReadTool(this.deps.mcp, toolName, args)
      if (toolCall.routeError) {
        // MCP route/URL sai hoặc tool không tồn tại: báo thẳng cho người dùng,
        // đừng để LLM diễn giải che mất lỗi.
        finalReply = toolCall.text
        yield { type: 'token', text: finalReply }
        break
      }
      messages.push({ role: 'assistant', content: JSON.stringify({ type: 'tool', tool: toolName, args }) })
      messages.push({
        role: 'user',
        content: `[Kết quả ${toolName}]\n${toolCall.text}\nHãy tiếp tục xử lý hoặc trả lời người dùng.`,
      })
    }

    if (finalReply === undefined) {
      // Ran out of tool steps: force a final text answer. Nothing has been
      // emitted yet — live tokens only flow on reply decisions, and those
      // break the loop — so this streams onto a blank client turn.
      const promptMessages: ChatMessage[] = [
        ...messages,
        { role: 'user', content: 'Dựa trên dữ liệu ở trên, hãy trả lời người dùng bằng tiếng Việt, ngắn gọn.' },
      ]
      if (mode === 'stream') {
        let text = ''
        for await (const delta of llm.completeStream(promptMessages, { temperature: this.deps.replyTemp, signal })) {
          text += delta
          yield { type: 'token', text: delta }
        }
        finalReply = text || EXHAUSTED_FALLBACK
        if (!text) yield { type: 'token', text: finalReply }
      } else {
        const text = await llm.complete(promptMessages, { temperature: this.deps.replyTemp })
        finalReply = text || EXHAUSTED_FALLBACK
        yield { type: 'token', text: finalReply }
      }
    }

    remember(this.deps.sessions, userId, sessionId, message, finalReply)
    yield { type: 'done', reply: finalReply, pendingAction: pendingView }
  }
}
