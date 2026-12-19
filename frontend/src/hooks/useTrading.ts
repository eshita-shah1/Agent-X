import { useEffect } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useAppStore } from '@/store/useAppStore';
import { marketApi, ordersApi, portfolioApi, riskApi, type TradeFilters } from '@/services/trading';
import type { OrderRequest, Quote } from '@/types/api';

// Server state of the market, orders, portfolio and risk. The backend has no push channel, so live data is polled.
const POLL_MS = 15_000;
const QUOTE_POLL_MS = 30_000;

// Everything an order, a fill or a limit can change.
export const invalidateTrading = (client: QueryClient) =>
  Promise.all(
    ['orders', 'portfolio', 'risk', 'agent', 'live'].map((key) => client.invalidateQueries({ queryKey: [key] }))
  );

export const useQuotes = () =>
  useQuery({ queryKey: ['quotes'], queryFn: marketApi.quotes, refetchInterval: QUOTE_POLL_MS });

/** The instrument chosen anywhere in the app; the first of the registry until the user picks one. */
export function useSelectedQuote(): { quote: Quote | null; select: (id: number) => void } {
  const id = useAppStore((s) => s.selectedInstrumentId);
  const select = useAppStore((s) => s.selectInstrument);
  const quotes = useQuotes().data?.quotes;
  useEffect(() => {
    if (quotes?.length && !quotes.some((q) => q.instrument_id === id)) select(quotes[0].instrument_id);
  }, [id, quotes, select]);
  return { quote: quotes?.find((q) => q.instrument_id === id) ?? null, select };
}

/** Symbol of an instrument id (the id itself for one that is no longer in the registry). */
export function useSymbols(): (id: number | null | undefined) => string {
  const quotes = useQuotes().data?.quotes;
  return (id) => (id == null ? '—' : (quotes?.find((q) => q.instrument_id === id)?.symbol ?? `#${id}`));
}

export const useOrders = () =>
  useQuery({ queryKey: ['orders', 'list'], queryFn: () => ordersApi.list(100), refetchInterval: POLL_MS });

export const useOrder = (id: string | null) =>
  useQuery({
    queryKey: ['orders', 'detail', id],
    queryFn: () => ordersApi.get(id!),
    enabled: id !== null,
    refetchInterval: POLL_MS,
  });

export const isOpen = (status: string) => status === 'PENDING' || status === 'PARTIALLY_FILLED';

export const useExchangeStatus = () =>
  useQuery({ queryKey: ['exchange'], queryFn: ordersApi.exchangeStatus, staleTime: 5 * 60_000 });

export const usePortfolio = () =>
  useQuery({ queryKey: ['portfolio', 'summary'], queryFn: portfolioApi.summary, refetchInterval: POLL_MS });

export const useEquityCurve = () =>
  useQuery({ queryKey: ['portfolio', 'equity'], queryFn: portfolioApi.equityCurve, refetchInterval: 60_000 });

export const usePerformance = () =>
  useQuery({ queryKey: ['portfolio', 'performance'], queryFn: portfolioApi.performance, refetchInterval: 60_000 });

export const useTrades = (filters: TradeFilters) =>
  useQuery({
    queryKey: ['portfolio', 'trades', filters],
    queryFn: () => portfolioApi.trades(filters),
    refetchInterval: POLL_MS,
    placeholderData: keepPreviousData,
  });

export const useTrade = (id: number | null) =>
  useQuery({ queryKey: ['portfolio', 'trade', id], queryFn: () => portfolioApi.trade(id!), enabled: id !== null });

export const useRecentFills = () =>
  useQuery({ queryKey: ['portfolio', 'fills'], queryFn: () => portfolioApi.fills(50), refetchInterval: POLL_MS });

export const useRisk = () =>
  useQuery({ queryKey: ['risk', 'overview'], queryFn: riskApi.overview, refetchInterval: POLL_MS });

export const useOrderPreview = (order: OrderRequest | null) =>
  useQuery({
    queryKey: ['order-preview', order],
    queryFn: () => ordersApi.preview(order!),
    enabled: order !== null,
    retry: false,
    refetchInterval: QUOTE_POLL_MS,
  });

function useTradingMutation<V, R>(mutationFn: (vars: V) => Promise<R>) {
  const client = useQueryClient();
  return useMutation({ mutationFn, onSettled: () => invalidateTrading(client) });
}

export const useSubmitOrder = () => useTradingMutation(ordersApi.submit);
export const useCancelOrder = () => useTradingMutation(ordersApi.cancel);
export const useSaveLimits = () => useTradingMutation(riskApi.saveLimits);

/** Fills what can be filled, then evaluates stops and targets: what the agent's cycle does, for manual trading. */
export const useProcessOrders = () =>
  useTradingMutation(async (protect: boolean) => {
    const { changed_orders } = await ordersApi.process();
    const exits = protect ? (await ordersApi.protectiveExits()).submitted_exits : [];
    return { changed: changed_orders, exits };
  });
