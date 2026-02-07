import { memo } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import type { ExecutionFlowNode as ExecutionFlowNodeType } from '../lib/execution-graph-types';
import { cn } from '@/lib/utils';

function ExecutionFlowNodeComponent({
  data,
  selected,
}: NodeProps<ExecutionFlowNodeType>) {
  const borderColor = '#2dd4bf';
  const bgColor = 'rgba(45, 212, 191, 0.1)';

  const showTargetHandle = data.handles?.target !== false;
  const showSourceHandle = data.handles?.source !== false;

  return (
    <>
      {showTargetHandle && (
        <Handle
          type="target"
          position={Position.Top}
          className="!w-2 !h-2 !bg-teal-400 !border-0 !-top-1"
        />
      )}

      <div
        className={cn(
          'relative min-w-[200px] px-6 py-3 rounded-full border-2 transition-all duration-200',
          'cursor-pointer text-center',
          selected &&
            'ring-2 ring-teal-400 ring-offset-2 ring-offset-background',
        )}
        style={{
          backgroundColor: bgColor,
          borderColor: borderColor,
        }}
      >
        <span className="text-sm font-medium text-white">
          {data.name || data.eventType || 'Event'}
        </span>
      </div>

      {showSourceHandle && (
        <Handle
          type="source"
          position={Position.Bottom}
          className="!w-2 !h-2 !bg-teal-400 !border-0 !-bottom-1"
        />
      )}
    </>
  );
}

export const ExecutionFlowNode = memo(ExecutionFlowNodeComponent);
