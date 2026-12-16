"""Regenerate the data charts of the paper from the repository's own files.
Usage: python make_charts.py <repo_root> <out_dir> [<reproduction_dir>]"""
import json, sys, sqlite3, collections
from pathlib import Path
import pandas as pd, numpy as np
import matplotlib; matplotlib.use("Agg")
import matplotlib.pyplot as plt

REPO = Path(sys.argv[1]); OUT = Path(sys.argv[2]); REPRO = Path(sys.argv[3]) if len(sys.argv) > 3 else None
BE = REPO / "backend"
C1, C2, C3 = "#257de0", "#f47230", "#00b894"   # validated categorical slots 1-3
INK, INK2, GRID = "#191919", "#666666", "#e6e6e6"
plt.rcParams.update({"font.family": "Liberation Sans", "font.size": 8, "axes.edgecolor": INK2, "axes.labelcolor": INK,
                     "xtick.color": INK2, "ytick.color": INK, "axes.spines.top": False, "axes.spines.right": False,
                     "axes.linewidth": 0.6, "xtick.major.width": 0.6, "ytick.major.width": 0, "legend.frameon": False,
                     "pdf.fonttype": 42})

def res(name, d=BE / "evaluation/results"):
    return json.load(open(d / f"{name}.json"))["summary"]

def hbars(ax, labels, series, names, colors, xmax=100, fmt="{:.1f}"):
    n = len(series); h = 0.8 / n; y = np.arange(len(labels))
    for i, (vals, nm, col) in enumerate(zip(series, names, colors)):
        yy = y - 0.4 + h * (i + 0.5)
        ax.barh(yy, vals, height=h - 0.04, color=col, label=nm, zorder=2)
        for v, yv in zip(vals, yy):
            ax.text(v + xmax * 0.01, yv, fmt.format(v), va="center", fontsize=6.5, color=INK)
    ax.set_yticks(y, labels); ax.invert_yaxis(); ax.set_xlim(0, xmax * 1.12)
    ax.xaxis.grid(True, color=GRID, lw=0.6, zorder=0)

# ── Fig 11: headline before/after (committed result files) ──────────────────
b, h = res("baseline"), res("harness_combined")
up = [("Diagnostic accuracy (all 246)", "diagnostic_accuracy"), ("Accuracy, held-out REAL (70)", "accuracy_real_holdout"),
      ("Accuracy, SYNTHETIC scenarios (176)", "accuracy_synthetic"), ("Retrieval hit@5", "retrieval_hit_at5"),
      ("Retrieval precision@5", "retrieval_precision_at5"), ("Evidence grounding", "evidence_grounding")]
down = [("Unsupported numeric claims", "hallucination_rate"), ("Missing-sensor fabrication", "missing_sensor_fabrication_rate"),
        ("Clear cases sent to review", "false_review_rate")]
fig, axs = plt.subplots(2, 1, figsize=(3.45, 3.9), gridspec_kw={"height_ratios": [len(up), len(down)]})
hbars(axs[0], [l for l, _ in up], [[100 * b[k] for _, k in up], [100 * h[k] for _, k in up]],
      ["Baseline (original pipeline)", "Harness (COMBINED)"], [C2, C1])
axs[0].set_title("Higher is better (%)", fontsize=8, loc="left", color=INK)
hbars(axs[1], [l for l, _ in down], [[100 * b[k] for _, k in down], [100 * h[k] for _, k in down]],
      ["Baseline (original pipeline)", "Harness (COMBINED)"], [C2, C1])
axs[1].set_title("Lower is better (%)", fontsize=8, loc="left", color=INK)
axs[1].legend(loc="upper center", bbox_to_anchor=(0.2, -0.3), ncol=1, fontsize=7, handlelength=1)
fig.tight_layout(h_pad=0.6); fig.savefig(OUT / "fig11_benchmark.pdf"); plt.close(fig)

# ── Fig 13: knowledge-base modes ────────────────────────────────────────────
modes = [("baseline", "Baseline"), ("harness_real", "Harness\nREAL KB"), ("harness_synthetic", "Harness\nSYNTHETIC KB"),
         ("harness_combined", "Harness\nCOMBINED KB")]
mets = [("diagnostic_accuracy", "All 246"), ("accuracy_real_holdout", "Held-out REAL"), ("accuracy_synthetic", "SYNTHETIC")]
fig, ax = plt.subplots(figsize=(3.45, 1.9))
x = np.arange(len(modes)); w = 0.26
for i, ((k, nm), col) in enumerate(zip(mets, [C1, C2, C3])):
    v = [100 * res(m)[k] for m, _ in modes]
    ax.bar(x + (i - 1) * w, v, width=w - 0.03, color=col, label=nm, zorder=2)
    for xx, vv in zip(x + (i - 1) * w, v):
        ax.text(xx, vv + 1.5, f"{vv:.0f}", ha="center", fontsize=6, color=INK)
ax.set_xticks(x, [n for _, n in modes], fontsize=6.4); ax.set_ylim(0, 110); ax.set_ylabel("Accuracy (%)")
ax.yaxis.grid(True, color=GRID, lw=0.6, zorder=0); ax.spines["left"].set_visible(False); ax.tick_params(axis="y", length=0)
ax.legend(ncol=3, loc="upper left", fontsize=6.8, bbox_to_anchor=(0, 1.16), handlelength=1)
fig.tight_layout(); fig.savefig(OUT / "fig13_modes.pdf"); plt.close(fig)

# ── Fig 14: per-category accuracy ───────────────────────────────────────────
cats = ["clear_fault", "real_afrb_holdout", "normal_equipment", "missing_temperature", "conflicting_signals",
        "no_historical_match", "ambiguous_failure", "contradictory_sensors", "mixed_symptoms"]
bc, hc = res("baseline")["by_category"], res("harness_combined")["by_category"]
lab = [f"{c.replace('_', ' ')} (n={bc[c]['n']})" for c in cats]
fig, ax = plt.subplots(figsize=(3.45, 2.7))
hbars(ax, lab, [[100 * bc[c]["accuracy"] for c in cats], [100 * hc[c]["accuracy"] for c in cats]],
      ["Baseline", "Harness, COMBINED"], [C2, C1], fmt="{:.0f}")
ax.set_xlabel("Accuracy (%)"); ax.legend(loc="lower center", bbox_to_anchor=(0.35, 1.0), ncol=2, fontsize=7, handlelength=1)
fig.tight_layout(); fig.savefig(OUT / "fig14_categories.pdf"); plt.close(fig)

# ── Fig 15: reproduction of current main (optional) ─────────────────────────
if REPRO:
    runs = [("harness_combined", BE / "evaluation/results", "Committed result file"),
            ("combined", REPRO, "Re-run, current main"), ("combined_nocollab", REPRO, "Re-run, COLLAB_MODE=off"),
            ("combined_nofeedback", REPRO, "Re-run, no feedback loop")]
    mm = [("diagnostic_accuracy", "Accuracy (all)"), ("accuracy_real_holdout", "Held-out REAL"),
          ("retrieval_hit_at5", "Hit@5"), ("accuracy_when_auto_resolved", "Accuracy when\nauto-resolved"),
          ("auto_resolve_rate", "Auto-resolve\nrate"), ("errors_caught_by_review", "Errors caught\nby the gate")]
    fig, ax = plt.subplots(figsize=(7.1, 2.2))
    x = np.arange(len(mm)); w = 0.2
    cols = ["#8c8c8c", C1, C2, C3]
    for i, (n, d, nm) in enumerate(runs):
        s = json.load(open(d / f"{n}.json"))["summary"]
        v = [100 * s[k] for k, _ in mm]
        ax.bar(x + (i - 1.5) * w, v, width=w - 0.025, color=cols[i], label=nm, zorder=2)
        for xx, vv in zip(x + (i - 1.5) * w, v):
            ax.text(xx, vv + 1.2, f"{vv:.1f}", ha="center", fontsize=5.6, color=INK, rotation=90)
    ax.set_xticks(x, [n for _, n in mm]); ax.set_ylim(0, 118); ax.set_ylabel("%")
    ax.yaxis.grid(True, color=GRID, lw=0.6, zorder=0); ax.spines["left"].set_visible(False); ax.tick_params(axis="y", length=0)
    ax.legend(ncol=4, loc="upper center", fontsize=7, bbox_to_anchor=(0.5, 1.2), handlelength=1)
    fig.tight_layout(); fig.savefig(OUT / "fig15_reproduction.pdf"); plt.close(fig)

# ── Fig 12: dataset composition ─────────────────────────────────────────────
def afrb_labels(p):
    d = pd.read_csv(p, usecols=["Option_A", "Option_B", "Option_C", "Option_D", "Correct_Answer"])
    return d.apply(lambda r: r["Option_" + str(r["Correct_Answer"]).strip()], axis=1).value_counts()
real = afrb_labels(BE / "data/afrb_sample.csv")
syn = afrb_labels(BE / "data/synthetic/afrb_synthetic.csv")
labels = sorted(set(real.index) | set(syn.index), key=lambda l: -(real.get(l, 0) + syn.get(l, 0)))
hyd = pd.read_csv(BE / "data/real/hydraulic_rig_cycles.csv")["Failure_Mode"].value_counts()
test = pd.read_csv(BE / "data/synthetic/test_scenarios.csv", keep_default_na=False)
tc = test.groupby(["category", "source_type"]).size()
fig, axs = plt.subplots(1, 3, figsize=(7.1, 2.8), gridspec_kw={"width_ratios": [1.35, 1, 1]})
ax = axs[0]; y = np.arange(len(labels))
ax.barh(y - 0.2, [real.get(l, 0) for l in labels], 0.38, color=C2, label="REAL (AFRB, 50,000)", zorder=2)
ax.barh(y + 0.2, [syn.get(l, 0) for l in labels], 0.38, color=C1, label="SYNTHETIC (6,350)", zorder=2)
ax.set_yticks(y, labels, fontsize=6.6); ax.invert_yaxis(); ax.xaxis.grid(True, color=GRID, lw=0.6, zorder=0)
ax.set_title("(a) AFRB knowledge base by label", fontsize=7.5, loc="left"); ax.legend(fontsize=6.2, loc="upper center", bbox_to_anchor=(0.4, -0.2), ncol=2, handlelength=1)
ax.set_xlabel("records")
ax = axs[1]; y = np.arange(len(hyd))
ax.barh(y, hyd.values, 0.6, color=C3, zorder=2); ax.set_yticks(y, hyd.index, fontsize=6.6); ax.invert_yaxis()
for v, yy in zip(hyd.values, y): ax.text(v + 15, yy, f"{v:,}", va="center", fontsize=6.2)
ax.xaxis.grid(True, color=GRID, lw=0.6, zorder=0); ax.set_xlim(0, hyd.max() * 1.25)
ax.set_title("(b) Hydraulic rig, UCI #447 (2,205)", fontsize=7.5, loc="left"); ax.set_xlabel("load cycles")
ax = axs[2]; order = test["category"].value_counts().index.tolist(); y = np.arange(len(order))
vals = [len(test[test.category == c]) for c in order]
cols = [C2 if (test[test.category == c].source_type == "real").all() else C1 for c in order]
ax.barh(y, vals, 0.6, color=cols, zorder=2); ax.set_yticks(y, [c.replace("_", " ") for c in order], fontsize=6.6); ax.invert_yaxis()
for v, yy in zip(vals, y): ax.text(v + 1.5, yy, str(v), va="center", fontsize=6.2)
ax.xaxis.grid(True, color=GRID, lw=0.6, zorder=0); ax.set_xlim(0, max(vals) * 1.2)
ax.set_title("(c) Test cases (246)", fontsize=7.5, loc="left"); ax.set_xlabel("cases")
from matplotlib.patches import Patch
ax.legend(handles=[Patch(color=C2, label="REAL hold-out"), Patch(color=C1, label="SYNTHETIC scenario")], fontsize=6.2, loc="upper center", bbox_to_anchor=(0.3, -0.2), ncol=1, handlelength=1)
fig.tight_layout(w_pad=0.8); fig.savefig(OUT / "fig12_datasets.pdf"); plt.close(fig)
print("charts written to", OUT)
