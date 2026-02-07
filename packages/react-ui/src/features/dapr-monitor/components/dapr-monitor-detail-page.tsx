import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { authenticationSession } from '@/lib/authentication-session';
import { WorkflowDetailHeader } from './workflow-detail-header';
import { InputOutputSection } from './input-output-section';
import { WorkflowDetailTabs } from './workflow-detail-tabs';
import { useDaprMonitorExecution } from '../lib/dapr-monitor-hooks';

function ExecutionDetailView({ instanceId }: { instanceId: string }) {
  const navigate = useNavigate();

  const { data: execution, isLoading, isError, refetch } =
    useDaprMonitorExecution(instanceId);

  const monitorPath = authenticationSession.appendProjectRoutePrefix(
    '/dapr-monitor',
  );

  if (isLoading && !execution) {
    return (
      <div className="flex flex-col h-full">
        <div className="px-6 py-4 border-b">
          <Skeleton className="h-6 w-48" />
        </div>
        <div className="flex-1 p-6 space-y-6">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-48 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      </div>
    );
  }

  if (isError || !execution) {
    return (
      <div className="flex flex-col items-center justify-center h-full">
        <p className="text-destructive font-medium">
          Workflow execution not found
        </p>
        <Button
          variant="outline"
          size="sm"
          className="mt-4"
          onClick={() => navigate(monitorPath)}
        >
          Back to monitor
        </Button>
      </div>
    );
  }

  return (
    <div className="container mx-auto py-6">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={() => navigate(monitorPath)}
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <nav className="flex items-center gap-1.5 text-sm">
              <button
                onClick={() => navigate(monitorPath)}
                className="text-muted-foreground hover:text-foreground transition-colors"
              >
                Monitor
              </button>
              <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
              <span className="text-foreground font-medium truncate max-w-[200px]">
                {execution.instanceId.substring(0, 8)}...
              </span>
            </nav>
            <h1 className="text-2xl font-bold mt-0.5">
              {execution.workflowName || 'Workflow Execution'}
            </h1>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => refetch()}
          disabled={isLoading}
        >
          <RefreshCw
            className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`}
          />
          Refresh
        </Button>
      </div>

      <div className="space-y-8">
        <section>
          <WorkflowDetailHeader workflow={execution} />
        </section>

        <section>
          <h2 className="text-base font-semibold mb-4">Input / Output</h2>
          <InputOutputSection
            input={execution.input}
            output={execution.output}
          />
        </section>

        <section>
          <WorkflowDetailTabs
            events={execution.executionHistory}
            output={execution.output}
          />
        </section>
      </div>
    </div>
  );
}

export function DaprMonitorDetailPage() {
  const { instanceId } = useParams<{ instanceId: string }>();

  if (!instanceId) {
    return (
      <div className="flex items-center justify-center h-full">
        <p className="text-muted-foreground">No instance ID provided</p>
      </div>
    );
  }

  return <ExecutionDetailView instanceId={instanceId} />;
}
