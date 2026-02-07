import { useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { RefreshCw, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DaprWorkflowTable } from './dapr-workflow-table';
import { WorkflowFiltersUI } from './workflow-filters';
import { WorkflowNamesTable } from './workflow-names-table';
import {
  useDaprMonitorWorkflows,
  useDaprMonitorStats,
} from '../lib/dapr-monitor-hooks';
import type { WorkflowFilters } from '../lib/dapr-monitor-types';

type TabValue = 'names' | 'executions';

export function WorkflowPageTabs() {
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTab = (searchParams.get('tab') as TabValue) || 'names';
  const [activeTab, setActiveTab] = useState<TabValue>(initialTab);

  const [namesSearch, setNamesSearch] = useState('');

  const [executionsFilters, setExecutionsFilters] = useState<WorkflowFilters>({
    search: searchParams.get('name') || undefined,
  });

  const {
    data: statsData,
    isLoading: namesLoading,
    isError: namesError,
    error: namesErrorObj,
    refetch: refetchStats,
  } = useDaprMonitorStats();

  const {
    data: executionsData,
    isLoading: executionsLoading,
    isError: executionsError,
    error: executionsErrorObj,
    refetch: refetchExecutions,
  } = useDaprMonitorWorkflows(executionsFilters);

  const workflowNames = statsData?.stats || [];
  const namesTotal = statsData?.total || 0;
  const workflows = executionsData?.executions || [];
  const executionsTotal = executionsData?.total || 0;

  const handleTabChange = useCallback(
    (value: string) => {
      const tab = value as TabValue;
      setActiveTab(tab);
      const params = new URLSearchParams(searchParams.toString());
      params.set('tab', tab);
      setSearchParams(params, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  const handleRefresh = useCallback(() => {
    if (activeTab === 'names') {
      refetchStats();
    } else {
      refetchExecutions();
    }
  }, [activeTab, refetchStats, refetchExecutions]);

  const handleWorkflowNameClick = useCallback(
    (name: string, _appId: string) => {
      setActiveTab('executions');
      setExecutionsFilters({ search: name });
      const params = new URLSearchParams();
      params.set('tab', 'executions');
      params.set('name', name);
      setSearchParams(params, { replace: true });
    },
    [setSearchParams],
  );

  const handleNamesSearchChange = (value: string) => {
    setNamesSearch(value);
  };

  const isLoading = activeTab === 'names' ? namesLoading : executionsLoading;
  const total = activeTab === 'names' ? namesTotal : executionsTotal;

  const filteredNames = namesSearch
    ? workflowNames.filter((n) =>
        n.name.toLowerCase().includes(namesSearch.toLowerCase()),
      )
    : workflowNames;

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-6 py-4 border-b">
        <div>
          <h1 className="text-2xl font-semibold">Dapr Monitor</h1>
          <p className="text-sm text-muted-foreground">
            View and monitor Dapr workflow executions
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={handleRefresh}
          disabled={isLoading}
        >
          <RefreshCw
            className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`}
          />
          Refresh
        </Button>
      </div>

      <Tabs
        value={activeTab}
        onValueChange={handleTabChange}
        className="flex-1 flex flex-col"
      >
        <div className="px-6 pt-4 border-b">
          <TabsList>
            <TabsTrigger value="names">Workflow names</TabsTrigger>
            <TabsTrigger value="executions">
              All workflow executions
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="names" className="flex-1 flex flex-col m-0">
          <div className="px-6 py-4 border-b">
            <div className="relative max-w-sm">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search workflow names..."
                value={namesSearch}
                onChange={(e) => handleNamesSearchChange(e.target.value)}
                className="pl-9"
              />
              {namesSearch && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="absolute right-1 top-1/2 -translate-y-1/2 h-6 w-6"
                  onClick={() => handleNamesSearchChange('')}
                >
                  <X className="h-3 w-3" />
                </Button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-auto p-6">
            {namesError ? (
              <div className="flex flex-col items-center justify-center h-64 text-center">
                <p className="text-destructive font-medium">
                  Failed to load workflow names
                </p>
                <p className="text-sm text-muted-foreground mt-1">
                  {(namesErrorObj as Error)?.message ||
                    'An unexpected error occurred'}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-4"
                  onClick={handleRefresh}
                >
                  Try again
                </Button>
              </div>
            ) : (
              <WorkflowNamesTable
                workflowNames={filteredNames}
                isLoading={namesLoading}
                onRowClick={handleWorkflowNameClick}
              />
            )}
          </div>
        </TabsContent>

        <TabsContent value="executions" className="flex-1 flex flex-col m-0">
          <div className="px-6 py-4 border-b">
            <WorkflowFiltersUI
              filters={executionsFilters}
              onFiltersChange={setExecutionsFilters}
            />
          </div>

          <div className="flex-1 overflow-auto p-6">
            {executionsError ? (
              <div className="flex flex-col items-center justify-center h-64 text-center">
                <p className="text-destructive font-medium">
                  Failed to load workflows
                </p>
                <p className="text-sm text-muted-foreground mt-1">
                  {(executionsErrorObj as Error)?.message ||
                    'An unexpected error occurred'}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-4"
                  onClick={handleRefresh}
                >
                  Try again
                </Button>
              </div>
            ) : (
              <DaprWorkflowTable
                workflows={workflows}
                isLoading={executionsLoading}
              />
            )}
          </div>
        </TabsContent>
      </Tabs>

      <div className="px-6 py-3 border-t bg-muted/30">
        <p className="text-sm text-muted-foreground text-right">
          Total Rows: {total}
        </p>
      </div>
    </div>
  );
}
