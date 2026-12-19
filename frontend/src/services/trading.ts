import { api } from '@/lib/api';
import type {
  EquityCurve,
  ExchangeStatus,
  Fill,
  Order,
  OrderDetail,
  OrderPreview,
  OrderRequest,
  OrderSubmitResult,
  Performance,
  PortfolioSummary,
  QuoteBoard,
  RiskLimits,
  RiskOverview,
  Trade,
  TradePage,
} from '@/types/api';

export const marketApi = {
  quotes: () => api.get<QuoteBoard>('/market/quotes'),
};

export const ordersApi = {
  list: (limit: number) => api.get<Order[]>('/orders', { limit }),
  get: (id: string) => api.get<OrderDetail>(`/orders/${id}`),
  preview: (order: OrderRequest) => api.post<OrderPreview>('/orders/preview', order),
  submit: (order: OrderRequest) => api.post<OrderSubmitResult>('/orders', order),
  cancel: (id: string) => api.post<Order>(`/orders/${id}/cancel`),
  exchangeStatus: () => api.get<ExchangeStatus>('/exchange/status'),
  /** Fills resting orders from the bars archived since they were accepted (and expires DAY orders). */
  process: () => api.post<{ changed_orders: Order[] }>('/exchange/process'),
  /** Evaluates stop-losses and targets on the latest eligible prices and submits the exits they trigger. */
  protectiveExits: () => api.post<{ submitted_exits: Order[] }>('/exchange/protective-exits'),
};

export interface TradeFilters {
  status?: 'OPEN' | 'CLOSED';
  date_from?: string;
  limit: number;
  offset: number;
}

const trades = (filters: TradeFilters) => api.get<TradePage>('/portfolio/trades', { ...filters });

export const portfolioApi = {
  summary: () => api.get<PortfolioSummary>('/portfolio/summary'),
  equityCurve: () => api.get<EquityCurve>('/portfolio/equity-curve'),
  performance: () => api.get<Performance>('/portfolio/performance'),
  trades,
  trade: (id: number) => api.get<{ trade: Trade; fills: Fill[] }>(`/portfolio/trades/${id}`),
  fills: (limit: number) => api.get<Fill[]>('/portfolio/fills', { limit }),
  async allTrades(): Promise<Trade[]> {
    const rows: Trade[] = [];
    for (;;) {
      const page = await trades({ limit: 500, offset: rows.length });
      rows.push(...page.items);
      if (page.items.length === 0 || rows.length >= page.count) return rows;
    }
  },
};

export const riskApi = {
  overview: () => api.get<RiskOverview>('/risk/overview'),
  saveLimits: (limits: RiskLimits) => api.put<RiskLimits>('/risk/settings', limits),
};
