import { useMemo, useCallback } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  useNodesState,
  useEdgesState,
  BackgroundVariant,
  MarkerType,
  type Node,
  type Edge,
  Handle,
  Position,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Circle, CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import type {
  DaprAgentTask,
  DaprAgentTaskStatus,
} from '../lib/dapr-monitor-types';
import {
  getTaskStatusColor,
  getTaskStatusBgColor,
} from '../lib/dapr-monitor-types';

interface TaskDagGraphProps {
  tasks: DaprAgentTask[];
  onTaskSelect?: (task: DaprAgentTask | null) => void;
  selectedTaskId?: string | null;
  className?: string;
}

interface TaskNodeData extends Record<string, unknown> {
  id: string;
  subject: string;
  status: DaprAgentTaskStatus;
  description?: string;
  blockedBy: string[];
  blocks: string[];
}

type TaskNode = Node<TaskNodeData, 'task'>;

function TaskStatusIcon({ status }: { status: DaprAgentTaskStatus }) {
  const colorClass = getTaskStatusColor(status);

  switch (status) {
    case 'pending':
      return <Circle className={cn('h-4 w-4', colorClass)} />;
    case 'in_progress':
      return <Loader2 className={cn('h-4 w-4 animate-spin', colorClass)} />;
    case 'completed':
      return <CheckCircle2 className={cn('h-4 w-4', colorClass)} />;
    case 'failed':
      return <XCircle className={cn('h-4 w-4', colorClass)} />;
    default:
      return <Circle className={cn('h-4 w-4', colorClass)} />;
  }
}

function TaskNodeComponent({
  data,
  selected,
}: {
  data: TaskNodeData;
  selected?: boolean;
}) {
  return (
    <div
      className={cn(
        'px-4 py-3 rounded-lg border-2 min-w-[180px] max-w-[220px] transition-all',
        'bg-[#1e2433]',
        selected
          ? 'border-teal-400 shadow-lg shadow-teal-500/20'
          : 'border-gray-600 hover:border-gray-500',
      )}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!bg-gray-500 !border-gray-400 !w-2 !h-2"
      />

      <div className="flex items-center gap-2 mb-1">
        <TaskStatusIcon status={data.status} />
        <span className="text-xs font-mono text-gray-400">#{data.id}</span>
      </div>

      <p
        className="text-sm font-medium text-gray-200 truncate"
        title={data.subject}
      >
        {data.subject}
      </p>

      <Handle
        type="source"
        position={Position.Right}
        className="!bg-teal-500 !border-teal-400 !w-2 !h-2"
      />
    </div>
  );
}

const nodeTypes = {
  task: TaskNodeComponent,
};

const defaultEdgeOptions = {
  type: 'smoothstep' as const,
  style: { stroke: '#2dd4bf', strokeWidth: 2 },
  markerEnd: {
    type: MarkerType.ArrowClosed,
    color: '#2dd4bf',
  },
};

function calculateTaskLayout(tasks: DaprAgentTask[]): {
  nodes: TaskNode[];
  edges: Edge[];
} {
  const NODE_WIDTH = 200;
  const NODE_HEIGHT = 80;
  const HORIZONTAL_GAP = 80;
  const VERTICAL_GAP = 40;

  const taskMap = new Map<string, DaprAgentTask>();
  const levels = new Map<string, number>();
  const inDegree = new Map<string, number>();

  for (const task of tasks) {
    taskMap.set(task.id, task);
    inDegree.set(task.id, task.blockedBy.length);
  }

  const queue: string[] = [];

  for (const task of tasks) {
    if (task.blockedBy.length === 0) {
      queue.push(task.id);
      levels.set(task.id, 0);
    }
  }

  while (queue.length > 0) {
    const taskId = queue.shift()!;
    const task = taskMap.get(taskId)!;
    const currentLevel = levels.get(taskId) || 0;

    for (const blockedId of task.blocks) {
      if (!taskMap.has(blockedId)) continue;

      const blockedLevel = levels.get(blockedId);
      if (blockedLevel === undefined || blockedLevel <= currentLevel) {
        levels.set(blockedId, currentLevel + 1);
      }

      const degree = (inDegree.get(blockedId) || 0) - 1;
      inDegree.set(blockedId, degree);

      if (degree <= 0 && !queue.includes(blockedId)) {
        queue.push(blockedId);
      }
    }
  }

  for (const task of tasks) {
    if (!levels.has(task.id)) {
      levels.set(task.id, 0);
    }
  }

  const tasksByLevel = new Map<number, DaprAgentTask[]>();
  for (const task of tasks) {
    const level = levels.get(task.id) || 0;
    if (!tasksByLevel.has(level)) {
      tasksByLevel.set(level, []);
    }
    tasksByLevel.get(level)!.push(task);
  }

  const nodes: TaskNode[] = [];
  const sortedLevels = Array.from(tasksByLevel.keys()).sort((a, b) => a - b);

  for (const level of sortedLevels) {
    const levelTasks = tasksByLevel.get(level)!;
    const levelHeight = levelTasks.length * (NODE_HEIGHT + VERTICAL_GAP);
    const startY = -levelHeight / 2;

    levelTasks.forEach((task, idx) => {
      nodes.push({
        id: task.id,
        type: 'task',
        position: {
          x: level * (NODE_WIDTH + HORIZONTAL_GAP),
          y: startY + idx * (NODE_HEIGHT + VERTICAL_GAP),
        },
        data: {
          id: task.id,
          subject: task.subject,
          status: task.status,
          description: task.description,
          blockedBy: task.blockedBy,
          blocks: task.blocks,
        },
      });
    });
  }

  const edges: Edge[] = [];
  for (const task of tasks) {
    for (const blockedId of task.blocks) {
      if (taskMap.has(blockedId)) {
        edges.push({
          id: `${task.id}-${blockedId}`,
          source: task.id,
          target: blockedId,
        });
      }
    }
  }

  return { nodes, edges };
}

export function TaskDagGraph({
  tasks,
  onTaskSelect,
  selectedTaskId,
  className,
}: TaskDagGraphProps) {
  const { nodes: initialNodes, edges: initialEdges } = useMemo(
    () => calculateTaskLayout(tasks),
    [tasks],
  );

  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);

  const onNodeClick = useCallback(
    (_: React.MouseEvent, node: Node) => {
      if (onTaskSelect) {
        const task = tasks.find((t) => t.id === node.id);
        onTaskSelect(task || null);
      }
    },
    [tasks, onTaskSelect],
  );

  const onPaneClick = useCallback(() => {
    if (onTaskSelect) {
      onTaskSelect(null);
    }
  }, [onTaskSelect]);

  if (tasks.length === 0) {
    return (
      <div
        className={cn(
          'flex items-center justify-center h-full',
          className,
        )}
      >
        <p className="text-muted-foreground">No tasks to display</p>
      </div>
    );
  }

  return (
    <div className={cn('relative h-full w-full min-h-[300px]', className)}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={onNodeClick}
        onPaneClick={onPaneClick}
        nodeTypes={nodeTypes}
        defaultEdgeOptions={defaultEdgeOptions}
        fitView
        fitViewOptions={{
          padding: 0.3,
          maxZoom: 1.2,
        }}
        minZoom={0.3}
        maxZoom={2}
        proOptions={{ hideAttribution: true }}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={20}
          size={1}
          className="!bg-[#1a1f2e]"
        />
        <Controls
          className="!bg-[#1e2433] !border !border-gray-700 !rounded-lg !shadow-sm [&>button]:!bg-[#1e2433] [&>button]:!border-gray-700 [&>button]:!text-gray-400 [&>button:hover]:!bg-gray-700"
          showInteractive={false}
        />
      </ReactFlow>
    </div>
  );
}
