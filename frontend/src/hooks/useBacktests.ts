import { keepPreviousData, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { backtestsApi, isActive } from '@/services/backtests';

const RUN_POLL_MS = 1_500;

const metricsQuery = (runId: string, instrumentId: number) => ({
  queryKey: ['backtests', 'metrics', runId, instrumentId],
  queryFn: () => backtestsApi.metrics(runId, instrumentId),
  staleTime: Infinity, // a finished run never changes
});

export const useStrategyCatalogue = () =>
  useQuery({ queryKey: ['backtests', 'catalogue'], queryFn: backtestsApi.strategies, staleTime: Infinity });

export const useBacktestRuns = () =>
  useQuery({
    queryKey: ['backtests', 'runs'],
    queryFn: () => backtestsApi.runs(100),
    refetchInterval: (q) => (q.state.data?.items.some(isActive) ? RUN_POLL_MS : false),
  });

export const useBacktestMetrics = (runId: string | null, instrumentId: number | null) =>
  useQuery({ ...metricsQuery(runId ?? '', instrumentId ?? 0), enabled: runId !== null && instrumentId !== null });

export const useManyBacktestMetrics = (runs: { id: string; instrumentId: number }[]) =>
  useQueries({ queries: runs.map((r) => metricsQuery(r.id, r.instrumentId)) });

export const useBacktestTrades = (runId: string | null, instrumentId: number | null, limit: number, offset: number) =>
  useQuery({
    queryKey: ['backtests', 'trades', runId, instrumentId, limit, offset],
    queryFn: () => backtestsApi.trades(runId!, instrumentId!, limit, offset),
    enabled: runId !== null && instrumentId !== null,
    staleTime: Infinity,
    placeholderData: keepPreviousData,
  });

export function useStartBacktest() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: backtestsApi.start,
    onSettled: () => client.invalidateQueries({ queryKey: ['backtests', 'runs'] }),
  });
}
