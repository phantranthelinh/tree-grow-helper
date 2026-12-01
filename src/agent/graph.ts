import { Annotation, END, START, StateGraph, type LangGraphRunnableConfig } from '@langchain/langgraph'
import type { PlantProfile } from '../domain/profiles'
import type { ChatMessage, LlmEngine } from '../llm'
import { assembleMessages, buildSystemPrompt, knowledgeLabel } from '../llm/prompt'
import { classifyTool, confirmsBeforeRead } from '../mcp/policy'
import type { SessionStore } from '../memory/sessions'
import type { RetrievedChunk } from '../rag/retrieve'
import { NativeRetriever, ragOptionsOf } from '../rag/retriever'
import type { InMemoryVectorStore } from '../rag/store'
import { createPendingAction, detectConfirmation } from './confirmation'
import { bigramDocFreq, withReplyNotes } from './replyNotes'
import {
  EXHAUSTED_FALLBACK,
  FALLBACK_REPLY,
  PROSE_ANSWER_INSTRUCTION,
  anchorReadOffer,
  callReadTool,
  decideBuffered,
  decideStreaming,
  emitRemainder,
  executeReadPendingEvents,
  hasForeignScript,
  isTruncatedReply,
  remember,
  replyTextOf,
  runConfirmedAction,
  sanitizeToolArgs,
  toView,
} from './shared'
import type { ChatAgent, ChatResult, ChatStreamEvent, OrchestratorDeps, PendingActionView } from './types'

/*
 * Why the control branch does not use interrupt().
 *
 * The LangGraph-idiomatic way to "ask before a device command" is a human-in-the-loop pause:
 *
 *   const approved = interrupt({ summary })           // inside a `confirm` node, graph compiled with a checkpointer
 *   ...                                               // next turn: graph.invoke(new Command({ resume: 'có' }), cfg)
 *
 * That needs a checkpointer holding a second copy of the session's state. This server already keeps history and the
 * pending action in SessionStore (disk-backed, TTL, seeded from messages[] by the OpenAI facade through
 * withSessions), and a checkpointer copy would not share any of that. So the control node only records the pending
 * action in SessionStore and ends the turn; the next turn's `resolvePending` node reads it back and routes on
 * detectConfirmation, exactly like the native loop. The graph has no checkpointer and nothing survives an invocation.
 */

/** Per-invocation state. The compiled graph is shared across calls, so nothing per-turn may live outside it. */
const AgentState = Annotation.Root({
  userId: Annotation<string>(),
  sessionId: Annotation<string>(),
  /** The user's message for this turn (the reply branch shadows `message` with the decision's text natively). */
  question: Annotation<string>(),
  mode: Annotation<'buffered' | 'stream'>(),
  messages: Annotation<ChatMessage[]>(),
  ragChunks: Annotation<RetrievedChunk[]>(),
  step: Annotation<number>(),
  /** Set once the turn has produced its final reply (and `done` has been written); routes every edge to END. */
  finalReply: Annotation<string | undefined>(),
  pendingView: Annotation<PendingActionView | null>(),
  /** A decided READ tool waiting for `callTool`. */
  toolCall: Annotation<{ name: string; args: Record<string, unknown> } | undefined>(),
})
type State = typeof AgentState.State
type Update = typeof AgentState.Update

type Write = (event: ChatStreamEvent) => void

/** Run a generator to completion, forwarding its events to the graph's custom stream; returns its return value. */
async function drive<T>(gen: AsyncGenerator<ChatStreamEvent, T, unknown>, write: Write): Promise<T> {
  for (;;) {
    const r = await gen.next()
    if (r.done) return r.value
    write(r.value)
  }
}

function emitAll(events: Iterable<ChatStreamEvent>, write: Write): void {
  for (const e of events) write(e)
}

export class GraphOrchestrator implements ChatAgent {
  private docFreq?: Map<string, number>
  private readonly graph

  constructor(private readonly deps: OrchestratorDeps) {
    // Compiled once; every node reads per-turn data from the invocation state only.
    this.graph = new StateGraph(AgentState)
      .addNode('resolvePending', (s, c) => this.resolvePending(s, c))
      .addNode('retrieve', (s) => this.retrieve(s))
      .addNode('decide', (s, c) => this.decide(s, c))
      .addNode('callTool', (s, c) => this.callTool(s, c))
      .addNode('exhausted', (s, c) => this.exhausted(s, c))
      .addEdge(START, 'resolvePending')
      .addConditionalEdges('resolvePending', (s) => (s.finalReply !== undefined ? END : 'retrieve'), ['retrieve', END])
      .addConditionalEdges(
        'retrieve',
        // maxToolSteps <= 0 never enters the loop; native goes straight to the forced answer.
        () => (this.deps.maxToolSteps > 0 ? 'decide' : 'exhausted'),
        ['decide', 'exhausted'],
      )
      .addConditionalEdges('decide', (s) => (s.finalReply !== undefined ? END : 'callTool'), ['callTool', END])
      .addConditionalEdges(
        'callTool',
        (s) => (s.finalReply !== undefined ? END : s.step >= this.deps.maxToolSteps ? 'exhausted' : 'decide'),
        ['decide', 'exhausted', END],
      )
      .addEdge('exhausted', END)
      .compile()
  }

  /** Handle one chat turn (buffered: the full reply arrives at once). */
  async handleChat(userId: string, sessionId: string, message: string): Promise<ChatResult> {
    let result: ChatResult = { reply: FALLBACK_REPLY, pendingAction: null }
    for await (const event of this.run(userId, sessionId, message, 'buffered')) {
      if (event.type === 'done') result = { reply: event.reply, pendingAction: event.pendingAction }
    }
    return result
  }

  /** Handle one chat turn as an event stream. */
  handleChatStream(
    userId: string,
    sessionId: string,
    message: string,
    opts?: { signal?: AbortSignal },
  ): AsyncGenerator<ChatStreamEvent, void, unknown> {
    return this.run(userId, sessionId, message, 'stream', opts?.signal)
  }

  /** Confirm/cancel a pending action via the explicit endpoint (same as the native loop; no graph involved). */
  async confirm(userId: string, sessionId: string, actionId: string, approved: boolean): Promise<ChatResult> {
    const { sessions } = this.deps
    const pending = sessions.getPending(userId, sessionId)
    if (!pending || pending.id !== actionId) {
      return { reply: 'Không tìm thấy hành động đang chờ xác nhận.', pendingAction: null }
    }
    sessions.clearPending(userId, sessionId)
    if (!approved) {
      const reply = `Đã hủy: ${pending.summary}.`
      remember(sessions, userId, sessionId, `[huỷ] ${pending.summary}`, reply)
      return { reply, pendingAction: null }
    }
    const text = await runConfirmedAction(this.deps, userId, sessionId, pending)
    remember(sessions, userId, sessionId, `[xác nhận] ${pending.summary}`, text)
    return { reply: text, pendingAction: null }
  }

  withSessions(sessions: SessionStore): GraphOrchestrator {
    return new GraphOrchestrator({ ...this.deps, sessions })
  }

  withRag(store: InMemoryVectorStore, profile: PlantProfile): GraphOrchestrator {
    return new GraphOrchestrator({ ...this.deps, store, profile })
  }

  get engine(): LlmEngine {
    return this.deps.llm
  }

  get sessions(): SessionStore {
    return this.deps.sessions
  }

  /**
   * One turn: invoke the shared graph with a fresh input and yield what its nodes write to the custom stream.
   * Errors and aborts propagate; history is only written by the terminal nodes, so a failed run leaves none.
   */
  private async *run(
    userId: string,
    sessionId: string,
    message: string,
    mode: 'buffered' | 'stream',
    signal?: AbortSignal,
  ): AsyncGenerator<ChatStreamEvent, void, unknown> {
    const stream = await this.graph.stream(
      {
        userId,
        sessionId,
        question: message,
        mode,
        messages: [],
        ragChunks: [],
        step: 0,
        finalReply: undefined,
        pendingView: null,
        toolCall: undefined,
      },
      // A safety bound only; the business limit is maxToolSteps, enforced by the callTool -> exhausted edge.
      { streamMode: 'custom', signal, recursionLimit: 4 * this.deps.maxToolSteps + 10 },
    )
    for await (const event of stream) yield event as ChatStreamEvent
  }

  /** Record the finished turn and send `done`; every terminal node ends with this. */
  private finish(
    s: State,
    write: Write,
    userMessage: string,
    reply: string,
    pendingAction: PendingActionView | null,
  ): Update {
    remember(this.deps.sessions, s.userId, s.sessionId, userMessage, reply)
    write({ type: 'done', reply, pendingAction })
    return { finalReply: reply, pendingView: pendingAction }
  }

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

  /** Resolve a pending confirmation via free-text yes/no; anything else drops it and starts a new request. */
  private async resolvePending(s: State, config: LangGraphRunnableConfig): Promise<Update> {
    const write = config.writer as Write
    const { sessions } = this.deps
    const pending = sessions.getPending(s.userId, s.sessionId)
    if (!pending) return {}
    const intent = detectConfirmation(s.question)
    if (intent === 'affirm') {
      let text: string
      if (s.mode === 'stream' && pending.kind === 'read') {
        write({ type: 'tool_status', tool: pending.tool, note: `Đang đọc cảm biến (${pending.tool})…` })
        text = await drive(executeReadPendingEvents(this.deps, s.userId, s.sessionId, pending, config.signal), write)
      } else {
        text = await runConfirmedAction(this.deps, s.userId, s.sessionId, pending)
        write({ type: 'token', text })
      }
      sessions.clearPending(s.userId, s.sessionId)
      return this.finish(s, write, s.question, text, null)
    }
    if (intent === 'negate') {
      sessions.clearPending(s.userId, s.sessionId)
      const reply = `Đã hủy: ${pending.summary}.`
      write({ type: 'token', text: reply })
      return this.finish(s, write, s.question, reply, null)
    }
    // Unknown -> treat as a new request; drop the stale pending action.
    sessions.clearPending(s.userId, s.sessionId)
    return {}
  }

  /** RAG lookup and prompt assembly; a retrieval failure degrades to no knowledge context. */
  private async retrieve(s: State): Promise<Update> {
    const { llm, store, sessions, profile, tools, fewshot } = this.deps
    const system = buildSystemPrompt({ profile, tools, fewshot })
    const history = sessions.getHistory(s.userId, s.sessionId)
    const prevQuery = [...history].reverse().find((m) => m.role === 'user')?.content
    let ragContext = ''
    let ragChunks: RetrievedChunk[] = []
    try {
      const retriever = this.deps.retriever ?? new NativeRetriever(llm, ragOptionsOf(this.deps))
      const rag = await retriever.retrieve(store, s.question, typeof prevQuery === 'string' ? prevQuery : undefined)
      ragContext = rag.contextText
      ragChunks = rag.chunks
    } catch (err) {
      console.warn(`[rag] truy hồi thất bại (${(err as Error).message}) — tiếp tục không có ngữ cảnh tri thức.`)
    }
    const messages = assembleMessages({
      system,
      history,
      ragContext,
      knowledgeLabel: knowledgeLabel(profile),
      userMessage: s.question,
    })
    return { messages, ragChunks }
  }

  /** One LLM decision: reply (maybe with a sensor-read offer or a repair), control confirmation, or a READ tool. */
  private async decide(s: State, config: LangGraphRunnableConfig): Promise<Update> {
    const write = config.writer as Write
    const { llm, sessions } = this.deps
    const { step, question, ragChunks, messages } = s
    const { decision, emittedText } =
      s.mode === 'stream'
        ? await drive(decideStreaming(this.deps, messages, config.signal), write)
        : { decision: await decideBuffered(this.deps, messages), emittedText: '' }

    if (!decision) {
      emitAll(emitRemainder(FALLBACK_REPLY, emittedText), write)
      return this.finish(s, write, question, FALLBACK_REPLY, null)
    }

    if (decision.type === 'reply' || !decision.tool) {
      // A reply may carry a confirm-before-read tool as an OFFER to anchor; a control tool named on a reply is
      // ignored (never executed from a reply).
      if (decision.tool && confirmsBeforeRead(decision.tool)) {
        const args = sanitizeToolArgs(this.deps.tools, decision.tool, decision.args ?? {})
        // A cut-off lead-in ("… gồm:") must not be followed by a sources line as if it were an answer.
        const advice =
          decision.message && !isTruncatedReply(decision.message)
            ? this.withNotes(decision.message, step, question, ragChunks)
            : decision.message
        const offer = anchorReadOffer(sessions, s.userId, s.sessionId, decision.tool, args, advice)
        emitAll(emitRemainder(offer.reply, emittedText), write)
        return this.finish(s, write, question, offer.reply, offer.view)
      }
      const text = decision.message ?? ''
      if (isTruncatedReply(text) || hasForeignScript(text)) {
        // The model abandoned its answer inside the JSON "message" string or code-switched: regenerate it as
        // prose at replyTemp. The regeneration still carries the JSON-demanding system prompt, so it is unwrapped
        // with replyTextOf and, in stream mode, sent whole. The fragment already went out, so reset first.
        const proseMessages: ChatMessage[] = [...messages, { role: 'user', content: PROSE_ANSWER_INSTRUCTION }]
        let raw: string
        if (s.mode === 'stream') {
          if (emittedText) write({ type: 'reset' })
          raw = ''
          for await (const delta of llm.completeStream(proseMessages, {
            temperature: this.deps.replyTemp,
            signal: config.signal,
          })) {
            raw += delta
          }
        } else {
          raw = await llm.complete(proseMessages, { temperature: this.deps.replyTemp })
        }
        const repaired = replyTextOf(raw)
        const reply = repaired ? this.withNotes(repaired, step, question, ragChunks) : FALLBACK_REPLY
        write({ type: 'token', text: reply })
        return this.finish(s, write, question, reply, null)
      }
      // In stream mode the message already went out, so the notes leave as one more token frame.
      const reply = text ? this.withNotes(text, step, question, ragChunks) : FALLBACK_REPLY
      emitAll(emitRemainder(reply, emittedText), write)
      return this.finish(s, write, question, reply, null)
    }

    const toolName = decision.tool
    const args = sanitizeToolArgs(this.deps.tools, toolName, decision.args ?? {})

    if (classifyTool(toolName) === 'control') {
      // Never executed here: only recorded, and the user is asked. A later "có" runs it (resolvePending/confirm).
      const pending = createPendingAction(toolName, args, 'control')
      sessions.setPending(s.userId, s.sessionId, pending)
      const lead = decision.message && !hasForeignScript(decision.message) ? `${decision.message}\n\n` : ''
      const reply = `${lead}Bạn xác nhận thực hiện: "${pending.summary}"? (Có/Không)`
      write({ type: 'token', text: reply })
      return this.finish(s, write, question, reply, toView(pending))
    }

    // READ tool: run it in callTool and feed the result back into this node.
    return { toolCall: { name: toolName, args } }
  }

  /** Execute a READ tool automatically and append its result to the message loop. */
  private async callTool(s: State, config: LangGraphRunnableConfig): Promise<Update> {
    const write = config.writer as Write
    const { name, args } = s.toolCall!
    write({ type: 'tool_status', tool: name, note: `Đang đọc dữ liệu (${name})…` })
    const result = await callReadTool(this.deps.mcp, name, args, config.signal)
    if (result.routeError) {
      // MCP route/URL sai hoặc tool không tồn tại: báo thẳng, đừng để LLM diễn giải che mất lỗi.
      write({ type: 'token', text: result.text })
      return this.finish(s, write, s.question, result.text, null)
    }
    return {
      toolCall: undefined,
      step: s.step + 1,
      messages: [
        ...s.messages,
        { role: 'assistant', content: JSON.stringify({ type: 'tool', tool: name, args }) },
        {
          role: 'user',
          content: `[Kết quả ${name}]\n${result.text}\nHãy tiếp tục xử lý hoặc trả lời người dùng.`,
        },
      ],
    }
  }

  /** Ran out of tool steps: force a final text answer. Nothing has been emitted yet, so it streams onto a blank turn. */
  private async exhausted(s: State, config: LangGraphRunnableConfig): Promise<Update> {
    const write = config.writer as Write
    const { llm } = this.deps
    const promptMessages: ChatMessage[] = [
      ...s.messages,
      { role: 'user', content: 'Dựa trên dữ liệu ở trên, hãy trả lời người dùng bằng tiếng Việt, ngắn gọn.' },
    ]
    let reply: string
    if (s.mode === 'stream') {
      let text = ''
      for await (const delta of llm.completeStream(promptMessages, {
        temperature: this.deps.replyTemp,
        signal: config.signal,
      })) {
        text += delta
        write({ type: 'token', text: delta })
      }
      reply = text || EXHAUSTED_FALLBACK
      if (!text) write({ type: 'token', text: reply })
    } else {
      const text = await llm.complete(promptMessages, { temperature: this.deps.replyTemp })
      reply = text || EXHAUSTED_FALLBACK
      write({ type: 'token', text: reply })
    }
    return this.finish(s, write, s.question, reply, null)
  }
}
