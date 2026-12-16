"""Fig. 8: execution lifecycle of one persisted AgentTrace (events and messages of a real run).
Usage: python make_trace_lifecycle.py <analysis_store.db> <trace_id> <out.pdf>"""
import sys, sqlite3, json
import matplotlib; matplotlib.use("Agg")
import matplotlib.pyplot as plt
db, tid, out = sys.argv[1:4]
c = sqlite3.connect(db)
ev = c.execute("select seq, event_type, actor, json_extract(payload_json,'$.stage') from trace_events where trace_id=? order by seq", (tid,)).fetchall()
msgs = c.execute("select seq, message_id, sender, message_type, recipients_json from trace_messages where trace_id=? order by seq", (tid,)).fetchall()
lanes = ["harness", "diagnostic_expert", "pattern_agent", "aggressive_agent", "verification", "ambiguity", "human_review_coordinator"]
names = ["Harness", "Diagnostic Expert", "Pattern Recognition", "Rapid Triage", "Verification", "Ambiguity", "Coordinator"]
stage_of = {}
for s, et, a, st in ev: stage_of[s] = st
# contiguous stage segments
segs = []; cur = None
for s, et, a, st in ev:
    st = st or "init"
    if cur and cur[0] == st: cur[2] = s
    else: cur = [st, s, s]; segs.append(cur)
plt.rcParams.update({"font.family": "Liberation Sans", "font.size": 7, "pdf.fonttype": 42})
fig, ax = plt.subplots(figsize=(7.1, 2.75))
shade = ["#f2f2f2", "#ffffff"]
merged = []
for st, a, b in segs:
    if merged and merged[-1][0] == st: merged[-1][2] = b
    else: merged.append([st, a, b])
for i, (st, a, b) in enumerate(merged):
    ax.axvspan(a - 0.5, b + 0.5, color=shade[i % 2], zorder=0, lw=0)
    if b - a > 25:
        ax.text((a + b) / 2, -0.95, st.replace("_", " "), ha="center", va="center", fontsize=6.3, color="#444444")
y = {l: i for i, l in enumerate(lanes)}
marker = {"MESSAGE_SENT": None, "MESSAGE_RECEIVED": ("|", "#9aa5b1", 5), "LLM_CALL_COMPLETED": ("D", "#f47230", 3.2),
          "AGENT_STARTED": ("o", "#191919", 2.2)}
for s, et, a, st in ev:
    if a not in y: continue
    m = marker.get(et, ("s", "#00b894", 3) if et in ("SCORES_ADJUSTED", "CONFIDENCE_RECALCULATED", "REVIEW_GATE_PASSED",
                                                      "HUMAN_REVIEW_TRIGGERED", "CLAIM_VALIDATED", "JOINT_FINDING_REACHED") else ("o", "#bbbbbb", 1.4))
    if m is None: continue
    ax.plot(s, y[a], marker=m[0], color=m[1], ms=m[2], lw=0, zorder=3)
for s, mid, snd, mt, rcp in msgs:
    ax.plot(s, y[snd], marker="o", color="#257de0", ms=4.2, zorder=4)
    if mid in ("M-001", "M-002", "M-006", "M-010", "M-014", "M-015", "M-018", "M-021"):
        ax.annotate(f"{mid} {mt.replace('_', ' ').lower()}", (s, y[snd]), xytext=(2, 4), textcoords="offset points",
                    fontsize=5.4, color="#1b64be", rotation=30)
ax.set_yticks(range(len(lanes)), names); ax.set_ylim(-1.4, len(lanes) - 0.3); ax.invert_yaxis()
ax.set_xlabel("event sequence number (seq), one total order per trace")
for sp in ("top", "right", "left"): ax.spines[sp].set_visible(False)
ax.tick_params(axis="y", length=0)
from matplotlib.lines import Line2D
h = [Line2D([], [], marker="o", color="#257de0", lw=0, ms=4, label="message sent"),
     Line2D([], [], marker="|", color="#9aa5b1", lw=0, ms=6, label="message read (delivery)"),
     Line2D([], [], marker="o", color="#191919", lw=0, ms=3, label="agent execution started"),
     Line2D([], [], marker="D", color="#f47230", lw=0, ms=3.5, label="LLM call completed"),
     Line2D([], [], marker="s", color="#00b894", lw=0, ms=3.5, label="score / confidence / gate event")]
ax.legend(handles=h, ncol=5, fontsize=6, loc="upper center", bbox_to_anchor=(0.5, 1.16), frameon=False)
fig.tight_layout(); fig.savefig(out); print(len(ev), "events,", len(msgs), "messages")
