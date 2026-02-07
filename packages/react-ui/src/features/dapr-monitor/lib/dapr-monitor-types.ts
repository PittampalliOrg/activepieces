/**
 * Dapr Monitor Types
 *
 * Type definitions for the Dapr workflow monitor UI.
 * Ported from workflow-builder's lib/types/workflow-ui.ts
 */

// ============================================================================
// Status Types
// ============================================================================

export type WorkflowUIStatus =
  | 'RUNNING'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED'
  | 'SUSPENDED'
  | 'TERMINATED';

// ============================================================================
// Execution Event Types
// ============================================================================

export type DaprExecutionEventType =
  | 'ExecutionCompleted'
  | 'OrchestratorStarted'
  | 'TaskCompleted'
  | 'TaskScheduled'
  | 'EventRaised';

export interface DaprExecutionEventMetadata {
  elapsed?: string;
  executionDuration?: string;
  status?: string;
  taskId?: string;
}

export interface DaprExecutionEvent {
  eventId: number | null;
  eventType: DaprExecutionEventType;
  name: string | null;
  timestamp: string;
  input?: unknown;
  output?: unknown;
  metadata?: DaprExecutionEventMetadata;
}

// ============================================================================
// Workflow Name Stats Types
// ============================================================================

export interface WorkflowNameStats {
  name: string;
  appId: string;
  totalExecutions: number;
  runningCount: number;
  successCount: number;
  failedCount: number;
}

// ============================================================================
// Token Usage Types
// ============================================================================

export interface TokenUsage {
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
}

// ============================================================================
// Dapr Agent Task Types
// ============================================================================

export type DaprAgentTaskStatus =
  | 'pending'
  | 'in_progress'
  | 'completed'
  | 'failed';

export interface DaprAgentTask {
  id: string;
  title: string;
  subject: string;
  description?: string;
  status: DaprAgentTaskStatus;
  parentId?: string | null;
  children?: DaprAgentTask[];
  blockedBy: string[];
  blocks: string[];
  startedAt?: string;
  completedAt?: string;
  error?: string;
}

export function getTaskStatusColor(status: DaprAgentTaskStatus): string {
  switch (status) {
    case 'pending':
      return 'text-gray-400';
    case 'in_progress':
      return 'text-blue-400';
    case 'completed':
      return 'text-green-400';
    case 'failed':
      return 'text-red-400';
    default:
      return 'text-gray-400';
  }
}

export function getTaskStatusBgColor(status: DaprAgentTaskStatus): string {
  switch (status) {
    case 'pending':
      return 'bg-gray-400/20';
    case 'in_progress':
      return 'bg-blue-400/20';
    case 'completed':
      return 'bg-green-400/20';
    case 'failed':
      return 'bg-red-400/20';
    default:
      return 'bg-gray-400/20';
  }
}

// ============================================================================
// Trace Metadata Types
// ============================================================================

export interface TraceMetadata {
  trace_id?: string;
  agent_span_id?: string;
  workflow_name?: string;
  metadata?: Record<string, unknown>;
}

// ============================================================================
// Custom Status Types (for workflow phases)
// ============================================================================

export type WorkflowPhase =
  | 'clone'
  | 'exploration'
  | 'planning'
  | 'awaiting_approval'
  | 'executing'
  | 'completed'
  | 'failed';

export interface WorkflowCustomStatus {
  phase: WorkflowPhase;
  progress: number;
  message: string;
  plan_id?: string;
  currentTask?: string;
}

// ============================================================================
// Workflow List Types
// ============================================================================

export interface WorkflowListItem {
  instanceId: string;
  workflowType: string;
  appId: string;
  status: WorkflowUIStatus;
  startTime: string;
  endTime: string | null;
  customStatus?: WorkflowCustomStatus;
  workflowName?: string;
}

// ============================================================================
// Dapr Runtime Status Types
// ============================================================================

export type DaprRuntimeStatus =
  | 'RUNNING'
  | 'COMPLETED'
  | 'FAILED'
  | 'TERMINATED'
  | 'PENDING'
  | 'SUSPENDED'
  | 'UNKNOWN';

export interface DaprWorkflowRuntimeStatus {
  runtimeStatus: DaprRuntimeStatus;
  phase?: string;
  progress?: number;
  message?: string;
  currentNodeId?: string;
  currentNodeName?: string;
  error?: string;
}

// ============================================================================
// Workflow Detail Types
// ============================================================================

export interface WorkflowDetail extends WorkflowListItem {
  executionDuration: string | null;
  input: unknown;
  output: unknown;
  executionHistory: DaprExecutionEvent[];
  daprStatus?: DaprWorkflowRuntimeStatus;
}

// ============================================================================
// Filter Types
// ============================================================================

export interface WorkflowFilters {
  search?: string;
  status?: WorkflowUIStatus[];
  appId?: string;
}

// ============================================================================
// Helper Functions
// ============================================================================

export function getStatusColor(status: WorkflowUIStatus): string {
  switch (status) {
    case 'RUNNING':
      return 'bg-blue-500';
    case 'COMPLETED':
      return 'bg-green-500';
    case 'FAILED':
      return 'bg-red-500';
    case 'CANCELLED':
      return 'bg-gray-500';
    case 'SUSPENDED':
      return 'bg-yellow-500';
    case 'TERMINATED':
      return 'bg-orange-500';
    default:
      return 'bg-gray-400';
  }
}

export function getStatusVariant(
  status: WorkflowUIStatus,
): 'default' | 'success' | 'accent' | 'destructive' | 'outline' {
  switch (status) {
    case 'COMPLETED':
      return 'success';
    case 'RUNNING':
      return 'accent';
    case 'FAILED':
    case 'TERMINATED':
      return 'destructive';
    case 'SUSPENDED':
    case 'CANCELLED':
      return 'outline';
    default:
      return 'outline';
  }
}

export function getEventTypeColor(eventType: DaprExecutionEventType): string {
  switch (eventType) {
    case 'ExecutionCompleted':
      return 'text-green-600';
    case 'OrchestratorStarted':
      return 'text-blue-600';
    case 'TaskCompleted':
      return 'text-emerald-600';
    case 'TaskScheduled':
      return 'text-purple-600';
    case 'EventRaised':
      return 'text-orange-600';
    default:
      return 'text-gray-600';
  }
}

export function getPhaseLabel(phase: WorkflowPhase): string {
  switch (phase) {
    case 'clone':
      return 'Cloning';
    case 'exploration':
      return 'Exploring';
    case 'planning':
      return 'Planning';
    case 'awaiting_approval':
      return 'Awaiting Approval';
    case 'executing':
      return 'Executing';
    case 'completed':
      return 'Completed';
    case 'failed':
      return 'Failed';
    default:
      return phase;
  }
}

export function getPhaseColor(phase: WorkflowPhase): string {
  switch (phase) {
    case 'clone':
    case 'exploration':
      return 'text-blue-400';
    case 'planning':
      return 'text-purple-400';
    case 'awaiting_approval':
      return 'text-yellow-400';
    case 'executing':
      return 'text-amber-400';
    case 'completed':
      return 'text-green-400';
    case 'failed':
      return 'text-red-400';
    default:
      return 'text-gray-400';
  }
}
