import { useQuery } from '@tanstack/react-query';
import { daprMonitorApi } from './dapr-monitor-api';
import type { WorkflowFilters } from './dapr-monitor-types';

export function useDaprMonitorWorkflows(filters: WorkflowFilters = {}) {
  const params = {
    search: filters.search,
    status: filters.status?.join(','),
  };

  return useQuery({
    queryKey: ['dapr-monitor-workflows', params],
    queryFn: () => daprMonitorApi.listExecutions(params),
    refetchInterval: 3000,
  });
}

export function useDaprMonitorExecution(instanceId: string | null) {
  return useQuery({
    queryKey: ['dapr-monitor-execution', instanceId],
    queryFn: () => daprMonitorApi.getExecution(instanceId!),
    enabled: !!instanceId,
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data) return 3000;
      return data.status === 'RUNNING' ? 3000 : false;
    },
  });
}

export function useDaprMonitorStats() {
  return useQuery({
    queryKey: ['dapr-monitor-stats'],
    queryFn: () => daprMonitorApi.getStats(),
    refetchInterval: 5000,
  });
}
