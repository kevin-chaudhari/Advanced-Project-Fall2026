import { Fragment, useContext, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, ChevronRight, Flag } from 'lucide-react'
import { cx } from '../ui'
import { ReviewDecision } from '../primitives'
import { RefContext, RunCard } from './GridChart'

/*
 * Experiment Lab result views. Everything here is computed by the backend from real runs
 * (GET /experiments/{id}); these components only lay it out.
 */

// mid-tone categorical palette (distinct hues, not bright) that sits on the cream theme; answers keep their colour across views
const ANSWER_COLORS = ['#3D6E8F', '#B0603A', '#4F8A5B', '#7A5C9E', '#B8902E', '#2F8A87', '#A3485D', '#6E5A3E', '#5C7A2E', '#5A6B8C']

export function useAnswerColors(analysis) {
  return useMemo(() => {
    const order = []
    const push = (a) => { if (a && !order.includes(a)) order.push(a) }
    push(analysis?.original_baseline_answer)       // colours don't move when another run becomes the reference
    push(analysis?.baseline?.answer)
    Object.entries(analysis?.answer_counts || {}).sort((a, b) => b[1] - a[1]).forEach(([a]) => push(a))
    // diagnoses an agent proposed that never became a final answer still get their own colour (not a shared grey)
    ;(analysis?.agents || []).forEach((ag) => (ag.cells || []).forEach((c) => push(c.finding)))
    const map = Object.fromEntries(order.map((a, i) => [a, ANSWER_COLORS[i % ANSWER_COLORS.length]]))
    return (a) => map[a] || '#8A8170'
  }, [analysis])
}

export function AnswerChip({ answer, color, className }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 text-[12px] font-medium text-ink', className)}>
      <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: color }} aria-hidden />
      <span className="truncate">{answer || '—'}</span>
    </span>
  )
}

const fmtVal = (v) => (typeof v === 'number' ? Number(v).toLocaleString(undefined, { maximumFractionDigits: 3 }) : String(v))
const pct = (v) => (v == null ? '—' : `${Math.round(v * 100)}%`)

/** ~7 evenly spaced values strictly between a and b, rounded to the sensor's resolution. */
export function refineValues(a, b, decimals, n = 7) {
  const lo = Math.min(a, b), hi = Math.max(a, b)
  const f = 10 ** (decimals ?? 3)
  const out = []
  for (let i = 1; i <= n; i++) {
    const v = Math.round((lo + ((hi - lo) * i) / (n + 1)) * f) / f
    if (v > lo && v < hi && !out.includes(v)) out.push(v)
  }
  return out
}

/** One row per factor: every tried value in order, coloured by the answer it produced. */
export function FactorSweeps({ factors, colorOf, onOpenRun, onRefine, baselineAnswer }) {
  const [refining, setRefining] = useState(null)
  if (!factors?.length) return <p className="text-[13px] text-muted">No varied runs have finished yet.</p>
  return (
    <div className="grid gap-x-6 gap-y-4 xl:grid-cols-2">
      {factors.map((f) => (
        <div key={f.factor} className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h3 className="text-[13.5px] font-semibold text-ink capitalize">{f.label}{f.unit ? <span className="font-normal text-muted"> ({f.unit.replace(/^\((.*)\)$/, '$1')})</span> : null}</h3>
            <span className="text-[12px] text-muted">
              {f.answer_flips ? <b className="text-ink">{f.answer_flips} of {f.run_count} changed the answer</b> : 'answer never changed'}
              {f.review_flips ? `, ${f.review_flips} changed the review decision` : ''}
              {f.confidence_range && `, confidence ${pct(f.confidence_range[0])}–${pct(f.confidence_range[1])}`}
            </span>
          </div>
          <div className="mt-2 flex items-stretch overflow-x-auto pb-1">
            {f.points.map((p, i) => {
              const prev = f.points[i - 1]
              const flip = prev && f.numeric && prev.answer !== p.answer
              return (
                <Fragment key={`${p.run_index}-${i}`}>
                  {flip && <div className="mx-1 w-px shrink-0 bg-ink/60" title={`Answer changes between ${fmtVal(prev.value)} and ${fmtVal(p.value)}`} />}
                  <button type="button" onClick={() => onOpenRun?.(p.run_index)}
                    className={cx('group min-w-[84px] shrink-0 rounded-md border px-2 py-1 text-left focus-ring mr-1',
                      p.is_baseline ? 'border-ink/70 bg-surface' : 'border-line bg-surface hover:bg-well')}
                    title={`${p.answer} — confidence ${pct(p.confidence)} — ${p.review_decision}`}>
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[12.5px] font-semibold tabular-nums text-ink">{fmtVal(p.value)}</span>
                      {p.is_baseline && <span className="text-[10px] font-medium uppercase tracking-wide text-muted">base</span>}
                    </div>
                    <div className="mt-1 h-1.5 rounded-full" style={{ background: colorOf(p.answer) }} />
                    <div className="mt-1 truncate text-[11px] text-muted">{p.answer}</div>
                    <div className="mt-0.5 flex items-center justify-between text-[10.5px] tabular-nums text-muted">
                      <span>{pct(p.confidence)}</span>
                      <span>{p.review_decision === 'AUTO_RESOLVE' ? 'auto' : 'review'}</span>
                    </div>
                  </button>
                </Fragment>
              )
            })}
          </div>
          {f.transitions?.length > 0 && (
            <ul className="mt-1.5 space-y-0.5 text-[12px] text-muted">
              {f.transitions.map((t, i) => {
                // only where the baseline's diagnosis gives way to another one: that is the boundary worth locating
                const canRefine = f.is_sensor && onRefine && (!baselineAnswer || t.from_answer === baselineAnswer || t.to_answer === baselineAnswer)
                const vals = canRefine ? refineValues(t.from_value, t.to_value, f.decimals) : []
                const key = `${f.factor}:${t.from_value}:${t.to_value}`
                return (
                  <li key={i} className="flex flex-wrap items-baseline gap-x-2">
                    <span>Between <b className="text-ink tabular-nums">{fmtVal(t.from_value)}</b> and <b className="text-ink tabular-nums">{fmtVal(t.to_value)}</b>: {t.from_answer} → <b className="text-ink">{t.to_answer}</b></span>
                    {canRefine && (
                      <button type="button" disabled={!vals.length || refining === key}
                        onClick={async () => { setRefining(key); try { await onRefine(f, t, vals) } finally { setRefining(null) } }}
                        title={vals.length ? `Runs ${vals.length} values in between (${vals.map(fmtVal).join(', ')}) to find where the model’s answer switches — not a physical limit` : 'These values are already next to each other at the sensor’s resolution'}
                        className="rounded border border-line px-1.5 py-px text-[11.5px] font-medium text-primary-700 hover:bg-well focus-ring disabled:opacity-50">
                        {refining === key ? 'Starting…' : 'Find the exact point'}
                      </button>
                    )}
                  </li>
                )
              })}
              {f.is_sensor && onRefine && <li className="text-[11px]">“Find the exact point” narrows down where the model’s answer switches (not a physical limit).</li>}
            </ul>
          )}
        </div>
      ))}
    </div>
  )
}

const AGENT_SHORT = { diagnostic_expert: 'Diagnostic expert', pattern_agent: 'Pattern recognition', aggressive_agent: 'Rapid triage',
  verification: 'Verification', ambiguity: 'Ambiguity', human_review_coordinator: 'Final coordinator' }
const STAGE_NAME = {
  query_prep: 'Reading the question', initial_rag: 'Evidence retrieval', numerical_analysis: 'Hypothesis scoring',
  phase1: 'First opinion', collaboration: 'Agents discuss', verification: 'Verification', evidence_check: 'Evidence check',
  targeted_rag: 'Extra evidence search', targeted_rerun: 'Agent re-checks', ambiguity: 'Ambiguity check', council: 'Council',
  final_coordinator: 'Final answer', claim_validation: 'Claim check', review_gate: 'Review gate',
}
const VERB = { analyze: '', deliberate: 'speaks' }
export const stepName = (s) => {
  const [stage, agent, verb] = s.key.split('#')[0].split(':')
  const n = Number(s.key.split('#')[1])
  const who = agent ? AGENT_SHORT[agent] || agent.replace(/_/g, ' ') : ''
  const base = STAGE_NAME[stage] || stage.replace(/_/g, ' ')
  const label = [base, who, verb && VERB[verb] !== undefined ? VERB[verb] : verb].filter(Boolean).join(' · ')
  return n > 1 ? `${label} (round ${n})` : label
}
/** "3. Hypothesis scoring" — the step's execution order (baseline order; extra steps continue the count). */
export const numberedName = (s, num) => (num ? `${num}. ${stepName(s)}` : num === null ? `+ ${stepName(s)} (not in the baseline)` : stepName(s))
// numbered = its order in the baseline run; "+" = a step only other runs made (the baseline never ran it)
const StepNo = ({ n }) => (n ? <span className="mr-1 tabular-nums text-slate-400">{n}.</span>
  : n === null ? <span className="mr-1 font-semibold text-warning-700" title="The baseline never ran this step; only other runs did">+</span> : null)
const plural = (n, w, p) => `${n} ${n === 1 ? w : p || `${w}s`}`


function AnswerCounts({ answers, colorOf }) {
  return <div className="flex flex-wrap gap-x-3 gap-y-0.5">{Object.entries(answers || {}).sort((a, b) => b[1] - a[1]).map(([a, n]) => <span key={a} className="tabular-nums"><AnswerChip answer={`${a} ×${n}`} color={colorOf(a)} /></span>)}</div>
}

/** Which pipeline steps made a different decision across runs, aligned by step identity. */
export function StepDivergence({ steps, firstKey, colorOf, total }) {
  const [open, setOpen] = useState(firstKey)
  const [onlyChanged, setOnlyChanged] = useState(true)
  const signal = (s) => s.changed_runs > 0
  const shown = onlyChanged ? steps.filter(signal) : steps
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted">
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-4 rounded-sm bg-warning-500" />linked to the final answer</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-4 rounded-sm bg-slate-300" />changed, not linked</span>
        <div role="radiogroup" aria-label="Which steps to show" className="ml-auto inline-flex rounded-md border border-line p-0.5">
          {[[true, `Steps where at least one run decided differently (${steps.filter(signal).length} of ${steps.length})`], [false, `Show all steps (${steps.length})`]].map(([v, l]) => (
            <button key={String(v)} type="button" role="radio" aria-checked={onlyChanged === v} onClick={() => setOnlyChanged(v)}
              className={cx('rounded px-2 py-0.5 font-medium focus-ring', onlyChanged === v ? 'bg-ink text-surface' : 'text-muted hover:text-ink')}>{l}</button>
          ))}
        </div>
      </div>
      <ol className="divide-y divide-line rounded-lg border border-line bg-surface">
        {shown.map((s) => {
          const frac = s.run_count ? s.changed_runs / total : 0
          const isOpen = open === s.key
          return (
            <li key={s.key}>
              <button type="button" onClick={() => setOpen(isOpen ? null : s.key)} aria-expanded={isOpen}
                className="grid w-full grid-cols-[16px_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2 text-left hover:bg-well focus-ring sm:grid-cols-[16px_minmax(0,300px)_minmax(0,1fr)_auto]">
                <ChevronRight size={14} className={cx('text-muted transition-transform', isOpen && 'rotate-90')} />
                <span className="text-[12.5px] font-medium leading-snug text-ink">
                  <StepNo n={s.number} />
                  {s.key === firstKey && <Flag size={12} className="mr-1 inline text-danger-600" aria-label="First step that diverges with the answer" />}
                  {stepName(s)}
                </span>
                <span className="hidden sm:block h-2 rounded-full bg-well">
                  <span className={cx('block h-full rounded-full', s.answer_linked ? 'bg-warning-500' : 'bg-slate-300')} style={{ width: `${Math.max(frac * 100, s.changed_runs ? 3 : 0)}%` }} />
                </span>
                <span className="text-[11.5px] tabular-nums text-muted whitespace-nowrap">
                  {s.changed_runs}/{total} changed{s.missing_runs ? `, did not run in ${s.missing_runs}` : ''}
                </span>
              </button>
              {isOpen && (
                <div className="px-3 pb-3 pl-10">
                  <p className="text-[12px] text-muted">{s.number === null ? 'Most common decision' : 'Baseline decision'}: <span className="text-ink">{s.baseline_signature}</span>.
                    {s.missing_runs > 0 && <> This step did not happen at all in {plural(s.missing_runs, 'run')}.</>}
                    {s.number === null && <> The baseline never ran this step.</>}</p>
                  {s.answer_linked && s.link_detail && (() => {
                    const d = s.link_detail
                    return <p className="mt-0.5 text-[12px] text-muted">Linked to the answer: {pct(d.rate)} of the {d.runs} runs that decided “<span className="text-ink">{d.signature}</span>” here{d.is_baseline ? ' (as the baseline did)' : ''} reached <span className="text-ink">{d.answer}</span>, vs {pct(d.base_rate)} across all runs.</p>
                  })()}
                  <table className="mt-2 w-full text-[12px]">
                    <thead><tr className="text-left text-muted"><th className="py-1 pr-3 font-medium">Decision at this step</th><th className="py-1 pr-3 font-medium">Runs</th><th className="py-1 font-medium">Final answers</th></tr></thead>
                    <tbody>
                      {s.variants.map((v) => (
                        <tr key={v.signature} className="border-t border-line align-top">
                          <td className="py-1.5 pr-3 text-ink">{v.signature}</td>
                          <td className="py-1.5 pr-3 tabular-nums">{v.count}</td>
                          <td className="py-1.5"><AnswerCounts answers={v.answers} colorOf={colorOf} /></td>
                        </tr>
                      ))}
                      {s.other_variants && (
                        <tr className="border-t border-line align-top">
                          <td className="py-1.5 pr-3 italic text-muted">Other decisions ({s.other_variants.signatures} kinds)</td>
                          <td className="py-1.5 pr-3 tabular-nums">{s.other_variants.count}</td>
                          <td className="py-1.5"><AnswerCounts answers={s.other_variants.answers} colorOf={colorOf} /></td>
                        </tr>
                      )}
                      {(s.absent || []).map((g) => (
                        <tr key={g.reason} className="border-t border-dashed border-line align-top">
                          <td className="py-1.5 pr-3 italic text-muted">Did not run: {g.reason}</td>
                          <td className="py-1.5 pr-3 tabular-nums">{g.count}</td>
                          <td className="py-1.5"><AnswerCounts answers={g.answers} colorOf={colorOf} /></td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot><tr className="border-t border-line text-muted"><td className="py-1 pr-3">All runs</td><td className="py-1 pr-3 tabular-nums">{total}</td><td /></tr></tfoot>
                  </table>
                </div>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

/** Step ribbons: one row per run (one example per diagnosis, or all runs), one cell per aligned step; dark cells differ from the baseline. */
export function StepRibbons({ runs, allRuns, divergence, colorOf }) {
  const refWord = useContext(RefContext).active ? 'reference' : 'baseline'
  const [hover, setHover] = useState(null)
  const [showAll, setShowAll] = useState(false)
  const keys = divergence.map((d) => d.key)
  const num = Object.fromEntries(divergence.map((d) => [d.key, d.number]))
  const rows = useMemo(() => {
    if (showAll && allRuns?.length) {
      const norm = allRuns.map((r) => ({ ...r, sig: Object.fromEntries(divergence.map((d, j) => [d.key, r.cells[j] == null ? undefined : d.signatures[r.cells[j]]]).filter(([, v]) => v !== undefined)) }))
      const base = norm.find((r) => r.is_baseline)
      const count = {}
      norm.forEach((r) => { count[r.answer] = (count[r.answer] || 0) + 1 })
      // baseline row, then the changed answers (groups holding an auto-approved run first), then runs that kept the baseline answer
      const hasAuto = {}
      norm.forEach((r) => { if (r.auto_no_check) hasAuto[r.answer] = true })
      const rank = (a) => (base && a === base.answer ? 1e9 : (hasAuto[a] ? -1e6 : 0) - count[a])
      return norm.sort((x, y) => (y.is_baseline - x.is_baseline) || (rank(x.answer) - rank(y.answer)) || String(x.answer).localeCompare(String(y.answer))
        || ((y.auto_no_check ? 1 : 0) - (x.auto_no_check ? 1 : 0)) || (x.run_index - y.run_index))
    }
    return (runs || []).map((r, i) => ({ ...r, is_baseline: i === 0, sig: Object.fromEntries(r.steps.map((s) => [s.key, s.signature])) }))
  }, [showAll, allRuns, runs, divergence])
  const base = rows.find((r) => r.is_baseline) || rows[0]
  const baseSig = base?.sig || {}
  const counts = {}
  rows.forEach((r) => { counts[r.answer] = (counts[r.answer] || 0) + 1 })
  const cellsOf = (r) => keys.map((k) => {
    const s = r.sig[k]
    const diff = s !== undefined && r !== base && baseSig[k] !== undefined && s !== baseSig[k]
    const extra = s !== undefined && baseSig[k] === undefined && r !== base
    const name = numberedName({ key: k }, num[k])
    return (
      <span key={k} onMouseEnter={() => setHover({ k, s, r })}
        className={cx('h-6 min-w-[8px] flex-1 rounded-[2px]', s === undefined ? 'bg-transparent border border-dashed border-line' : diff ? 'bg-ink' : extra ? 'bg-warning-500' : 'bg-primary-200')}
        title={s !== undefined ? `${name}: ${s}` : `${name}: did not run`} />
    )
  })
  return (
    <div onMouseLeave={() => setHover(null)}>
      {allRuns?.length > (runs || []).length && (
        <label className="mb-3 inline-flex cursor-pointer items-center gap-1.5 text-[12px] text-muted">
          <input type="checkbox" className="accent-primary-700" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
          Show all runs ({allRuns.length}) — grouped by diagnosis; otherwise one example per diagnosis
        </label>
      )}
      <div className="grid grid-cols-1 gap-1 sm:grid-cols-[200px_minmax(0,1fr)] sm:gap-3" aria-hidden>
        <span className="hidden text-[10.5px] text-muted sm:block">Step no.</span>
        <div className="flex gap-px">
          {keys.map((k, j) => {
            const n = num[k]
            const last = Math.max(...keys.map((x) => num[x] || 0))
            return <span key={k} className={cx('min-w-[8px] flex-1 overflow-visible whitespace-nowrap text-[10px] tabular-nums leading-3', n == null ? 'font-semibold text-warning-700' : 'text-slate-400')}>
              {n == null ? (j === 0 || num[keys[j - 1]] != null ? '+' : '') : (n === 1 || n % 5 === 0 || n === last ? n : '')}</span>
          })}
        </div>
      </div>
      <div className="mt-1 space-y-2">
        {rows.map((r, i) => {
          const newGroup = showAll && (i === 0 || rows[i - 1].answer !== r.answer || rows[i - 1].is_baseline)
          const changed = r.answer_changed || r.review_changed
          return (
            <Fragment key={r.run_index}>
              {newGroup && !r.is_baseline && <p className="pt-1 text-[11.5px] font-medium text-muted"><AnswerChip answer={`${r.answer} · ${counts[r.answer]} run${counts[r.answer] === 1 ? '' : 's'}`} color={colorOf(r.answer)} /></p>}
              <div className={cx('grid grid-cols-1 gap-1 sm:grid-cols-[200px_minmax(0,1fr)] sm:items-center sm:gap-3', showAll && changed && 'rounded-md bg-warning-50/70 ring-1 ring-warning-500/40')}>
                <div className="min-w-0 pl-1">
                  <p className="truncate text-[12.5px] font-medium text-ink">{r.label}{r.is_baseline && <span className="ml-1.5 text-[10.5px] uppercase tracking-wide text-muted">{refWord}</span>}</p>
                  <AnswerChip answer={`${r.answer} · ${pct(r.confidence)}`} color={colorOf(r.answer)} className="text-muted" />
                  {showAll && changed && <p className="text-[10.5px] font-medium text-warning-700">{[r.answer_changed && 'answer changed', r.review_changed && 'review changed'].filter(Boolean).join(', ')}</p>}
                  {r.auto_no_check && <p className="text-[10.5px] font-medium text-danger-700">auto-approved, no second check</p>}
                </div>
                <div className="flex gap-px overflow-x-auto">{cellsOf(r)}</div>
              </div>
            </Fragment>
          )
        })}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-muted">
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-[2px] bg-primary-200" />same decision as baseline</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-[2px] bg-ink" />different decision</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-[2px] bg-warning-500" />step the {refWord} never ran</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-[2px] border border-dashed border-line" />step skipped</span>
        {showAll && <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-[2px] bg-warning-50 ring-1 ring-warning-500/40" />answer or review changed vs baseline</span>}
      </div>
      <p className="mt-2 h-[36px] overflow-hidden text-[12px] leading-[18px] text-ink line-clamp-2" aria-live="polite">
        {hover ? <><b>{numberedName({ key: hover.k }, num[hover.k])}</b> in “{hover.r.label}”: {hover.s !== undefined ? hover.s : 'did not run'}</> : <span className="text-muted">Hover a cell to see the decision made at that step. Columns follow the baseline’s order (numbers = its step numbers); “+” marks steps only other runs made, placed where they ran.</span>}
      </p>
    </div>
  )
}

/** All runs, with links to their traces and a two-run picker for the aligned compare. */
export function RunsTable({ runs, colorOf, selected, onToggle, highlight }) {
  const { active, setRef } = useContext(RefContext)
  return (
    <div className="overflow-x-auto rounded-lg border border-line">
      <table className="w-full text-[12.5px]">
        <thead className="bg-well text-left text-muted">
          <tr>
            <th className="w-8 px-3 py-2"><span className="sr-only">Compare</span></th>
            <th className="px-3 py-2 font-medium">Run</th>
            <th className="px-3 py-2 font-medium">Answer</th>
            <th className="px-3 py-2 font-medium">Confidence</th>
            <th className="px-3 py-2 font-medium">Review</th>
            <th className="px-3 py-2 font-medium">Trace</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((r) => (
            <tr key={r.run_index} id={`run-${r.run_index}`} className={cx('group border-t border-line', highlight === r.run_index && 'bg-primary-50')}>
              <td className="px-3 py-1.5">
                <input type="checkbox" aria-label={`Select ${r.label} for comparison`} disabled={r.status !== 'done'}
                  checked={selected.includes(r.run_index)} onChange={() => onToggle(r.run_index)} className="accent-primary-700" />
              </td>
              <td className="px-3 py-1.5 text-ink">
                {r.label}{r.is_baseline && <span className="ml-1.5 text-[10.5px] uppercase tracking-wide text-muted">{active ? 'reference' : 'baseline'}</span>}
                {active && r.is_original_baseline && <span className="ml-1.5 text-[10.5px] uppercase tracking-wide text-muted">original baseline</span>}
                {setRef && !r.is_baseline && r.status === 'done' && <button type="button" onClick={(e) => { e.stopPropagation(); setRef(r.run_index) }}
                  className="ml-2 text-[11px] text-primary-700 underline underline-offset-2 opacity-0 group-hover:opacity-100 focus:opacity-100">use as reference</button>}
                {r.status !== 'done' && <span className={cx('ml-2 text-[11px]', r.status === 'failed' ? 'text-danger-700' : 'text-muted')}>{r.status}{r.error ? `: ${r.error}` : ''}</span>}
                {r.check?.auto_no_check && <span className="ml-2 rounded bg-danger-50 px-1 text-[10.5px] font-medium text-danger-700" title="The review gate approved it with no extra evidence search and no council debate">auto-approved, no second check</span>}
                {r.check?.synthetic_only && <span className="ml-2 rounded bg-warning-50 px-1 text-[10.5px] font-medium text-warning-700" title="The extra evidence search found only synthetic records">double-check: synthetic only</span>}
              </td>
              <td className="px-3 py-1.5">{r.answer ? <AnswerChip answer={r.answer} color={colorOf(r.answer)} /> : '—'}</td>
              <td className="px-3 py-1.5 tabular-nums">{pct(r.confidence)}</td>
              <td className="px-3 py-1.5">{r.check?.auto_no_check
                ? <span className="inline-flex items-center gap-1 text-[12px] font-medium text-warning-700" title="Auto-resolved, but with no extra evidence search and no council debate"><AlertTriangle size={12} aria-hidden />Auto-resolve, unchecked</span>
                : r.review_decision ? <ReviewDecision decision={r.review_decision} variant="inline" /> : '—'}</td>
              <td className="px-3 py-1.5">{r.trace_id ? <Link to={`/traces/${r.trace_id}`} className="font-medium text-primary-700 underline underline-offset-2">Open</Link> : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const STATE_STYLE = {
  same: 'border-line', different: 'border-warning-500 bg-warning-50/60', only_a: 'border-dashed border-line', only_b: 'border-dashed border-line',
}
const agentName = (k, fallback) => AGENT_SHORT[k] || fallback || k

/** Agent × run matrix for the whole experiment: each agent's finding per run; outlined cells moved away from the baseline. */
// every box is coloured by the finding the agent gave; boxes where it matches the baseline are faded,
// so the changed ones stand out in full colour (with a dark edge)
const SAME_OPACITY = 0.28

export function AgentMatrix({ agents, runs, colorOf, onPick, stepNumbers }) {
  const refWord = useContext(RefContext).active ? 'reference' : 'baseline'
  const [hover, setHover] = useState(null)
  const [pick, setPick] = useState(null)        // clicked cell: details card below, no navigation
  if (!agents?.length) return <p className="text-[13px] text-muted">No agent data recorded for these runs.</p>
  const label = Object.fromEntries(runs.map((r) => [r.run_index, r.label]))
  // the step number at which each agent first acts (baseline order), so rows match the Step by step tab
  const firstStep = {}, firstKey = {}
  Object.entries(stepNumbers || {}).forEach(([k, n]) => {
    const ag = k.split('#')[0].split(':')[1]
    if (ag && n != null && (firstStep[ag] == null || n < firstStep[ag])) { firstStep[ag] = n; firstKey[ag] = k }
  })
  const firstText = (ag) => (firstStep[ag] ? `first acts at step ${firstStep[ag]} · ${stepName({ key: firstKey[ag] })}` : '')
  const findings = [...new Set(agents.flatMap((a) => a.cells.map((c) => c.finding)).filter(Boolean))]
  return (
    <div onMouseLeave={() => setHover(null)}>
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-muted">
        {findings.map((f) => <span key={f} className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-[2px]" style={{ background: colorOf(f) }} />{f}</span>)}
        <span className="inline-flex items-center gap-1.5 text-ink"><span className="h-3 w-3 rounded-[2px] bg-ink/70 ring-1 ring-inset ring-ink" />full colour = changed vs. the {refWord}</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-[2px] bg-ink" style={{ opacity: SAME_OPACITY }} />faded = same as the {refWord}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="text-[12px]">
          <thead>
            <tr className="text-left text-muted">
              <th className="sticky left-0 z-10 bg-canvas py-1 pr-3 font-medium">Agent</th>
              <th className="py-1 pr-3 font-medium whitespace-nowrap">Changed</th>
              {agents[0].cells.map((c) => (
                <th key={c.run_index} className="px-px pb-1 align-bottom font-normal" title={label[c.run_index]}>
                  <span className="mx-auto block max-h-[86px] w-6 overflow-hidden whitespace-nowrap text-[10.5px] leading-6 [writing-mode:vertical-rl] rotate-180">{c.short || c.run_index}</span>
                </th>))}
            </tr>
          </thead>
          <tbody>
            {agents.map((a) => (
              <tr key={a.agent}>
                <td className="sticky left-0 z-10 bg-canvas py-0.5 pr-3 whitespace-nowrap" title={firstText(a.agent) || undefined}>
                  <span className="font-medium text-ink">{agentName(a.agent, a.name)}</span>
                  {firstStep[a.agent] && <span className="ml-1.5 text-[11px] tabular-nums text-muted">from step {firstStep[a.agent]}</span>}</td>
                <td className="py-0.5 pr-3 tabular-nums text-muted whitespace-nowrap">{a.changed_runs}/{a.cells.length - 1}</td>
                {a.cells.map((c) => (
                  <td key={c.run_index} className="px-px py-0.5">
                    <button type="button" onClick={() => setPick(pick && pick.a.agent === a.agent && pick.c.run_index === c.run_index ? null : { a, c })} aria-pressed={!!pick && pick.a.agent === a.agent && pick.c.run_index === c.run_index} onMouseEnter={() => setHover({ a, c })}
                      aria-label={`${agentName(a.agent)} in ${label[c.run_index]}: ${c.finding}`}
                      className={cx('block h-6 w-6 rounded-[3px] focus-ring',
                        pick && pick.a.agent === a.agent && pick.c.run_index === c.run_index && 'outline outline-2 outline-offset-2 outline-primary-500')}
                      style={{ background: c.finding ? colorOf(c.finding) : 'transparent', opacity: !c.finding ? 0.3 : c.changed ? 1 : SAME_OPACITY,
                        boxShadow: c.finding && c.changed ? 'inset 0 0 0 1.5px rgba(23,20,15,0.75)' : undefined }} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 h-[36px] overflow-hidden text-[12px] leading-[18px] text-ink line-clamp-2" aria-live="polite">
        {hover ? <><b>{agentName(hover.a.agent, hover.a.name)}</b>{firstText(hover.a.agent) && <span className="text-muted"> ({firstText(hover.a.agent)})</span>} in “{label[hover.c.run_index]}”: {hover.c.finding || 'did not run'}
          {hover.c.confidence != null && ` (${pct(hover.c.confidence)})`}; final answer {hover.c.answer}{hover.c.changed ? ' — changed from baseline' : ''}</>
          : <span className="text-muted">Colour = the finding the agent gave. Full colour = it changed from the {refWord}; faded = same as the {refWord}. “From step n” = the baseline step where the agent first acts (same numbers as Step by step). Hover for details; click a box to see that run and compare it.</span>}
      </p>
      {pick && (() => {
        const run = runs.find((r) => r.run_index === pick.c.run_index)
        const base = runs.find((r) => r.is_baseline)
        const baseCell = base && pick.a.cells.find((x) => x.run_index === base.run_index)
        const who = agentName(pick.a.agent, pick.a.name)
        const said = pick.c.finding ? `${who} said ${pick.c.finding}${pick.c.confidence != null ? ` (${pct(pick.c.confidence)})` : ''}` : `${who} did not run`
        const vs = !(base && run && run.run_index !== base.run_index && baseCell) ? ''
          : baseCell.finding === pick.c.finding ? `, the same as in the ${refWord}`
          : `, but in the ${refWord} it said ${baseCell.finding || 'nothing'}`
        return <RunCard run={run} label={<>{label[pick.c.run_index]}: <span className="font-normal">{said}{vs}. The run's final answer →</span></>} colorOf={colorOf}
          baseIndex={base?.run_index} onCompare={(i) => onPick?.(i)} onClose={() => setPick(null)} />
      })()}
    </div>
  )
}

/** Two runs side by side: by step (pipeline order) or by agent. */
export function CompareView({ data, colorOf }) {
  const [mode, setMode] = useState('steps')
  const [all, setAll] = useState(false)
  const steps = all ? data.steps : data.steps.filter((s) => s.state !== 'same')
  const changedAgents = (data.agents || []).filter((a) => a.state !== 'same')
  const Head = ({ r, tag }) => (
    <div className="min-w-0 rounded-lg border border-line bg-surface p-3">
      <p className="text-[12.5px] font-semibold text-ink"><span className="mr-1.5 text-muted">{tag}</span>{r.label}</p>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <AnswerChip answer={r.answer} color={colorOf(r.answer)} />
        <span className="text-[12px] tabular-nums text-muted">{pct(r.confidence)}</span>
        {r.review_decision && <ReviewDecision decision={r.review_decision} variant="inline" />}
        {r.trace_id && <Link to={`/traces/${r.trace_id}`} className="text-[12px] font-medium text-primary-700 underline underline-offset-2">Open trace</Link>}
      </div>
    </div>
  )
  return (
    <div>
      <div className="grid gap-2 sm:grid-cols-2"><Head r={data.a} tag="A" /><Head r={data.b} tag="B" /></div>
      <div className="mt-3 rounded-lg border border-line bg-well/60 px-3 py-2 text-[12.5px] text-ink">
        {data.first_divergence ? <>Reasoning first differs at <b>{stepName({ key: data.first_divergence })}</b>
          {' '}(step {(data.steps.findIndex((s) => s.key === data.first_divergence)) + 1} of {data.steps.length}); {plural(data.summary.different, 'step')} decided differently, {data.summary.only_a + data.summary.only_b} ran in only one.</>
          : 'Every step made the same decision.'}
        {' '}{changedAgents.length ? <>Agents whose finding changed: <b>{changedAgents.map((a) => agentName(a.agent, a.name)).join(', ')}</b>.</> : 'No agent changed its finding.'}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-[12px]">
        <div role="tablist" className="inline-flex rounded-md border border-line p-0.5">
          {[['steps', 'Step by step'], ['agents', 'Agent by agent']].map(([m, l]) => (
            <button key={m} role="tab" type="button" aria-selected={mode === m} onClick={() => setMode(m)}
              className={cx('rounded px-2.5 py-1 font-medium focus-ring', mode === m ? 'bg-ink text-surface' : 'text-muted hover:text-ink')}>{l}</button>
          ))}
        </div>
        {mode === 'steps' && <label className="ml-auto inline-flex items-center gap-1.5 cursor-pointer text-muted">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} className="accent-primary-700" />Show identical steps too</label>}
      </div>

      {mode === 'steps' && (
        <ol className="mt-3 space-y-1.5">
          {steps.map((s) => {
            const n = data.steps.indexOf(s) + 1
            return (
              <li key={s.key} className="grid gap-1.5 sm:grid-cols-[170px_minmax(0,1fr)_minmax(0,1fr)]">
                <span className="pt-1.5 text-[12px] font-medium text-muted">
                  <span className="mr-1 tabular-nums text-slate-400">{n}.</span>
                  {s.key === data.first_divergence && <Flag size={12} className="mr-1 inline text-danger-600" aria-hidden />}{stepName(s)}
                </span>
                {[s.a, s.b].map((x, i) => (
                  <div key={i} className={cx('rounded-md border px-2.5 py-1.5 text-[12px]', STATE_STYLE[s.state])}>
                    {x ? <><p className="font-medium text-ink">{x.signature}</p><p className="mt-0.5 line-clamp-2 text-muted">{x.reason}</p></> : <p className="italic text-muted">Step did not run</p>}
                  </div>
                ))}
              </li>
            )
          })}
          {!steps.length && <li className="text-[13px] text-muted">Every step made the same decision in both runs.</li>}
        </ol>
      )}

      {mode === 'agents' && (
        <ol className="mt-3 space-y-1.5">
          {(data.agents || []).map((g) => (
            <li key={g.agent} className="grid gap-1.5 sm:grid-cols-[170px_minmax(0,1fr)_minmax(0,1fr)]">
              <div className="pt-1.5 text-[12px]">
                <p className="font-medium text-ink">{agentName(g.agent, g.name)}</p>
                <p className="text-muted">{g.state === 'same' ? 'same final finding' : g.state === 'different' ? 'final finding changed' : 'ran in one only'}
                  {g.confidence_delta ? `, conf. ${g.confidence_delta > 0 ? '+' : ''}${Math.round(g.confidence_delta * 100)} pts` : ''}</p>
                {g.changed_steps.length > 0 && <p className="text-[11px] text-muted">changed at {plural(g.changed_steps.length, 'step')}</p>}
              </div>
              {[g.a, g.b].map((x, i) => (
                <div key={i} className={cx('rounded-md border px-2.5 py-1.5 text-[12px]', g.state === 'same' ? 'border-line' : 'border-warning-500 bg-warning-50/60')}>
                  {x ? <>
                    <div className="flex items-center justify-between gap-2"><AnswerChip answer={x.finding} color={colorOf(x.finding)} /><span className="tabular-nums text-muted">{pct(x.confidence)}{x.pass_number > 1 ? `, pass ${x.pass_number}` : ''}</span></div>
                    {x.n_cited > 0 && <p className="mt-0.5 text-muted">cites {x.n_cited}: {Object.entries(x.cited).map(([l, n]) => `${l} ×${n}`).join(', ')}</p>}
                  </> : <p className="italic text-muted">Agent did not run</p>}
                </div>
              ))}
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

/** Robustness verdict: plain words, the numbers behind it, and what it does not mean. */
const VERDICT_STYLE = {
  stable: 'border-success-100 bg-success-50', sensitive: 'border-warning-100 bg-warning-50',
  fragile: 'border-danger-100 bg-danger-50', incomplete: 'border-line bg-well',
}
const VERDICT_TITLE = {
  stable: (v) => `Stable under ${v.tested} small disturbances`, sensitive: () => 'Same diagnosis, but shaky',
  fragile: () => 'Fragile — small changes give a different diagnosis', incomplete: () => 'Robustness check still running',
}
export function NotesList({ notes }) {
  if (!notes?.length) return null
  const tone = { high: 'text-danger-700', medium: 'text-warning-700', info: 'text-muted' }
  return (
    <ul className="mt-1 space-y-0.5 text-[12px] text-ink">
      {notes.map((n) => <li key={n.id + n.text} className="flex gap-1.5"><AlertTriangle size={12} className={cx('mt-0.5 shrink-0', tone[n.severity] || 'text-muted')} aria-hidden /><span>{n.text}</span></li>)}
    </ul>
  )
}

export function VerdictBanner({ verdict, caveats, compact, notes }) {
  if (!verdict) return null
  const tone = { stable: 'text-success-700', sensitive: 'text-warning-700', fragile: 'text-danger-700', incomplete: 'text-muted' }[verdict.level]
  const autoFlip = verdict.level !== 'incomplete' ? (verdict.auto_approved_flips || []).length : 0
  return (
    <div className={cx('rounded-lg border px-3 py-2', VERDICT_STYLE[autoFlip ? 'fragile' : verdict.level])}>
      <p className={cx('font-semibold', autoFlip ? 'text-danger-700' : tone, compact ? 'text-[12.5px]' : 'text-[13.5px]')}>
        {autoFlip ? `Answer can change — and ${autoFlip === 1 ? 'one change was' : `${autoFlip} changes were`} auto-approved` : VERDICT_TITLE[verdict.level]?.(verdict)}</p>
      <p className="text-[12.5px] leading-snug text-ink">{verdict.text}</p>
      {verdict.level !== 'incomplete' && (
        <p className="mt-1 text-[11.5px] text-muted">
          Tested: each reading ± its typical sensor error, all readings shifted together, and the top cited evidence records left out ({verdict.tested} runs{verdict.failed ? `, ${verdict.failed} failed` : ''}).
          {verdict.confidence_text ? ` ${verdict.confidence_text[0].toUpperCase()}${verdict.confidence_text.slice(1)}.` : verdict.confidence_range && ` Confidence across them: ${pct(verdict.confidence_range[0])}–${pct(verdict.confidence_range[1])}.`}
          {verdict.baseline_margin != null && ` Lead over the runner-up: ${verdict.baseline_margin.toFixed(2)} (score points).`}
        </p>
      )}
      {verdict.nearest_flips?.length > 0 && (
        <p className="mt-1 text-[12px] text-ink"><b>Nearest change of diagnosis</b> (larger changes, ±20–40%, to out-of-range readings): {verdict.nearest_flips.map((f) => `${f.label} → ${f.answer}`).join('; ')}.</p>
      )}
      {verdict.level !== 'incomplete' && <NotesList notes={notes} />}
      {verdict.rederived && <p className="mt-1 text-[11px] text-muted">Verdict re-derived with the current rules; the one recorded when the check finished is kept for audit.</p>}
      {verdict.level !== 'incomplete' && <p className="mt-1 text-[11.5px] text-muted">These are limits of the model and its knowledge base, not equipment limits.</p>}
      {caveats?.length > 0 && (
        <details className="mt-1 text-[11.5px] text-muted"><summary className="cursor-pointer">{caveats.length} caveats</summary>
          <ul className="mt-1 list-disc pl-5">{caveats.map((c) => <li key={c}>{c}</li>)}</ul></details>
      )}
    </div>
  )
}

/** Each stated reading against the knowledge base's normal band. */
export function ReadingsStrip({ sensorView }) {
  const rows = (sensorView || []).filter((s) => s.value != null)
  if (!rows.length) return null
  const fmt = (v) => (v == null ? '—' : Number(v).toLocaleString(undefined, { maximumSignificantDigits: 3 }))
  return (
    <div className="flex flex-wrap gap-1.5" aria-label="Readings against their normal range">
      {rows.map((s) => {
        const out = s.band_low != null && s.band_high != null && (s.value < s.band_low || s.value > s.band_high)
        const unit = (s.unit || '').replace(/^\((.*)\)$/, '$1')
        return (
          <span key={s.sensor} title={`Normal range ${fmt(s.band_low)}–${fmt(s.band_high)} ${unit}${s.status ? ` · ${s.status}` : ''}`}
            className={cx('inline-flex items-baseline gap-1 rounded-md border px-1.5 py-0.5 text-[11.5px]', out ? 'border-warning-500 bg-warning-50 text-ink' : 'border-line bg-surface text-muted')}>
            <span className="font-medium text-ink">{s.label}</span>
            <span className="tabular-nums">{fmt(s.value)}</span>
            {out && <span className="font-semibold text-warning-700">{s.value > s.band_high ? '▲ above' : '▼ below'} {fmt(s.value > s.band_high ? s.band_high : s.band_low)}</span>}
          </span>
        )
      })}
    </div>
  )
}
