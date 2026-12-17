# Research paper — Mission Control for Agentic AI

IEEE-style conference paper documenting the `main` branch of this repository.

| File | What it is |
|---|---|
| `Mission_Control_for_Agentic_AI_Research_Paper.pdf` | compiled paper (two-column IEEE conference format) |
| `main.tex` | LaTeX source of the paper version |
| `Mission_Control_for_Agentic_AI_Project_Report.pdf` | project-report version: single column, title page with both authors, table of contents, no related-work section and no references |
| `report.tex` | LaTeX source of the report version (no BibTeX step needed) |
| `references.bib` | bibliography (IEEE style via `IEEEtran.bst`) |
| `IEEEtran.cls`, `IEEEtran.bst` | IEEEtran v1.8b class and BibTeX style, unmodified copies from the CTAN package (LPPL) |
| `figures/` | all diagrams and charts used by the paper (vector PDF) |
| `figures/src/*.dot` | Graphviz sources of the architecture / workflow diagrams (Figs. 1–7, 9, 10) |
| `figures/scripts/make_charts.py` | regenerates the data charts (Figs. 11–15) from the repository's data and result files |
| `figures/scripts/make_trace_lifecycle.py` | regenerates Fig. 8 from a persisted AgentTrace in the SQLite store |
| `screenshots/` | real screenshots of the five application pages |

## Compile the paper

Requires a TeX distribution with `pdflatex` and `bibtex` (TeX Live or MiKTeX). From this folder:

```bash
pdflatex main.tex
bibtex main
pdflatex main.tex
pdflatex main.tex
```

The output is `main.pdf`; it is distributed as `Mission_Control_for_Agentic_AI_Research_Paper.pdf`.

Report version: run `pdflatex report.tex` three times (for the table of contents and cross-references).
Packages used: `cite, amsmath, amssymb, graphicx, booktabs, multirow, array, algorithm, algpseudocode,
xcolor, url, hyperref, balance, hyphenat` (all in standard TeX Live).

## Regenerate the figures

Diagrams (Graphviz ≥ 2.43, font "Liberation Sans"):

```bash
cd figures/src
for f in *.dot; do dot -Tpdf "$f" -o "../${f%.dot}.pdf"; done
neato -Tpdf fig03_agents.dot -o ../fig03_agents.pdf      # fixed-position layout
```

Charts (Python 3 with `pandas`, `numpy`, `matplotlib`):

```bash
cd figures/scripts
# <repo> = repository root; optional third argument = folder with re-run benchmark JSON files
python make_charts.py ../../.. .. [<rerun_dir>]
python make_trace_lifecycle.py ../../../backend/data/analysis_store.db TR-20261215153256-f4e7dfd1 ../fig08_trace_lifecycle.pdf
```

`fig15_reproduction.pdf` needs the re-run files. To produce them, run from `backend/`
(no LLM key, so both systems use their deterministic paths):

```bash
export HARNESS_USE_LLM=false OPENAI_API_KEY=
python evaluation/benchmark.py --system harness --data-mode combined --out <rerun_dir>/combined.json
python evaluation/benchmark.py --system harness --data-mode real      --out <rerun_dir>/real.json
python evaluation/benchmark.py --system harness --data-mode synthetic --out <rerun_dir>/synthetic.json
COLLAB_MODE=off        python evaluation/benchmark.py --system harness --data-mode combined --out <rerun_dir>/combined_nocollab.json
MAX_FEEDBACK_ROUNDS=0  python evaluation/benchmark.py --system harness --data-mode combined --out <rerun_dir>/combined_nofeedback.json
```

Set `AGENT_TRACE_DB_PATH` / `ANALYSIS_DB_PATH` to a scratch file if you do not want benchmark traces added
to `data/analysis_store.db`.

## Screenshots

The screenshots were captured with a headless Chromium (Playwright, 1440×1000 viewport, 2× scale) from the
application built from `main`, with the backend reading a copy of the committed `analysis_store.db`:

1. `01_overview.png` — `/`
2. `02_dashboard.png` — `/dashboard` after the "Clear fault" example query
3. `03_chat.png` — `/chat`, same query
4. `04_traces.png` — `/traces/TR-20261215153256-f4e7dfd1` (a stored GPT-4o trace)
5. `05_analysis.png` — `/analysis`

The capture environment had no LLM key and could not download the MiniLM model, so the live query in
screenshots 2–3 ran in deterministic mode with the semantic retrieval pass skipped; the trace in screenshot 4
is a stored LLM run. To recapture on your machine, start the backend and frontend as in the main README,
open each page, and replace the files.

## Provenance of the numbers in the paper

* Headline benchmark numbers: `backend/evaluation/results/*.json` (committed with the first commit).
* Re-run numbers: our own runs of commit `aac0ef3` described in the dataset/methodology section.
* AgentTrace statistics: the 73 traces in the committed `backend/data/analysis_store.db`.
* Test count: `python -m pytest tests -q` → 81 passed.
