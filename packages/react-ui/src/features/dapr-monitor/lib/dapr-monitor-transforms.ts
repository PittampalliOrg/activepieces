/**
 * Dapr Monitor Transform Functions
 *
 * Pure transform functions for workflow data.
 * Ported from workflow-builder's lib/transforms/workflow-ui.ts
 * Adapted to handle AP's FlowRunStatus values.
 */

import type {
  WorkflowUIStatus,
  WorkflowListItem,
  DaprExecutionEvent,
  DaprExecutionEventType,
  DaprAgentTask,
  TokenUsage,
  TraceMetadata,
} from './dapr-monitor-types';

// ============================================================================
// Timestamp Parsing
// ============================================================================

export function parseTimestamp(
  timestamp: string | Date | undefined | null,
): string {
  if (!timestamp) {
    return '';
  }

  if (timestamp instanceof Date) {
    return timestamp.toISOString();
  }

  const date = new Date(timestamp);
  if (!isNaN(date.getTime())) {
    return date.toISOString();
  }

  return '';
}

// ============================================================================
// Status Mapping
// ============================================================================

/**
 * Map workflow status to UI-compatible status.
 * Handles both WB statuses and AP FlowRunStatus values:
 *   INTERNAL_ERROR, TIMEOUT, MEMORY_LIMIT_EXCEEDED → FAILED
 *   QUEUED → RUNNING
 *   PAUSED → SUSPENDED
 */
export function mapWorkflowStatus(
  status:
    | 'pending'
    | 'running'
    | 'success'
    | 'error'
    | 'cancelled'
    | string,
): WorkflowUIStatus {
  const normalizedStatus = status?.toUpperCase?.() || status;

  switch (normalizedStatus) {
    case 'PENDING':
    case 'RUNNING':
    case 'QUEUED':
      return 'RUNNING';
    case 'SUCCESS':
    case 'COMPLETED':
    case 'SUCCEEDED':
      return 'COMPLETED';
    case 'ERROR':
    case 'FAILED':
    case 'INTERNAL_ERROR':
    case 'TIMEOUT':
    case 'MEMORY_LIMIT_EXCEEDED':
      return 'FAILED';
    case 'CANCELLED':
    case 'TERMINATED':
      return 'CANCELLED';
    case 'PAUSED':
    case 'SUSPENDED':
      return 'SUSPENDED';
    default:
      return 'RUNNING';
  }
}

// ============================================================================
// Event Type Mapping
// ============================================================================

export function mapExecutionLogEvent(
  status: 'pending' | 'running' | 'success' | 'error' | string,
): DaprExecutionEventType {
  switch (status) {
    case 'pending':
    case 'running':
      return 'TaskScheduled';
    case 'success':
    case 'error':
      return 'TaskCompleted';
    default:
      return 'TaskCompleted';
  }
}

// ============================================================================
// Duration Calculation
// ============================================================================

export function calculateDuration(
  startTime: string | Date,
  endTime?: string | Date | null,
): string | null {
  if (!startTime) return null;

  const start = new Date(startTime).getTime();
  const end = endTime ? new Date(endTime).getTime() : Date.now();

  if (isNaN(start) || isNaN(end)) return null;

  const durationMs = end - start;

  if (durationMs < 1000) {
    return '< 1s';
  }

  if (durationMs < 60000) {
    const seconds = Math.floor(durationMs / 1000);
    return `${seconds}s`;
  }

  if (durationMs < 3600000) {
    const minutes = Math.floor(durationMs / 60000);
    const seconds = Math.floor((durationMs % 60000) / 1000);
    if (seconds === 0) {
      return `${minutes}m`;
    }
    return `${minutes}m ${seconds}s`;
  }

  const hours = Math.floor(durationMs / 3600000);
  const minutes = Math.floor((durationMs % 3600000) / 60000);
  if (minutes === 0) {
    return `${hours}h`;
  }
  return `${hours}h ${minutes}m`;
}

export function calculateElapsed(
  eventTimestamp: string | Date,
  referenceTimestamp: string | Date,
): string {
  const event = new Date(eventTimestamp).getTime();
  const reference = new Date(referenceTimestamp).getTime();

  if (isNaN(event) || isNaN(reference)) return '-';

  const elapsedMs = event - reference;

  if (elapsedMs < 1000) {
    return '< 1s';
  }

  if (elapsedMs < 60000) {
    const seconds = Math.floor(elapsedMs / 1000);
    return `${seconds}s`;
  }

  if (elapsedMs < 3600000) {
    const minutes = Math.floor(elapsedMs / 60000);
    const seconds = Math.floor((elapsedMs % 60000) / 1000);
    if (seconds === 0) {
      return `${minutes}m`;
    }
    return `${minutes}m ${seconds}s`;
  }

  const hours = Math.floor(elapsedMs / 3600000);
  const minutes = Math.floor((elapsedMs % 3600000) / 60000);
  if (minutes === 0) {
    return `${hours}h`;
  }
  return `${hours}h ${minutes}m`;
}

// ============================================================================
// Dapr Agent Output Parsing
// ============================================================================

export interface DaprAgentOutput {
  plan_text?: string;
  tasks?: DaprAgentTask[];
  usage?: TokenUsage;
  trace_id?: string;
  trace_metadata?: TraceMetadata;
}

export function isDaprAgentOutput(output: unknown): output is DaprAgentOutput {
  if (!output || typeof output !== 'object') {
    return false;
  }

  const obj = output as Record<string, unknown>;

  return (
    'plan_text' in obj ||
    'tasks' in obj ||
    'usage' in obj ||
    'trace_id' in obj ||
    'trace_metadata' in obj
  );
}

export function parseDaprAgentOutput(
  output: unknown,
): DaprAgentOutput | null {
  if (!isDaprAgentOutput(output)) {
    return null;
  }

  return output;
}

// ============================================================================
// Token Count Formatting
// ============================================================================

export function formatTokenCount(count: number): string {
  if (count < 1000) {
    return count.toLocaleString();
  }
  if (count < 1000000) {
    return `${(count / 1000).toFixed(1)}K`;
  }
  return `${(count / 1000000).toFixed(1)}M`;
}

// ============================================================================
// Time Formatting
// ============================================================================

export function formatRelativeTime(timestamp: string | Date): string {
  if (!timestamp) return '-';

  const date = new Date(timestamp);
  if (isNaN(date.getTime())) return '-';

  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  const timeStr = date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });

  if (diffMins < 1) {
    return 'Just now';
  }

  if (diffMins < 60) {
    return diffMins === 1 ? '1 min ago' : `${diffMins} mins ago`;
  }

  if (diffHours < 24) {
    return diffHours === 1 ? '1 hour ago' : `${diffHours} hours ago`;
  }

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = yesterday.toLocaleDateString('en-US');
  const eventDateStr = date.toLocaleDateString('en-US');
  if (eventDateStr === yesterdayStr) {
    return `Yesterday at ${timeStr}`;
  }

  if (diffDays < 7) {
    const dayName = date.toLocaleDateString('en-US', {
      weekday: 'long',
    });
    return `${dayName} at ${timeStr}`;
  }

  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatTimestamp(timestamp: string | Date): string {
  return formatRelativeTime(timestamp);
}

export function formatAbsoluteTimestamp(timestamp: string | Date): string {
  if (!timestamp) return '-';

  const date = new Date(timestamp);
  if (isNaN(date.getTime())) return '-';

  const options: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  };

  return date.toLocaleString('en-US', options);
}

export function formatTimeOnly(timestamp: string | Date): string {
  const date = new Date(timestamp);
  if (isNaN(date.getTime())) return '-';

  return date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

export function formatDateTime(timestamp: string | Date): string {
  const date = new Date(timestamp);
  if (isNaN(date.getTime())) return '-';

  const time = date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });

  const dateStr = date.toLocaleDateString('en-US', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  return `${time} - ${dateStr}`;
}

// ============================================================================
// Execution Events Transformation
// ============================================================================

interface ExecutionLogEntry {
  status: string;
  nodeId?: string;
  timestamp: string | Date;
  input?: unknown;
  output?: unknown;
}

export function mapExecutionLogsToEvents(
  logs: ExecutionLogEntry[],
  workflowStart: string | Date,
  workflowEnd?: string | Date | null,
  workflowStatus?: string,
  workflowInput?: unknown,
): DaprExecutionEvent[] {
  const events: DaprExecutionEvent[] = [];
  let eventId = 1;

  events.push({
    eventId: null,
    eventType: 'OrchestratorStarted',
    name: null,
    timestamp: parseTimestamp(workflowStart),
    input: workflowInput,
    metadata: {},
  });

  for (const log of logs) {
    const eventType = mapExecutionLogEvent(log.status);

    events.push({
      eventId: eventType === 'TaskScheduled' ? null : eventId++,
      eventType,
      name: log.nodeId || null,
      timestamp: parseTimestamp(log.timestamp),
      input: log.input,
      output: log.output,
      metadata: {
        status: log.status,
        taskId: log.nodeId,
      },
    });
  }

  if (
    workflowEnd &&
    (workflowStatus === 'success' ||
      workflowStatus === 'error' ||
      workflowStatus === 'cancelled')
  ) {
    events.push({
      eventId: eventId,
      eventType: 'ExecutionCompleted',
      name: null,
      timestamp: parseTimestamp(workflowEnd),
      metadata: {
        executionDuration:
          calculateDuration(workflowStart, workflowEnd) || undefined,
        status: mapWorkflowStatus(workflowStatus),
      },
    });
  }

  return events.sort(
    (a, b) =>
      new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
  );
}

// ============================================================================
// Filtering
// ============================================================================

export function filterWorkflowsBySearch(
  workflows: WorkflowListItem[],
  search?: string,
): WorkflowListItem[] {
  if (!search?.trim()) return workflows;

  const query = search.toLowerCase().trim();
  return workflows.filter(
    (w) =>
      w.instanceId.toLowerCase().includes(query) ||
      w.workflowType.toLowerCase().includes(query) ||
      w.workflowName?.toLowerCase().includes(query) ||
      w.appId.toLowerCase().includes(query),
  );
}

export function filterWorkflowsByStatus(
  workflows: WorkflowListItem[],
  statuses?: WorkflowUIStatus[],
): WorkflowListItem[] {
  if (!statuses?.length) return workflows;
  return workflows.filter((w) => statuses.includes(w.status));
}

export function filterWorkflowsByAppId(
  workflows: WorkflowListItem[],
  appId?: string,
): WorkflowListItem[] {
  if (!appId?.trim()) return workflows;
  return workflows.filter((w) => w.appId === appId);
}

export function applyWorkflowFilters(
  workflows: WorkflowListItem[],
  filters: {
    search?: string;
    status?: WorkflowUIStatus[];
    appId?: string;
  },
): WorkflowListItem[] {
  let filtered = workflows;
  filtered = filterWorkflowsBySearch(filtered, filters.search);
  filtered = filterWorkflowsByStatus(filtered, filters.status);
  filtered = filterWorkflowsByAppId(filtered, filters.appId);
  return filtered;
}
