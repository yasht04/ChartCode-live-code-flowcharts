# ChartCode

**ChartCode** is an interactive **Code Intelligence, Client-Side Execution Tracer, Branch Coverage & Static Analysis Studio**. Write code in Python, JavaScript, Java, or C++ and watch it transform live into an auto-laid-out Control-Flow Graph (CFG) or File Call Graph, complete with a **Pyodide Web Worker** Python tracer, execution heatmaps, **Branch Coverage + Auto-Cover**, compiler-level static analysis, a **ChartCode PR Bot** (CLI + reusable GitHub Action), visual snapshot diffs, shareable permalinks, GitHub import, and an Apple-inspired Dark & Light Mode IDE interface.

---

## Architecture

```mermaid
flowchart LR
    subgraph Browser ["Browser (React + TypeScript + Vite)"]
        Monaco["Monaco Editor\n(Cascadia Code + Markers + Cursor Sync)"]
        Flow["React Flow + Dagre\n(TB/LR + Heatmap + Coverage + Diff)"]
        Drawer["Bottom Drawer\n(Cascadia Mono: Locals · Stdout · Diagnostics)"]
        Worker["Pyodide Web Worker\n(WASM Python · 500-step flag · 2.5s timeout\nTracer + Coverage Auto-Cover)"]
    end

    subgraph Backend ["Read-Only Backend (FastAPI)"]
        Parse["POST /api/parse\n(max 50KB, no code execution)"]
        TS["Tree-sitter AST\nPy · JS · Java · C++"]
        CFG["CFG Builder & Call Graph\n+ Static Analyzer (A-F)"]
    end

    subgraph CI ["ChartCode PR Bot (GitHub Action)"]
        CLI["backend/cli.py\n(pr-diff / analyze)"]
        PR["PR Comment / Step Summary\n(Mermaid + Complexity Deltas)"]
    end

    Monaco -- "250ms debounce + AbortController" --> Parse
    Parse --> TS --> CFG --> Flow
    CFG --> Drawer
    CFG --> Monaco
    Drawer -- "Run / Coverage / Auto-Cover" --> Worker
    Worker --> Flow
    Worker --> Drawer
    CLI --> TS
    CLI --> PR
```

---

## Key Features (V3)

### 1. Client-Side Pyodide Web Worker Tracer
- **Read-Only Backend:** `POST /api/trace` and all server-side `exec` paths have been removed completely. The FastAPI backend only performs read-only Tree-sitter AST parsing and static analysis (`GET /api/health`, `POST /api/parse`).
- **Lazy-Loaded Pyodide Worker:** Loads Pyodide (`v0.27.5`) from the official CDN inside a dedicated ES module Web Worker only when a user runs a trace or coverage check. Shows `Loading Python runtime...` -> `Pyodide ready` in the bottom status bar.
- **Guardrails:** Enforces a `500`-step limit inside Python via a persistent `limit_hit` flag (no `os._exit`; bare `except:` cannot hide truncation), public-only module namespace views, class/`super`/`bin`/`dataclass`/`enum` support, and a `2500ms` main-thread timeout that starts only after Pyodide finishes loading (terminating hung workers and preloading a fresh one automatically).
- **Permalink Safety:** Code loaded from `#share=` permalinks is never auto-executed.

### 2. Branch Coverage Visualization & Auto-Cover
- **Coverage Panel (`Python`):** Manage a list of test calls (pre-populated with starter calls for `Binary Search`, `FizzBuzz`, and `Factorial` so at least one branch starts uncovered).
- **Live Canvas Coloring:** Covered branch edges render solid green (`#008009` light / `#00d959` dark); uncovered branch edges render dashed red (`#e30000` light / `#ff3333` dark). Click any missed branch (`Line X: condition -> False branch never taken`) to jump to both the node and editor line.
- **Auto-Cover Missed Branches:** Generates candidate literal calls from AST constants and mutations of existing arguments inside Pyodide, validates every candidate via `ast.parse` + `ast.literal_eval` (accepting only single calls to the target function with literal args), caps runs at `40` candidates / `2500ms`, and keeps only error-free calls that hit new branches. Copy accurately reports branch coverage gains without claiming return-value correctness.

### 3. ChartCode PR Bot (CLI + Reusable GitHub Action)
- **CLI (`backend/cli.py`):**
  - `python -m cli pr-diff --base <ref> --head <ref> --output report.md [--fail-on-unreachable]`
  - `python -m cli analyze --files <path1> <path2> --output report.md [--fail-on-unreachable]`
  - Runs `git` in the caller's working directory across `.py`, `.js`, `.java`, and `.cpp` files, tracking added, deleted, modified, and renamed files and functions.
  - Outputs a `<!-- chartcode-pr-bot -->` Markdown report with Cyclomatic Complexity deltas, Maintainability Grade changes, new `UNREACHABLE_CODE`/`INFINITE_LOOP` diagnostics, and collapsible Mermaid.js (`flowchart TD`) blocks, truncated safely under GitHub's `65,536` character comment limit.
- **Reusable Action (`action.yml`):** Composite GitHub Action referencing `${{ github.action_path }}` so external repos can call it directly.
- **Workflow (`.github/workflows/chartcode-pr-bot.yml`):** Uses `pull_request` (never `pull_request_target`), `fetch-depth: 0`, updates existing `<!-- chartcode-pr-bot -->` comments instead of duplicating, and writes to `$GITHUB_STEP_SUMMARY` on fork PRs.

### 4. Apple-Neutral Dark & Light IDE
- Dual theme (`data-theme="dark"` / `data-theme="light"`) persisted in `localStorage` with pre-paint initialization and a top-bar Sun/Moon toggle.
- Sharp IDE geometry (`4px`/`6px`/`10px`/`999px` Start/End pills), `1px` hairlines, `42px` top bar, `26px` bottom status bar (`Ln/Col`, language, parse time, complexity, nodes, Pyodide status).
- Typography: `SF Pro` / system UI for chrome, `Cascadia Code` (ligatures on) for Monaco and flowchart node labels, `Cascadia Mono` (ligatures off) for console, trace locals, diagnostics, and status bar.
- Full suite of studio tools: `CFG / Calls` switcher, `TB / LR` Dagre direction toggle, two-way cursor/node sync, `Pin / Diff` visual snapshot comparison, `Ctrl+K` Command Palette, `#share=` permalinks, GitHub URL import, and theme-matched PNG/SVG/Mermaid exports.

---

## Project Structure

```text
ChartCode/
├── action.yml                      # Reusable composite GitHub Action
├── render.yaml                     # Render backend deployment config
├── docker-compose.yml              # Full-stack Docker Compose setup
├── .github/workflows/
│   ├── ci.yml                      # pytest + vitest + vite build CI
│   └── chartcode-pr-bot.yml        # Automated PR analysis workflow
├── scripts/
│   └── benchmark_coverage.py       # Repeatable before/after Auto-Cover benchmark
├── backend/
│   ├── .env.example                # ALLOWED_ORIGINS
│   ├── Dockerfile
│   ├── main.py                     # Read-only FastAPI app (/api/health, /api/parse)
│   ├── schemas.py
│   ├── cli.py                      # ChartCode PR Bot CLI (pr-diff & analyze)
│   ├── requirements.txt
│   ├── parsers/                    # Tree-sitter CFG, Call Graph & static analyzer
│   └── tests/
│       ├── test_parsers.py         # CFG, static analysis, call graphs & API guards
│       ├── test_cli.py             # PR Bot CLI, renames, truncation & exit codes
│       └── test_autocover.py       # Literal validation & preset coverage gains
└── frontend/
    ├── .env.example                # VITE_API_BASE_URL
    ├── vercel.json                 # SPA fallback rewrites
    ├── Dockerfile
    ├── nginx.conf
    ├── index.html
    └── src/
        ├── App.tsx
        ├── index.css
        ├── data/examples.ts        # Presets + starter coverage calls
        ├── services/
        │   ├── api.ts              # Read-only /api/parse client
        │   └── pyodideTracer.ts    # Worker manager (post-ready 2.5s timeout + preload)
        ├── workers/
        │   ├── pyodideTracer.worker.ts
        │   ├── pythonTracerScript.ts
        │   └── pythonAutoCoverScript.ts
        ├── utils/
        │   ├── layout.ts           # Dagre TB/LR, heatmaps, diff & coverage edges
        │   ├── coverage.ts         # Deterministic CFG branch coverage engine
        │   ├── diff.ts
        │   ├── permalink.ts
        │   └── export.ts
        └── components/
            ├── TopBar.tsx
            ├── StatusBar.tsx
            ├── CodeEditor.tsx
            ├── FlowchartCanvas.tsx
            ├── TraceControls.tsx
            ├── CoveragePanel.tsx
            ├── VariableInspector.tsx
            ├── CommandPalette.tsx
            ├── GitHubImportModal.tsx
            └── nodes/
```

---

## Quick Start & Deployment

### Local Development

**Backend (`backend/`):**
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\activate      # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

**Frontend (`frontend/`):**
```powershell
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173`.

### Running Tests & Benchmark

```powershell
# Backend tests (pytest)
cd backend
.\.venv\Scripts\pytest -v

# Frontend unit tests (Vitest) & production build
cd frontend
npm test
npm run build

# Branch coverage Auto-Cover benchmark
backend\.venv\Scripts\python.exe scripts/benchmark_coverage.py
```

### Deploying to Render (Backend) & Vercel (Frontend)
1. **Backend (Render):** Connect the repo to Render using [render.yaml](render.yaml). Set `ALLOWED_ORIGINS` (see `backend/.env.example`) to your deployed Vercel origin (e.g., `https://your-app.vercel.app`).
2. **Frontend (Vercel):** Import the repo with Root Directory set to `frontend/`. `frontend/vercel.json` handles SPA rewrites. Set `VITE_API_BASE_URL` (see `frontend/.env.example`) to your Render backend URL.

### Using the PR Bot in Another Repo

```yaml
name: ChartCode PR Bot
on:
  pull_request:
    types: [opened, synchronize, reopened]
permissions:
  contents: read
  pull-requests: write
jobs:
  chartcode:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: yasht04/ChartCode-live-code-flowcharts@main
        with:
          base: ${{ github.event.pull_request.base.sha }}
          head: ${{ github.event.pull_request.head.sha }}
          output: chartcode-report.md
```

---

## Measured Auto-Cover Benchmark

Output from `backend\.venv\Scripts\python.exe scripts/benchmark_coverage.py`:

| Program | Starter Call | Before | After | Added Inputs | Candidates Tested |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Binary Search | `binary_search([1, 3, 5, 7, 9], 7)` | 67% (4/6) | 100% (6/6) | +2 | 3 |
| FizzBuzz | `fizz_buzz(3)` | 75% (6/8) | 100% (8/8) | +2 | 10 |
| Factorial | `factorial(5)` | 67% (4/6) | 100% (6/6) | +2 | 2 |

---

## Verification Summary

- **Backend `pytest -v`:** 41 passed (1 Starlette deprecation warning, `4.11s`), covering CFG parsing across Python, JavaScript, Java, and C++, static analysis, call graphs, `POST /api/trace` removal (`404`), `50 KB` payload limit (`413`), ChartCode PR Bot CLI (`pr-diff`, `analyze`, renames, truncation, `--fail-on-unreachable`), literal-argument validation, and Auto-Cover across all 3 Python presets.
- **Frontend `npm test` (Vitest):** 13 passed across 3 test files (`702ms`), covering Dagre `TB`/`LR` layout, snapshot diff engine, permalinks, GitHub URL conversion, Pyodide post-ready `2500ms` timeout + worker terminate/preload, `limit_hit` flag (no `os._exit`), and branch coverage (`if` without `else`, loops, one-line conditionals).
- **Frontend `npm run build`:** Passed (`tsc -b && vite build`, `4.34s`), emitting standalone worker bundle `dist/assets/pyodideTracer.worker-BcTIbhpM.js` (`27.35 kB`).
- **Live Browser QA (`http://127.0.0.1:5173`, `1440x900`):** Verified lazy Pyodide loading (`Loading Python runtime...` -> `Pyodide ready`), `0` calls to `/api/trace`, `#share=` never auto-running, Heatmap `x1`/`x2` badges, Coverage panel (`67% (4/6)` -> `Auto-Cover Missed Branches` -> `100% (6/6)`), Dark/Light Mode edge contrast, `0` rendered em-dashes, `0` console errors, and `0` failed HTTP requests.
- **Live PR Bot Smoke Test (PR #1):** Verified end-to-end on GitHub Actions using a throwaway branch (`test/pr-bot-smoke-check`, closed without merging and deleted).
  - Run 1 (`b0403fd`): `3/3` checks green (`ChartCode CI` + `ChartCode PR Bot`); posted comment `8286164047` with `Complexity: - -> 4`, `Grade: - -> A`, `UNREACHABLE_CODE` warning on line `11`, and Mermaid flowchart.
  - Run 2 (`8adbd57`): `3/3` checks green; updated comment `8286164047` in place (still `1` comment total) with `Complexity: - -> 5`, `Grade: - -> B`, and warning shifted to line `13`.
- **Security Audit:** Verified `0` personal API keys, tokens, private keys, or `.env` files committed in the repository. External browser requests are limited to public unauthenticated assets (Google Fonts, Monaco CDN, Pyodide CDN on trace/coverage run, and user-triggered public `raw.githubusercontent.com` imports).
