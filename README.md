# ChartCode

**ChartCode** is an interactive **Code Intelligence, Live Execution Tracer & Static Analysis Studio**. Write code in Python, JavaScript, Java, or C++ and watch it transform live into an auto-laid-out Control-Flow Graph (CFG) or File Call Graph, complete with restricted Python step-by-step playback, execution heatmaps, compiler-level static analysis, visual snapshot diffs, shareable permalinks, GitHub import, and an Apple-inspired Dark & Light Mode IDE interface.

---

## Architecture

```mermaid
flowchart LR
    subgraph Frontend ["Frontend (React + TypeScript + Vite)"]
        Monaco["Monaco Editor\n(Cascadia Code + Markers + Cursor Sync)"]
        Palette["Command Palette\n(Ctrl+K) + Share / GitHub"]
        Flow["React Flow + Dagre\n(TB / LR + Heatmap + Diff)"]
        Drawer["Bottom Drawer\n(Cascadia Mono: Locals · Stdout · Diagnostics)"]
        Status["IDE Status Bar\n(Ln/Col · Language · Parse · CC)"]
    end

    subgraph Backend ["Backend (FastAPI)"]
        Parse["POST /api/parse\n(max 50KB)"]
        Trace["POST /api/trace\n(max 50KB)"]
        TS["Tree-sitter AST\nPy · JS · Java · C++"]
        CFG["CFG Builder & Call Graph\n+ Static Analyzer (A-F)"]
        Sandbox["Restricted Subprocess Tracer\npython -I -S · sys.settrace\n2s timeout · 500 steps · RLIMIT (POSIX)"]
    end

    Monaco -- "250ms debounce + AbortController" --> Parse
    Parse --> TS --> CFG --> Flow
    CFG --> Drawer
    CFG --> Monaco
    Palette --> Flow
    Drawer -- "Run & Trace (Python)" --> Trace --> Sandbox --> Flow
    Sandbox --> Drawer
```

---

## Project Structure

```text
ChartCode/
├── .github/workflows/ci.yml        # GitHub Actions CI (pytest + vitest + vite build)
├── .gitignore
├── docker-compose.yml              # Full-stack Docker Compose setup
├── README.md
├── backend/
│   ├── Dockerfile                  # Python 3.12-slim FastAPI image
│   ├── main.py                     # FastAPI app, CORS (ALLOWED_ORIGINS), 50KB limit, APIs
│   ├── schemas.py                  # Pydantic schemas for Parse & Trace APIs
│   ├── executor.py                 # Restricted subprocess Python tracer (sys.settrace)
│   ├── requirements.txt
│   ├── parsers/
│   │   ├── __init__.py             # Unified CFG / Call Graph dispatcher
│   │   ├── cfg_builder.py          # Shared CFG builder, nesting & cognitive complexity
│   │   ├── analyzer.py             # Dead code, infinite loops, Maintainability Grade (A-F)
│   │   ├── callgraph.py            # File-level Call Graph builder (recursion detection)
│   │   ├── python_parser.py
│   │   ├── javascript_parser.py
│   │   ├── java_parser.py
│   │   └── cpp_parser.py
│   └── tests/
│       ├── test_parsers.py         # CFG, static analysis, call graphs (all 4 languages)
│       └── test_executor.py        # Tracer, AST filter bypasses, classes, step limits & 413 limits
└── frontend/
    ├── Dockerfile                  # Multi-stage Node 22 + Nginx reverse proxy
    ├── nginx.conf                  # Serves SPA & proxies /api to backend:8000
    ├── index.html                  # Cascadia Code / Mono fonts & pre-paint theme script
    ├── package.json
    ├── vite.config.ts
    └── src/
        ├── App.tsx                 # Studio orchestrator (theme, sync, trace, diff, palette)
        ├── index.css               # Apple Dark/Light tokens, IDE geometry, scrollbars, skeletons
        ├── vite-env.d.ts
        ├── types/chart.ts
        ├── data/examples.ts        # Binary Search, FizzBuzz, Factorial (4 languages)
        ├── services/api.ts         # VITE_API_BASE_URL + parseCode / traceCode clients
        ├── utils/
        │   ├── layout.ts           # Dagre TB/LR layout, theme-aware edges, heatmaps & diff
        │   ├── diff.ts             # Visual CFG snapshot diff engine + metrics deltas
        │   ├── permalink.ts        # lz-string #share= hash & GitHub blob->raw converter
        │   ├── export.ts           # Theme-matched PNG, SVG & Mermaid.js exports
        │   └── __tests__/v2.test.ts # Vitest unit tests
        └── components/
            ├── TopBar.tsx          # Lean 42px chrome, CFG/Calls, TB/LR, Trace, Pin/Diff, Theme, Exports
            ├── StatusBar.tsx       # 26px bottom IDE bar (Synced, View, Ln/Col, Lang, Parse, CC, Nodes)
            ├── CodeEditor.tsx      # Monaco (chartcode-dark/light), Function picker, markers, skeleton
            ├── FlowchartCanvas.tsx # React Flow canvas, 2px progress hairline, Diff banner, skeleton
            ├── TraceControls.tsx   # Entry call bar, Play/Pause/Step/Scrub, Speed, Heatmap
            ├── VariableInspector.tsx # Collapsible Console/Locals & Diagnostics (A-F) drawer
            ├── CommandPalette.tsx  # Ctrl+K / Cmd+K quick launcher
            ├── GitHubImportModal.tsx # Fetch public GitHub files with language auto-detect
            ├── Toast.tsx
            └── nodes/              # Start/End, Process, Decision, Loop, Call, Return, Function
```

---

## Features & Updates

### Phase 1: Restricted Live Execution Tracer & Heatmap
- **Restricted Python Tracer (`POST /api/trace`):** Runs in a `python -I -S` subprocess with a stripped environment (`SYSTEMROOT` only on Windows), temp working directory, **2.0s hard timeout**, **500-step limit** (terminating via `os._exit(0)` so `except:` cannot swallow it), POSIX resource limits (`256 MB` memory, `3s` CPU, `0` file size; Linux/macOS only), public-only module namespace views, and AST checks blocking unsafe imports, private/frame attributes, `ast.MatchClass` reads, and dangerous builtins while supporting `class` definitions, `super`, `bin`, `dataclasses`, and `enum`.
- **Security Note:** The AST filter is **defense in depth, not a hardened security boundary** (for example, string format expressions like `"{0.__class__}".format(1)` are not visible to the AST filter). Do **not** expose `POST /api/trace` to untrusted public traffic without OS-level container isolation (no network, read-only rootfs, non-root, memory/PID limits) or moving execution client-side with Pyodide.
- **Animated Playback:** `Play`, `Pause`, `Step Back`, `Step Forward`, `Reset`, speed selector (`0.5x`, `1x`, `2x`), timeline scrubber, and optional entry-call input (e.g., `binary_search([1, 3, 5, 7, 9], 7)`).
- **Execution Heatmap:** Color-codes nodes by hit frequency (info blue -> warning amber -> error red) with `xN` execution count badges.
- **Console & Locals Drawer:** Displays local variables at the current step (highlighting changed values since the previous step), return value, captured `stdout`, and runtime/timeout errors.

### Phase 2: Static Analysis & File Call Graph
- **Unreachable / Dead Code Detection:** BFS from `Start` flags unvisited statements (e.g. code after `return`, `break`, or `continue`) as `DEAD` nodes with warning squiggles.
- **Infinite Loop Detection:** Flags loops (`while True`, `for (;;)`) with no reachable exit to `End` as `INF` errors while avoiding false positives when `break`/`return` exits exist.
- **Complexity & Maintainability Audit:** Computes **Cyclomatic Complexity**, **Cognitive Complexity**, **Max Nesting Depth**, and **Maintainability Grade (`A`-`F`)**.
- **Diagnostics Integration:** Displays inline Monaco squiggle markers (`setModelMarkers`) and a **Diagnostics** drawer tab with clickable warnings jumping to both code and flowchart nodes.
- **Multi-Function Selector & Call Graph Mode:** Switch between functions in a file via the editor toolbar dropdown (stale function names cleanly fall back to the first detected function), or toggle **CFG / Calls** to visualize function-to-function call edges and recursive self-loops across Python, JavaScript, Java, and C++.

### Phase 3: Visual Diff, Bidirectional Sync & Studio UX
- **Snapshot Diff Mode:** Click **Pin** to save a baseline CFG and metrics, edit your code, then toggle **Diff** to highlight `+ADD`, `~MOD`, and `-REM` nodes alongside a live **DIFF** Metrics Delta Banner (`CC`, `Nodes`, `Grade`).
- **True Bidirectional Sync:** Click a flowchart node to highlight/scroll Monaco, or move your cursor in Monaco to highlight and smoothly pan to the narrowest matching node (with loop prevention).
- **Layout Direction Toggle:** Switch live between `TB` (Top to Bottom) and `LR` (Left to Right) Dagre layouts.
- **Command Palette (`Ctrl+K` / `Cmd+K`):** Jump to any node, switch languages, load examples, toggle theme/heatmap/diff/direction/call graph, run traces, or export.
- **Shareable Permalinks & GitHub Import:** Compress `{ language, code }` into `#share=<lz-string>` URLs or import any public `github.com/.../blob/...` / `raw.githubusercontent.com` file with language auto-detection.

### Phase 4: Hardening, Docker & CI
- **Environment Config:** `ALLOWED_ORIGINS` (backend CORS) and `VITE_API_BASE_URL` (frontend API base URL).
- **Payload Size Guardrails:** Enforces a `50 KB` maximum code payload across `/api/parse` and `/api/trace` (returning HTTP `413`).
- **Containerization:** Multi-stage Nginx frontend build + Python 3.12-slim backend orchestrated via `docker-compose.yml`.
- **CI Workflow:** `.github/workflows/ci.yml` runs backend `pytest -v`, frontend `npm test` (Vitest), and `npm run build` on every push and PR.

### UI Redesign: Apple-Neutral IDE Theme System (Dark & Light Mode)
- **Full Dual Theme (`data-theme="dark"` / `data-theme="light"`):** CSS custom-property tokens persisted in `localStorage` (`chartcode-theme`, defaulting to Dark Mode) with a pre-paint initialization script in `frontend/index.html` and a Sun/Moon toggle in the top bar.
  - **Dark Mode (Apple Deep Neutrals):** `#161617` chrome, `#18181a` editor/canvas, `#1d1d1f` panels, `#272729`/`#2f2f32` hover/active, `#333336`/`#424245` hairlines, `#f5f5f7`/`#86868b`/`#6e6e73` text, `#2997ff` accent.
  - **Light Mode (Apple Crisp Daylight):** `#f5f5f7` chrome, `#fafafc` editor/canvas, `#ffffff` panels, `#ececf0`/`#e8e8ed` hover/active, `#dfdfe4`/`#d2d2d7` hairlines, `#1d1d1f`/`#6e6e73`/`#86868b` text, `#0071e3` accent.
  - **Semantic Accents:** Tuned for both themes: Start/Success/Active Trace (`#008009` light / `#00d959` dark), Decision/Warning (`#f56300` light / `#ff9500` dark), Loop/Info (`#0071e3` light / `#2997ff` dark), Return/Call (`#ac39ff`), End/Error (`#e30000` light / `#ff3333` dark).
- **Complete Theme Sync:** Updates Monaco (`chartcode-dark` / `chartcode-light`), React Flow dot grid, MiniMap, edge strokes/labels, all custom node components, Console/Locals & Diagnostics drawers, Command Palette, GitHub Import modal, Toasts, and PNG/SVG export backgrounds.
- **Sharp IDE Geometry:** `4px` (`--radius-1`) controls/badges, `6px` (`--radius-2`) panels/nodes/dropdowns, `10px` (`--radius-3`) modals/palette, `999px` Start/End pills only, `1px` hairline borders, `42px` top bar, `26px` bottom IDE status bar (`Ln X, Col Y`, language, parse time, complexity, nodes with `tabular-nums`), and thin theme-aware scrollbars.
- **VS Code & CMD Typography:** Loads `Cascadia Code` and `Cascadia Mono` with `crossorigin="anonymous"` so image exports stay warning-free.
  - UI & Chrome: `SF Pro Text`, `SF Pro Display`, system sans stack.
  - Editor & Node Labels: `Cascadia Code` (ligatures enabled in Monaco).
  - Console, Trace Output, Diagnostics & Status Bar: `Cascadia Mono` (`font-variant-ligatures: none`).
- **Motion & Loading Polish:** `150ms cubic-bezier(0.2, 0, 0, 1)` transitions (respecting `prefers-reduced-motion: reduce`), instant drag resizing, skeleton placeholders for Monaco and initial canvas load, a `2px` indeterminate progress hairline during `/api/parse` and `/api/trace`, and spinner/checkmark feedback on PNG, SVG, Mermaid, Share, and Run Trace buttons.
- **Terse Technical Copy:** Zero em-dash characters across `frontend/src/`, `frontend/index.html`, and `README.md`.

---

## Quick Start

### Option A: Local Development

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

### Option B: Docker Compose

```bash
docker compose up --build
```
- Frontend studio: `http://localhost:8080`
- Backend API: `http://localhost:8000/api/health`

### Running Tests

```powershell
# Backend (27 tests)
cd backend
.\.venv\Scripts\pytest -v

# Frontend (7 Vitest unit tests + production build)
cd frontend
npm test
npm run build
```

---

## Environment Variables

| Service | Variable | Default | Purpose |
| :--- | :--- | :--- | :--- |
| Backend | `ALLOWED_ORIGINS` | `localhost:5173, 127.0.0.1:5173, localhost:4173, 127.0.0.1:4173` | Comma-separated CORS origins |
| Frontend | `VITE_API_BASE_URL` | `""` (same-origin `/api` proxy) | Base URL for backend API requests |

---

## Verification Summary

- **Backend `pytest -v`:** 44/44 passed, covering CFG parsing across Python, JavaScript, Java, and C++, graceful syntax errors, unreachable code, infinite loop detection, cognitive complexity, maintainability grades, multi-function selection (including stale function fallback), call graphs, Python execution tracing, `class`/`super`/`dataclass`/`enum`/`bin` support, AST filter bypass rejections, bare-`except:` step-limit enforcement, and 50 KB payload limits (`HTTP 413`).
- **Frontend `npm test` (Vitest):** 7/7 passed (`33ms`), covering Dagre `TB`/`LR` layouts, heatmap ratios, snapshot diff engine, `lz-string` permalink encode/decode, and GitHub URL conversion/language detection.
- **Frontend `npm run build`:** Passed (`tsc -b && vite build`, `3.92s`, zero TypeScript or CSS errors).
- **Live Browser QA (`http://127.0.0.1:5173`, `1440x900`):** Verified both **Dark Mode** and **Light Mode** persistence across reload, `42px` top bar, `26px` status bar, `Cascadia Code` ligatures & `Cascadia Mono` alignment, Trace playback + Heatmap + Console/Locals drawer, Diagnostics squiggles & `DEAD` node, Call Graph with `REC` self-loop, Snapshot Diff delta banner, Command Palette (`Ctrl+K`), `#share=` permalink, PNG exports in both themes (`chartcode-python-dark.png`, `chartcode-python-light.png`), zero rendered em-dashes, **0 console errors**, and **0 failed HTTP requests**.
