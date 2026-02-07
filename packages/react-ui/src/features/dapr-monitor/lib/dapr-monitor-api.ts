import { api } from '@/lib/api';
import type {
  WorkflowListItem,
  WorkflowDetail,
  WorkflowNameStats,
} from './dapr-monitor-types';

interface DaprMonitorListResponse {
  executions: WorkflowListItem[];
  total: number;
  limit: number;
  offset: number;
}

interface DaprMonitorStatsResponse {
  stats: WorkflowNameStats[];
  total: number;
}

export const daprMonitorApi = {
  listExecutions(params?: {
    search?: string;
    status?: string;
    limit?: number;
    offset?: number;
  }): Promise<DaprMonitorListResponse> {
    return api.get<DaprMonitorListResponse>(
      '/v1/dapr/monitor/executions',
      params,
    );
  },

  getExecution(instanceId: string): Promise<WorkflowDetail> {
    return api.get<WorkflowDetail>(
      `/v1/dapr/monitor/executions/${instanceId}`,
    );
  },

  getStats(): Promise<DaprMonitorStatsResponse> {
    return api.get<DaprMonitorStatsResponse>('/v1/dapr/monitor/stats');
  },
};
