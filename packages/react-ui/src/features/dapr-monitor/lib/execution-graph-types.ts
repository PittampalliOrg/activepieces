/**
 * Execution Graph Types
 *
 * Type definitions for the React Flow execution graph visualization.
 * Ported from workflow-builder's lib/types/execution-graph.ts
 */

import type { Node, Edge } from '@xyflow/react';
import type { DaprExecutionEventType } from './dapr-monitor-types';

// ============================================================================
// Node Data Types
// ============================================================================

export interface NodeHandles {
  target?: boolean;
  source?: boolean;
}

export interface ExecutionNodeData extends Record<string, unknown> {
  eventId: number | null;
  eventType: DaprExecutionEventType;
  name: string | null;
  timestamp: string;
  elapsed?: string;
  status?: string;
  isSelected?: boolean;
  handles?: NodeHandles;
}

// ============================================================================
// Node Types
// ============================================================================

export type ExecutionFlowNode = Node<ExecutionNodeData, 'executionEvent'>;

export type AppNode = ExecutionFlowNode;

// ============================================================================
// Edge Types
// ============================================================================

export type ExecutionFlowEdge = Edge;

// ============================================================================
// Graph Types
// ============================================================================

export interface ExecutionGraph {
  nodes: ExecutionFlowNode[];
  edges: ExecutionFlowEdge[];
}
