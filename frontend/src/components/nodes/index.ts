import type { NodeTypes } from '@xyflow/react';
import { CallNode } from './CallNode';
import { DecisionNode } from './DecisionNode';
import { FunctionNode } from './FunctionNode';
import { LoopNode } from './LoopNode';
import { ProcessNode } from './ProcessNode';
import { ReturnNode } from './ReturnNode';
import { StartEndNode } from './StartEndNode';

export const flowchartNodeTypes: NodeTypes = {
  start: StartEndNode,
  end: StartEndNode,
  process: ProcessNode,
  decision: DecisionNode,
  loop: LoopNode,
  return: ReturnNode,
  call: CallNode,
  function: FunctionNode,
};
