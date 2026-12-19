import { useEffect, useRef } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { useFormat } from '@/hooks/useFormat';
import { usePreferences } from '@/hooks/useSession';
import {
  isOpen,
  useExchangeStatus,
  useOrders,
  usePortfolio,
  useProcessOrders,
  useQuotes,
  useRecentFills,
  useRisk,
  useSymbols,
} from '@/hooks/useTrading';

const PROCESS_MS = 60_000;

/**
 * Keeps manual trading moving while the app is open. Resting orders and stops are evaluated by the backend only when it
 * is asked to: the agent worker asks on every cycle of a running agent, and this component asks once a minute while
 * the account has something to evaluate. It also announces fills and risk alerts, as allowed by the user's settings.
 */
export function TradingMonitor() {
  const pushToast = useAppStore((s) => s.pushToast);
  const preferences = usePreferences().data;
  const enabled = useExchangeStatus().data?.execution_enabled ?? false;
  const marketOpen = useQuotes().data?.market_open ?? false;
  const holdings = usePortfolio().data?.holdings.length ?? 0;
  const openOrders = useOrders().data?.some((o) => isOpen(o.status)) ?? false;
  const fills = useRecentFills().data;
  const alerts = useRisk().data?.alerts;
  const symbolOf = useSymbols();
  const format = useFormat();
  const { mutate: process } = useProcessOrders();

  const protect = marketOpen && holdings > 0;
  const active = enabled && (openOrders || protect);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => process(protect), PROCESS_MS);
    return () => clearInterval(timer);
  }, [active, protect, process]);

  // Only what happens after the page was opened is announced.
  const lastFill = useRef<number | null>(null);
  useEffect(() => {
    if (!fills || !preferences) return;
    const newest = fills.reduce((max, f) => Math.max(max, f.id), 0);
    if (lastFill.current !== null && preferences.notify_trade_updates) {
      for (const f of fills.filter((x) => x.id > lastFill.current!)) {
        pushToast({
          title: `${f.side === 'BUY' ? 'Bought' : 'Sold'} ${f.quantity} ${symbolOf(f.instrument_id)}`,
          description: `Simulated fill at ₹${format.price(f.price)}, charges ${format.money(f.fee)}.`,
          variant: 'success',
        });
      }
    }
    lastFill.current = newest;
  }, [fills, format, preferences, pushToast, symbolOf]);

  const seenAlerts = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!alerts || !preferences) return;
    if (seenAlerts.current && preferences.notify_risk_alerts) {
      for (const a of alerts) {
        if (a.severity === 'INFO' || seenAlerts.current.has(a.id)) continue;
        pushToast({
          title: a.severity === 'CRITICAL' ? 'Risk alert' : 'Risk warning',
          description: a.message,
          variant: a.severity === 'CRITICAL' ? 'destructive' : 'warning',
        });
      }
    }
    seenAlerts.current = new Set(alerts.map((a) => a.id));
  }, [alerts, preferences, pushToast]);

  return null;
}
