import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from 'lucide-react'
import { agentColor, AGENT_SHORT, HARNESS_COLOR } from '../../lib/agentColors'
import { typeLabel } from '../../lib/traceVocab'
import { AgentDot, MessageInspector, TypeChip } from './TracePanels'
import { cx } from '../ui'

/*
 * Conversation replay: the "who talked to whom" graph, one step at a time.
 *
 * A step is one (phase, round) segment of the stored timeline; the first collaboration round
 * is split into "opening and private drafts" and "agents update", which is how the council
 * actually works. Each step draws only its own messages: one arrow per sender → receiver,
 * coloured by the SENDER (so lines are told apart by who spoke), solid when the receiver was
 * observed reading the message and dashed when it never did. Moving dots replay the messages
 * in sequence order. The panel beside the graph explains the step and lists its messages.
 *
 * Everything is computed from GET /traces/{id}/messages and /timeline: nothing is invented.
 */

const W = 640, H = 450, R = 30
const POS = {
  diagnostic_expert: [95, 120], pattern_agent: [320, 48], aggressive_agent: [545, 120],
  verification: [200, 268], ambiguity: [440, 268], human_review_coordinator: [320, 388], harness: [575, 395],
}
const AGENTS = ['diagnostic_expert', 'pattern_agent', 'aggressive_agent', 'verification', 'ambiguity', 'human_review_coordinator']
const SHORT = { ...AGENT_SHORT, harness: 'Retrieval' }
const colourOf = (k) => (k === 'harness' ? HARNESS_COLOR : agentColor(k))
const STAGGER = 0.55, TRAVEL = 1.15     // seconds between messages, seconds per hop

/* ── what each step means ──────────────────────────────────────────────── */
const PHASE_TEXT = {
  collaboration: 'Agents read each other\'s latest positions and pool them with their own view, each weighted by its openness. A HOLD means the view moved by less than 0.02; when every agent holds, the council has converged.',
  collaboration_open: 'The Coordinator opens the council with the candidate faults, and each agent shares the view it formed alone, before reading anyone else. Keeping these drafts private first is what makes real disagreement visible.',
  collaboration_update: 'Each agent now reads the positions the others posted and pools them with its own, weighted by how open its persona is. It posts the updated belief, or holds if nothing moved.',
  resync: 'After targeted retrieval, only the agent that needed the new evidence re-ran. The council re-syncs from its previous positions instead of starting over.',
  verification: 'The first-pass agents send the claims behind their findings to the Verification Analyst. She checks each claim against the cited evidence and answers every request. Agreement between agents never counts as evidence.',
  uncertainty: 'Ambiguity Detection reports what lowers confidence: contradicting evidence, broken consistency rules, missing channels, reliance on synthetic records.',
  council: 'The escalation council runs only on hard cases. Agents ask targeted questions, request evidence and challenge each other on the contested faults; every challenge ends resolved or explicitly unresolved.',
  synthesis: 'The Coordinator writes the final answer from the board and the review gate decides whether a person must review it. Nothing runs afterwards, so these messages have no readers.',
  final_coordinator: 'The Coordinator writes the final answer from the board and the review gate decides whether a person must review it.',
  exchange: 'Agents exchange findings in a single pass (traces made before the collaborative council).',
}
const TYPE_NOTE = {
  SYNTHESIS: 'The Coordinator combines the final positions into the joint finding (a geometric mean of every agent\'s belief).',
  CHALLENGE: 'An agent challenges a peer whose leading fault it cannot support from its own evidence.',
  COUNTER_ARGUMENT: 'A challenged agent argues back with its own evidence.',
  CONCESSION: 'An agent concedes: its leading fault switched to the one it was challenged with.',
  EVIDENCE_REQUEST: 'An evidence request goes to the retrieval harness, which fetches more records instead of reading the message.',
  RISK_FLAG: 'Rapid Triage raises a risk flag: something a person should act on regardless of the diagnosis.',
}
const DRAFT_TYPES = new Set(['QUESTION', 'FINDING', 'EVIDENCE_SHARE'])
const UPDATE_TYPES = new Set(['POSITION_UPDATE', 'HOLD', 'CONCESSION'])

function buildSteps(segments, byId) {
  const steps = []
  for (const seg of segments || []) {
    const msgs = seg.messages.map((x) => byId.get(x.message_id)).filter(Boolean)
    if (!msgs.length) continue
    const firstUpdate = msgs.findIndex((m) => UPDATE_TYPES.has(m.message_type))
    if (seg.phase === 'collaboration' && firstUpdate > 0 && msgs.slice(0, firstUpdate).every((m) => DRAFT_TYPES.has(m.message_type))) {
      steps.push({ key: `${seg.label}-a`, label: `${seg.label}: drafts shared`, short: 'Drafts', phase: 'collaboration_open', round: seg.round_id, msgs: msgs.slice(0, firstUpdate) })
      steps.push({ key: `${seg.label}-b`, label: `${seg.label}: agents update`, short: 'Update', phase: 'collaboration_update', round: seg.round_id, msgs: msgs.slice(firstUpdate) })
    } else {
      steps.push({ key: seg.label, label: seg.label, phase: seg.phase, round: seg.round_id, msgs })
    }
  }
  return steps
}

const recipientsOf = (m) => {
  const out = new Set()
  for (const r of m.receiver_agent_ids || []) {
    if (r === 'all') AGENTS.forEach((a) => a !== m.sender_agent_id && out.add(a))
    else if (r !== m.sender_agent_id) out.add(r)
  }
  return [...out]
}
const readersOf = (m) => new Set((m.deliveries || []).map((d) => d.receiver))

function curve(a, b) {
  const [x1, y1] = POS[a], [x2, y2] = POS[b]
  const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1
  const nx = -dy / len, ny = dx / len
  const bend = 30
  const qx = (x1 + x2) / 2 + nx * bend, qy = (y1 + y2) / 2 + ny * bend
  const trim = (px, py, tx, ty, d) => { const l = Math.hypot(tx - px, ty - py) || 1; return [px + ((tx - px) / l) * d, py + ((ty - py) / l) * d] }
  const rs = a === 'harness' ? 22 : R, re = b === 'harness' ? 22 : R
  const [sx, sy] = trim(x1, y1, qx, qy, rs + 3)
  const [ex, ey] = trim(x2, y2, qx, qy, re + 9)
  return `M${sx.toFixed(1)},${sy.toFixed(1)} Q${qx.toFixed(1)},${qy.toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)}`
}

/* ── the graph for one step ───────────────────────────────────────────── */
function StepGraph({ msgs, focusIds, liveIds, animate, selectedAgent, onSelectAgent }) {
  const pathRefs = useRef({})
  const dotRefs = useRef({})
  const edges = useMemo(() => {
    const map = new Map()
    msgs.forEach((m, i) => {
      const readers = readersOf(m)
      for (const r of recipientsOf(m)) {
        if (!POS[r] || !POS[m.sender_agent_id]) continue
        const k = `${m.sender_agent_id}>${r}`
        const e = map.get(k) || { key: k, from: m.sender_agent_id, to: r, ids: [], order: [], unread: 0 }
        e.ids.push(m.message_id); e.order.push(i)
        if (!readers.has(r)) e.unread += 1
        map.set(k, e)
      }
    })
    return [...map.values()]
  }, [msgs])
  const used = useMemo(() => new Set(edges.flatMap((e) => [e.from, e.to])), [edges])
  const nodes = [...AGENTS, ...(used.has('harness') ? ['harness'] : [])]
  const sent = useMemo(() => { const c = {}; msgs.forEach((m) => { c[m.sender_agent_id] = (c[m.sender_agent_id] || 0) + 1 }); return c }, [msgs])
  const read = useMemo(() => { const c = {}; msgs.forEach((m) => readersOf(m).forEach((r) => { if (r !== m.sender_agent_id) c[r] = (c[r] || 0) + 1 })); return c }, [msgs])
  const maxN = Math.max(1, ...edges.map((e) => e.ids.length))

  // one dot per (message, recipient) on its arrow, staggered in sequence order; liveIds limits it to some messages
  const dots = useMemo(() => edges.flatMap((e) => e.ids.map((id, j) => ({ key: `${e.key}:${id}`, edge: e.key, from: e.from, id, order: e.order[j] })))
    .filter((d) => !liveIds || liveIds.has(d.id)), [edges, liveIds])

  useEffect(() => {
    if (!animate || !dots.length) return undefined
    const orders = [...new Set(dots.map((d) => d.order))].sort((a, b) => a - b)
    const rank = new Map(orders.map((o, i) => [o, i]))
    const cycle = orders.length * STAGGER + TRAVEL + 0.6
    let raf = 0
    const t0 = performance.now()
    const tick = (now) => {
      const t = ((now - t0) / 1000) % cycle
      for (const d of dots) {
        const el = dotRefs.current[d.key], path = pathRefs.current[d.edge]
        if (!el || !path) continue
        const p = (t - rank.get(d.order) * STAGGER) / TRAVEL
        if (p < 0 || p > 1) { el.setAttribute('opacity', '0'); continue }
        const pt = path.getPointAtLength(p * path.getTotalLength())
        el.setAttribute('cx', pt.x); el.setAttribute('cy', pt.y); el.setAttribute('opacity', '1')
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [animate, dots])

  const edgeOn = (e) => (!focusIds || e.ids.some((id) => focusIds.has(id))) && (!selectedAgent || e.from === selectedAgent || e.to === selectedAgent)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto select-none" role="img"
      aria-label={`${msgs.length} messages in this step along ${edges.length} sender to receiver connections`}>
      <defs>
        {nodes.map((k) => (
          <marker key={k} id={`cr-arrow-${k}`} viewBox="0 0 10 10" refX="7" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill={colourOf(k)} />
          </marker>
        ))}
      </defs>
      {edges.map((e) => {
        const on = edgeOn(e)
        const focused = focusIds && e.ids.some((id) => focusIds.has(id))
        return (
          <path key={e.key} ref={(el) => { pathRefs.current[e.key] = el }} d={curve(e.from, e.to)} fill="none"
            stroke={colourOf(e.from)} strokeLinecap="round"
            strokeWidth={1.6 + 2.6 * Math.sqrt(e.ids.length / maxN) + (focused ? 1.2 : 0)}
            strokeOpacity={on ? (focused ? 1 : 0.85) : 0.1}
            strokeDasharray={e.unread ? '6 5' : undefined} markerEnd={`url(#cr-arrow-${e.from})`}
            style={{ transition: 'stroke-opacity .2s, stroke-width .2s' }}>
            <title>{`${SHORT[e.from]} → ${SHORT[e.to]}: ${e.ids.length} message${e.ids.length > 1 ? 's' : ''}${e.unread ? `, ${e.unread} never read` : ''}`}</title>
          </path>
        )
      })}
      {animate && dots.map((d) => (
        <circle key={d.key} ref={(el) => { dotRefs.current[d.key] = el }} r="4.5" fill={colourOf(d.from)} stroke="#FFFCF5" strokeWidth="1.5" opacity="0" pointerEvents="none" />
      ))}
      {nodes.map((k) => {
        const [x, y] = POS[k]
        const r = k === 'harness' ? 22 : R
        const activeNode = sent[k] || read[k] || used.has(k)
        const sel = selectedAgent === k
        return (
          <g key={k} transform={`translate(${x},${y})`} opacity={activeNode ? 1 : 0.32} className="cursor-pointer"
            role="button" tabIndex={0} aria-pressed={sel} aria-label={`${SHORT[k]}: sent ${sent[k] || 0}, read ${read[k] || 0} in this step`}
            onClick={() => onSelectAgent?.(sel ? null : k)}
            onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onSelectAgent?.(sel ? null : k) } }}>
            <circle r={r} fill="#FFFCF5" stroke={colourOf(k)} strokeWidth={sel ? 4 : sent[k] ? 3 : 1.6} />
            <circle r={r - 7} fill={colourOf(k)} fillOpacity={0.12} />
            <text textAnchor="middle" dy="-2" fontSize={k === 'harness' ? 12 : 15} fontWeight="600" fill="#17140F" className="tabular-nums">{sent[k] || 0}</text>
            <text textAnchor="middle" dy="11" fontSize="8.5" fill="#4A453D">sent</text>
            <text textAnchor="middle" y={r + 15} fontSize="12" fontWeight="600" fill="#17140F" stroke="#F7F4EC" strokeWidth="4" paintOrder="stroke" strokeLinejoin="round">{SHORT[k]}</text>
            <text textAnchor="middle" y={r + 28} fontSize="10" fill="#4A453D" stroke="#F7F4EC" strokeWidth="4" paintOrder="stroke" strokeLinejoin="round">read {read[k] || 0}</text>
          </g>
        )
      })}
    </svg>
  )
}

/* ── the panel ─────────────────────────────────────────────────────────── */
function topOf(pos) {
  const e = Object.entries(pos || {}).sort((a, b) => b[1] - a[1])[0]
  return e ? `${e[0]} ${Math.round(e[1] * 100)}%` : null
}

function MessageCard({ m, index, open, current, onToggle, onHover, messages, hypotheses, onOpenTimeline }) {
  const rec = recipientsOf(m)
  const readers = readersOf(m)
  const unread = rec.filter((r) => !readers.has(r) && r !== 'harness')
  const to = rec.length >= 5 ? 'everyone' : rec.map((r) => SHORT[r] || r).join(', ')
  const top = m.payload?.position && topOf(m.payload.position)
  return (
    <li className={cx('rounded-lg border bg-canvas transition-colors', current ? 'border-ink' : open ? 'border-primary-300' : 'border-line')}
      onMouseEnter={() => onHover(m.message_id)} onMouseLeave={() => onHover(null)}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="w-full text-left px-3 py-2.5 focus-ring rounded-lg">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px]">
          <span className="tabular-nums text-muted w-5">{index + 1}.</span>
          <AgentDot id={m.sender_agent_id} />
          <span className="font-semibold text-ink">{SHORT[m.sender_agent_id] || m.sender_agent_id}</span>
          <span className="text-muted">→ {to}</span>
          <TypeChip type={m.message_type} />
          {top && <span className="rounded-full border border-line bg-surface px-2 text-[11px] tabular-nums text-ink">{top}</span>}
        </div>
        {!open && <p className="mt-1 pl-7 text-[12.5px] leading-snug text-ink line-clamp-2">{m.message_content}</p>}
        {!open && (
          <p className="mt-1 pl-7 text-[11.5px] text-muted">
            {rec.length ? <>Read by {[...readers].filter((r) => r !== m.sender_agent_id).length} of {rec.length}</> : 'No recipients'}
            {unread.length > 0 && <span className="text-danger-700"> · not read by {unread.map((r) => SHORT[r] || r).join(', ')}</span>}
          </p>
        )}
      </button>
      {open && (
        <div className="border-t border-line px-3 py-3">
          <MessageInspector message={m} messages={messages} hypotheses={hypotheses} onSelect={onOpenTimeline} />
          <button type="button" onClick={() => onOpenTimeline(m.message_id)} className="mt-2 text-[12px] font-medium text-primary-700 underline underline-offset-2 focus-ring rounded">Show in the timeline</button>
        </div>
      )}
    </li>
  )
}

export default function ConversationReplay({ messages, timeline, hypotheses, selectedAgent, onSelectAgent, onOpenTimeline }) {
  const byId = useMemo(() => new Map((messages || []).map((m) => [m.message_id, m])), [messages])
  const steps = useMemo(() => buildSteps(timeline?.segments, byId), [timeline, byId])
  const [step, setStep] = useState(0)            // -1 = all steps at once
  const [cursor, setCursor] = useState(null)     // index of the message being replayed, or null = the whole step
  const [playing, setPlaying] = useState(false)
  const [openId, setOpenId] = useState(null)
  const [hoverId, setHoverId] = useState(null)
  const reduce = useMemo(() => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches, [])

  useEffect(() => { setStep(0); setCursor(null); setPlaying(false); setOpenId(null) }, [steps])

  const all = step === -1
  const cur = all ? { label: 'All steps together', phase: 'all', msgs: steps.flatMap((s) => s.msgs) } : steps[step]

  // play: one message at a time, then on to the next step
  useEffect(() => {
    if (!playing || all || !cur) return undefined
    const id = setTimeout(() => {
      const next = cursor == null ? 0 : cursor + 1
      if (next < cur.msgs.length) setCursor(next)
      else if (step < steps.length - 1) { setStep(step + 1); setCursor(0); setOpenId(null) }
      else { setPlaying(false); setCursor(null) }
    }, cursor == null ? 300 : 1700)
    return () => clearTimeout(id)
  }, [playing, cursor, step, steps.length, all, cur])

  if (!steps.length) return <p className="text-[13px] text-muted">No messages were recorded for this trace.</p>

  const go = (i) => { setStep(i); setCursor(null); setPlaying(false); setOpenId(null) }
  const visible = cursor == null ? cur.msgs : cur.msgs.slice(0, cursor + 1)
  const focusId = hoverId || openId || (cursor != null ? cur.msgs[cursor]?.message_id : null)
  const focusIds = focusId ? new Set([focusId]) : null
  const liveIds = cursor != null ? new Set([cur.msgs[cursor]?.message_id]) : null

  const types = {}
  cur.msgs.forEach((m) => { types[m.message_type] = (types[m.message_type] || 0) + 1 })
  const unreadCount = cur.msgs.filter((m) => recipientsOf(m).some((r) => r !== 'harness' && !readersOf(m).has(r))).length
  const notes = [...new Set(cur.msgs.map((m) => TYPE_NOTE[m.message_type]).filter(Boolean))]
  const positions = (() => {
    const last = new Map()
    cur.msgs.forEach((m) => { if (m.payload?.position && m.sender_agent_id !== 'human_review_coordinator') last.set(m.sender_agent_id, m.payload) })
    return [...last.entries()]
  })()
  const shownCards = all ? [] : cur.msgs

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <h2 className="text-[13px] font-semibold text-ink mr-1">Who talked to whom</h2>
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Conversation steps">
            {steps.map((s, i) => (
              <button key={s.key} type="button" role="tab" aria-selected={step === i} title={s.label} onClick={() => go(i)}
                className={cx('min-w-[30px] rounded-md border px-2 py-1 text-[12px] font-semibold tabular-nums focus-ring',
                  step === i ? 'border-ink bg-ink text-canvas' : 'border-line bg-surface text-muted hover:text-ink')}>{i + 1}</button>
            ))}
            <button type="button" role="tab" aria-selected={all} onClick={() => go(-1)}
              className={cx('rounded-md border px-2 py-1 text-[12px] font-semibold focus-ring', all ? 'border-ink bg-ink text-canvas' : 'border-line bg-surface text-muted hover:text-ink')}>All</button>
          </div>
        </div>
        <div className="rounded-xl border border-line bg-surface/60 px-2 pt-1">
          <StepGraph msgs={visible} focusIds={focusIds} liveIds={liveIds} animate={!reduce && !all}
            selectedAgent={selectedAgent} onSelectAgent={onSelectAgent} />
        </div>
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-muted" aria-label="Legend">
          {AGENTS.map((k) => (
            <li key={k} className="flex items-center gap-1.5"><span className="h-[3px] w-5 rounded-full" style={{ background: colourOf(k) }} aria-hidden />{SHORT[k]}</li>
          ))}
          <li className="flex items-center gap-1.5"><span className="w-5 border-t-2 border-dashed border-slate-500" aria-hidden />Never read by the receiver</li>
          <li>Arrow colour = who sent it · moving dots replay the messages in order</li>
        </ul>
      </div>

      <div className="min-w-0 xl:sticky xl:top-4 self-start rounded-xl border border-line bg-surface p-4 flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => go(all ? steps.length - 1 : Math.max(0, step - 1))} disabled={!all && step === 0}
            className="btn-ghost border border-line p-1.5 rounded-md disabled:opacity-40" aria-label="Previous step"><ChevronLeft size={15} /></button>
          <button type="button" onClick={() => go(all ? 0 : Math.min(steps.length - 1, step + 1))} disabled={!all && step === steps.length - 1}
            className="btn-ghost border border-line p-1.5 rounded-md disabled:opacity-40" aria-label="Next step"><ChevronRight size={15} /></button>
          {!all && (
            <button type="button" onClick={() => { if (playing) { setPlaying(false) } else { if (cursor == null || cursor >= cur.msgs.length - 1) setCursor(null); setPlaying(true) } }}
              className="btn-primary px-3 py-1.5 text-[12.5px]">
              {playing ? <><Pause size={13} aria-hidden /> Pause</> : <><Play size={13} aria-hidden /> {cursor != null ? 'Resume' : 'Play step by step'}</>}
            </button>
          )}
          {cursor != null && !playing && (
            <button type="button" onClick={() => setCursor(null)} className="btn-ghost px-2 py-1.5 text-[12px]" title="Show the whole step"><RotateCcw size={13} aria-hidden /> Whole step</button>
          )}
          <span className="ml-auto text-[11.5px] text-muted tabular-nums">{all ? `${steps.length} steps` : `Step ${step + 1} of ${steps.length}`}</span>
        </div>

        <div>
          <p className="text-[11.5px] font-medium text-primary-700">{all ? 'Overview' : `Round ${cur.round}`}</p>
          <h3 className="text-[16px] font-semibold text-ink leading-snug">{cur.label}</h3>
          <p className="mt-1.5 text-[13px] leading-relaxed text-ink">
            {all ? 'Every message of the run at once. Pick a numbered step to see one round at a time, or press Play to replay it message by message.' : PHASE_TEXT[cur.phase] || 'Messages exchanged in this part of the run.'}
          </p>
          {notes.map((n) => <p key={n} className="mt-1 text-[12.5px] leading-relaxed text-muted">{n}</p>)}
        </div>

        <div className="flex flex-wrap gap-1.5 text-[11.5px]">
          <span className="rounded-full bg-well px-2 py-0.5 text-ink tabular-nums">{cur.msgs.length} message{cur.msgs.length === 1 ? '' : 's'}</span>
          {Object.entries(types).map(([t, n]) => <span key={t} className="rounded-full bg-well px-2 py-0.5 text-muted tabular-nums">{n} × {typeLabel(t).toLowerCase()}</span>)}
          {unreadCount > 0 && <span className="rounded-full bg-danger-50 px-2 py-0.5 text-danger-700 tabular-nums">{unreadCount} not read by every receiver</span>}
        </div>

        {!all && positions.length > 0 && (
          <div className="rounded-lg bg-well/70 px-3 py-2">
            <p className="text-[11.5px] font-medium text-muted mb-1">Positions stated in this step</p>
            <ul className="grid gap-1">
              {positions.map(([k, p]) => (
                <li key={k} className="flex items-center gap-2 text-[12.5px]">
                  <AgentDot id={k} /><span className="text-ink">{SHORT[k]}</span>
                  <span className="ml-auto tabular-nums font-semibold text-ink">{topOf(p.position)}</span>
                  {p.old_position && <span className="tabular-nums text-[11px] text-muted">was {topOf(p.old_position)}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}

        {!all && (
          <ol className="flex flex-col gap-2 max-h-[520px] overflow-y-auto pr-1" aria-label="Messages in this step">
            {shownCards.map((m, i) => (
              <MessageCard key={m.message_id} m={m} index={i} open={openId === m.message_id} current={cursor === i}
                onToggle={() => { setPlaying(false); setOpenId(openId === m.message_id ? null : m.message_id) }}
                onHover={setHoverId} messages={messages} hypotheses={hypotheses} onOpenTimeline={onOpenTimeline} />
            ))}
          </ol>
        )}
        {all && (
          <ol className="flex flex-col gap-1.5" aria-label="Steps">
            {steps.map((s, i) => (
              <li key={s.key}>
                <button type="button" onClick={() => go(i)} className="w-full flex items-center gap-2 rounded-lg border border-line bg-canvas px-3 py-2 text-left text-[12.5px] hover:border-primary-300 focus-ring">
                  <span className="w-5 tabular-nums font-semibold text-muted">{i + 1}</span>
                  <span className="text-ink">{s.label}</span>
                  <span className="ml-auto flex gap-0.5" aria-hidden>{[...new Set(s.msgs.map((m) => m.sender_agent_id))].map((k) => <AgentDot key={k} id={k} />)}</span>
                  <span className="w-16 text-right tabular-nums text-muted">{s.msgs.length} msg{s.msgs.length === 1 ? '' : 's'}</span>
                </button>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  )
}
