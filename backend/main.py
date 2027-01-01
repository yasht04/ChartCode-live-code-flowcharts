import os
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from executor import trace_python_code
from parsers import parse_code_to_cfg
from schemas import ParseRequest, ParseResponse, TraceRequest, TraceResponse

MAX_CODE_BYTES = 50 * 1024  # 50 KB

DEFAULT_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
]

env_origins = os.getenv("ALLOWED_ORIGINS", "").strip()
allowed_origins = (
    [o.strip() for o in env_origins.split(",") if o.strip()]
    if env_origins
    else DEFAULT_ORIGINS
)

app = FastAPI(
    title="ChartCode API",
    description="Live AST-to-CFG, static analysis, call graph, and sandboxed execution tracing API.",
    version="2.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _enforce_size_limit(code: str) -> None:
    if len(code.encode("utf-8")) > MAX_CODE_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"Code payload exceeds maximum allowed size of {MAX_CODE_BYTES // 1024} KB.",
        )


@app.get("/api/health")
def health_check() -> dict[str, str]:
    return {"status": "ok", "service": "chartcode-backend", "version": "2.0.0"}


@app.post("/api/parse", response_model=ParseResponse)
def parse_code(request: ParseRequest) -> ParseResponse:
    _enforce_size_limit(request.code)
    return parse_code_to_cfg(
        request.code,
        request.language,
        function_name=request.functionName,
        view_mode=request.viewMode,
    )


@app.post("/api/trace", response_model=TraceResponse)
def trace_code(request: TraceRequest) -> TraceResponse:
    _enforce_size_limit(request.code)
    return trace_python_code(request.code, entry_call=request.entryCall)
