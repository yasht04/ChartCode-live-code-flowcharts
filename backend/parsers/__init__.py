from __future__ import annotations

import time
from typing import Callable, Optional
from tree_sitter import Node

from parsers.analyzer import analyze_cfg
from parsers.callgraph import FunctionInfo, build_call_graph
from parsers.cfg_builder import CFGBuilder, find_syntax_error
from parsers.cpp_parser import parse_cpp
from parsers.java_parser import parse_java
from parsers.javascript_parser import parse_javascript
from parsers.python_parser import parse_python
from schemas import ParseMetrics, ParseResponse, SupportedLanguage, ViewMode

ParserFn = Callable[[str, Optional[str]], tuple[Node, CFGBuilder, list[FunctionInfo], Optional[str]]]

_PARSERS: dict[SupportedLanguage, ParserFn] = {
    "python": parse_python,
    "javascript": parse_javascript,
    "java": parse_java,
    "cpp": parse_cpp,
}


def parse_code_to_cfg(
    code: str,
    language: SupportedLanguage,
    function_name: Optional[str] = None,
    view_mode: ViewMode = "cfg",
) -> ParseResponse:
    """Parse source code into a control-flow graph or file call graph with static analysis."""
    started = time.perf_counter()

    if not code.strip():
        elapsed_ms = (time.perf_counter() - started) * 1000.0
        return ParseResponse(
            nodes=[],
            edges=[],
            metrics=ParseMetrics(
                cyclomaticComplexity=1,
                cognitiveComplexity=0,
                maxNestingDepth=0,
                maintainabilityGrade="A",
                nodeCount=0,
                parseTimeMs=round(elapsed_ms, 2),
            ),
            hasSyntaxError=False,
            errorMessage=None,
            diagnostics=[],
            functions=[],
            selectedFunction=None,
            viewMode=view_mode,
        )

    parser_fn = _PARSERS[language]
    root, cfg, functions, selected_fn = parser_fn(code, function_name)
    error_message = find_syntax_error(root)
    has_error = error_message is not None
    function_names = [f.name for f in functions]

    if view_mode == "callgraph":
        cg_nodes, cg_edges, cg_diags = build_call_graph(functions)
        elapsed_ms = (time.perf_counter() - started) * 1000.0
        return ParseResponse(
            nodes=cg_nodes,
            edges=cg_edges,
            metrics=ParseMetrics(
                cyclomaticComplexity=1 + len(cg_edges),
                cognitiveComplexity=sum(1 for n in cg_nodes if n.isRecursive),
                maxNestingDepth=0,
                maintainabilityGrade="A",
                nodeCount=len(cg_nodes),
                parseTimeMs=round(elapsed_ms, 2),
            ),
            hasSyntaxError=has_error,
            errorMessage=error_message,
            diagnostics=cg_diags,
            functions=function_names,
            selectedFunction=selected_fn,
            viewMode="callgraph",
        )

    diagnostics, grade = analyze_cfg(
        cfg.nodes,
        cfg.edges,
        cyclomatic=cfg.cyclomatic_complexity,
        cognitive=cfg.cognitive_complexity,
        max_nesting=cfg.max_nesting_depth,
    )

    elapsed_ms = (time.perf_counter() - started) * 1000.0
    return ParseResponse(
        nodes=cfg.nodes,
        edges=cfg.edges,
        metrics=ParseMetrics(
            cyclomaticComplexity=cfg.cyclomatic_complexity,
            cognitiveComplexity=cfg.cognitive_complexity,
            maxNestingDepth=cfg.max_nesting_depth,
            maintainabilityGrade=grade,
            nodeCount=len(cfg.nodes),
            parseTimeMs=round(elapsed_ms, 2),
        ),
        hasSyntaxError=has_error,
        errorMessage=error_message,
        diagnostics=diagnostics,
        functions=function_names,
        selectedFunction=selected_fn,
        viewMode="cfg",
    )
