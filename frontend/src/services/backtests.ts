import { api } from '@/lib/api';
import type { BacktestMetrics, BacktestRequest, BacktestRun, ItemPage, StrategyCatalogue } from '@/types/api';

export interface BacktestTradeRow {
  seq: number;
  session_date: string;
  strategy_id: string;
  entry_bar_start: string;
  entry_price: string;
  quantity: number;
  stop_level: string | null;
  target_level: string | null;
  entry_fees: string;
  exit_bar_start: string;
  exit_price: string;
  exit_reason: string;
  exit_fees: string;
  net_pnl: string;
}

export const backtestsApi = {
  strategies: () => api.get<StrategyCatalogue>('/backtests/strategies'),
  runs: (limit: number) => api.get<ItemPage<BacktestRun>>('/backtests', { limit }),
  run: (id: string) => api.get<BacktestRun>(`/backtests/${id}`),
  start: (body: BacktestRequest) => api.post<BacktestRun>('/backtests', body),
  metrics: (id: string, instrumentId: number) =>
    api.get<BacktestMetrics>(`/backtests/${id}/instruments/${instrumentId}/metrics`),
  trades: (id: string, instrumentId: number, limit: number, offset: number) =>
    api.get<ItemPage<BacktestTradeRow>>(`/backtests/${id}/instruments/${instrumentId}/trades`, { limit, offset }),
};

export const isActive = (run: BacktestRun) => run.status === 'QUEUED' || run.status === 'RUNNING';
