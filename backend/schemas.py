from typing import Literal, Optional
from pydantic import BaseModel, Field

SupportedLanguage = Literal["python", "javascript", "java", "cpp"]
FlowNodeType = Literal[
    "start",
    "end",
    "process",
    "decision",
    "loop",
    "return",
    "call",
    "function",
]
ViewMode = Literal["cfg", "callgraph"]
DiagnosticSeverity = Literal["error", "warning", "info"]
MaintainabilityGrade = Literal["A", "B", "C", "D", "F"]


class ParseRequest(BaseModel):
    code: str = Field(..., description="Source code to parse into a control-flow graph.")
    language: SupportedLanguage = Field(..., description="Programming language of the source code.")
    functionName: Optional[str] = Field(
        default=None,
        description="Optional function/method name to focus on when multiple functions exist.",
    )
    viewMode: ViewMode = Field(
        default="cfg",
        description="Graph view mode: 'cfg' for control-flow graph or 'callgraph' for file call graph.",
    )


class FlowNode(BaseModel):
    id: str
    type: FlowNodeType
    label: str
    startLine: int
    endLine: int
    isUnreachable: bool = False
    isInfiniteLoop: bool = False
    isRecursive: bool = False


class FlowEdge(BaseModel):
    id: str
    source: str
    target: str
    label: Optional[str] = None


class Diagnostic(BaseModel):
    severity: DiagnosticSeverity
    code: str
    message: str
    startLine: int
    endLine: int
    nodeId: Optional[str] = None


class ParseMetrics(BaseModel):
    cyclomaticComplexity: int
    cognitiveComplexity: int = 0
    maxNestingDepth: int = 0
    maintainabilityGrade: MaintainabilityGrade = "A"
    nodeCount: int
    parseTimeMs: float


class ParseResponse(BaseModel):
    nodes: list[FlowNode]
    edges: list[FlowEdge]
    metrics: ParseMetrics
    hasSyntaxError: bool = False
    errorMessage: Optional[str] = None
    diagnostics: list[Diagnostic] = Field(default_factory=list)
    functions: list[str] = Field(default_factory=list)
    selectedFunction: Optional[str] = None
    viewMode: ViewMode = "cfg"


# --- Phase 1: Execution Tracer schemas ---

class TraceRequest(BaseModel):
    code: str = Field(..., description="Source code to trace.")
    language: Literal["python"] = Field(
        default="python",
        description="Execution language (currently Python sandbox).",
    )
    entryCall: Optional[str] = Field(
        default=None,
        description="Optional entry call expression, e.g. binary_search([1,3,5,7,9], 7).",
    )


class TraceStep(BaseModel):
    stepIndex: int
    line: int
    event: Literal["line", "call", "return"]
    locals: dict[str, str] = Field(default_factory=dict)
    stdoutDelta: Optional[str] = None


class TraceResponse(BaseModel):
    steps: list[TraceStep] = Field(default_factory=list)
    hitCounts: dict[int, int] = Field(default_factory=dict)
    stdout: str = ""
    returnValue: Optional[str] = None
    error: Optional[str] = None
    executionTimeMs: float = 0.0
    truncated: bool = False
