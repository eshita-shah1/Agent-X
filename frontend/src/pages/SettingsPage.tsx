import { useState } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageFooter } from '@/components/layout/PageFooter';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { selectClass } from '@/components/journal/EntryForm';
import { QueryStateWrapper } from '@/components/shared/QueryStateWrapper';
import { errorText } from '@/lib/api';
import { exportRowsToCsv } from '@/lib/csvExport';
import { dateTime, useFormat } from '@/hooks/useFormat';
import { useAccount, useMe, usePreferences, useSavePreferences } from '@/hooks/useSession';
import { portfolioApi } from '@/services/trading';
import { useAppStore } from '@/store/useAppStore';
import type { Preferences, Trade } from '@/types/api';

const SWITCHES = [
  ['confirm_orders', 'Confirm before placing orders', 'Review the order in a dialog before it is sent.'],
  ['notify_trade_updates', 'Trade updates', 'Show a message when a simulated order fills.'],
  ['notify_risk_alerts', 'Risk alerts', 'Show a message when a limit is approached or breached.'],
  ['ai_narratives', 'AI narratives', 'Let the assistant write explanations and reflection drafts from your records.'],
] as const;

const CSV_COLUMNS: (keyof Trade)[] = [
  'id', 'symbol', 'status', 'outcome', 'source', 'strategy_id', 'quantity', 'entry_price', 'exit_price',
  'stop_loss_price', 'take_profit_price', 'opened_at', 'closed_at', 'exit_reason', 'gross_pnl', 'fees', 'net_pnl',
  'return_pct', 'risk_amount', 'r_multiple',
];

export function SettingsPage() {
  const preferences = usePreferences();
  return (
    <div className="space-y-4">
      <PageHeader
        title="Settings"
        subtitle="Saved to your account, on every device you sign in from."
        actions={
          <Badge variant="slate" className="h-8 px-3.5 text-[11px] font-semibold tracking-wider">
            PAPER ACCOUNT
          </Badge>
        }
      />
      <QueryStateWrapper
        isLoading={preferences.isLoading}
        isError={preferences.isError}
        errorMessage={errorText(preferences.error)}
        onRetry={() => preferences.refetch()}
      >
        {preferences.data && <SettingsForm saved={preferences.data} />}
      </QueryStateWrapper>
      <PageFooter leftText="Virtual capital only · No brokerage account connected." />
    </div>
  );
}

function ReadOnly({ name, value }: { name: string; value: string }) {
  return (
    <div>
      <p className="text-[11px] text-[#71717A]">{name}</p>
      <p className="mt-0.5 break-all text-[13px] font-medium text-[#18181B]">{value}</p>
    </div>
  );
}

function SettingsForm({ saved }: { saved: Preferences }) {
  const format = useFormat();
  const me = useMe().data;
  const account = useAccount().data;
  const save = useSavePreferences();
  const pushToast = useAppStore((s) => s.pushToast);
  const [draft, setDraft] = useState(saved);
  const [exporting, setExporting] = useState(false);
  const set = <K extends keyof Preferences>(key: K, value: Preferences[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const changed = JSON.stringify(draft) !== JSON.stringify(saved);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    save.mutate(draft, {
      onSuccess: (stored) => {
        setDraft(stored);
        pushToast({ title: 'Settings saved', variant: 'success' });
      },
    });
  };
  const exportTrades = async () => {
    setExporting(true);
    try {
      const trades = await portfolioApi.allTrades();
      const rows = trades.map((t) => CSV_COLUMNS.map((c) => t[c] as string | number | null));
      exportRowsToCsv('agentx-paper-trades.csv', CSV_COLUMNS, rows);
      pushToast({ title: 'Trades exported', description: `${trades.length} trades.`, variant: 'success' });
    } catch (e) {
      pushToast({ title: 'Export failed', description: errorText(e), variant: 'destructive' });
    } finally {
      setExporting(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="text-[15px] font-semibold text-[#18181B]">Profile &amp; workspace</h2>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="display-name">Display name</Label>
              <Input id="display-name" maxLength={80} value={draft.display_name ?? ''}
                     onChange={(e) => set('display_name', e.target.value || null)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="workspace">Workspace name</Label>
              <Input id="workspace" maxLength={80} value={draft.workspace_name ?? ''}
                     onChange={(e) => set('workspace_name', e.target.value || null)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="number-format">Number format</Label>
              <select id="number-format" className={selectClass} value={draft.number_format}
                      onChange={(e) => set('number_format', e.target.value as Preferences['number_format'])}>
                <option value="INDIAN">Indian · 10,00,000.00</option>
                <option value="INTERNATIONAL">International · 1,000,000.00</option>
              </select>
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="text-[15px] font-semibold text-[#18181B]">Account</h2>
          <p className="mt-0.5 text-[11.5px] text-[#71717A]">
            Fixed at registration. Risk limits are on the Risk Management page.
          </p>
          <div className="mt-4 grid grid-cols-2 gap-4">
            <ReadOnly name="Email" value={me?.email ?? '—'} />
            <ReadOnly name="Registered" value={dateTime(me?.created_at)} />
            <ReadOnly name="Starting virtual capital" value={format.money(account?.initial_capital)} />
            <ReadOnly name="Currency" value={account?.currency ?? '—'} />
            <ReadOnly name="Times shown in" value="IST (UTC+5:30), the exchange's time zone" />
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="text-[15px] font-semibold text-[#18181B]">Order defaults</h2>
          <p className="mt-0.5 text-[11.5px] text-[#71717A]">
            Prefilled in the order ticket. Charges and slippage come from the simulated exchange.
          </p>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="default-type">Order type</Label>
              <select id="default-type" className={selectClass} value={draft.default_order_type}
                      onChange={(e) => set('default_order_type', e.target.value as Preferences['default_order_type'])}>
                <option value="MARKET">Market</option>
                <option value="LIMIT">Limit</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="default-quantity">Quantity (empty: ask every time)</Label>
              <Input id="default-quantity" type="number" min={1} step={1} value={draft.default_order_quantity ?? ''}
                     onChange={(e) => set('default_order_quantity', e.target.value ? Number(e.target.value) : null)} />
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="text-[15px] font-semibold text-[#18181B]">Confirmations, notifications &amp; privacy</h2>
          <div className="mt-2 divide-y divide-[#F4F4F5]">
            {SWITCHES.map(([key, name, help]) => (
              <div key={key} className="flex items-center justify-between gap-3 py-3">
                <div>
                  <Label htmlFor={key}>{name}</Label>
                  <p className="text-[11.5px] text-[#71717A]">{help}</p>
                </div>
                <Switch id={key} checked={draft[key]} onCheckedChange={(v) => set(key, v)} />
              </div>
            ))}
            <div className="flex items-center justify-between gap-3 py-3">
              <div>
                <p className="text-[13px] font-medium text-[#18181B]">Export trades</p>
                <p className="text-[11.5px] text-[#71717A]">Every trade of your account as a CSV file.</p>
              </div>
              <Button type="button" variant="outline" disabled={exporting} onClick={() => void exportTrades()}>
                {exporting ? 'Exporting…' : 'Export CSV'}
              </Button>
            </div>
          </div>
        </Card>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2.5">
        {save.isError && (
          <p role="alert" className="text-[12px] text-[#DC2626]">
            {errorText(save.error)}
          </p>
        )}
        <Button type="button" variant="outline" disabled={!changed} onClick={() => setDraft(saved)}>
          Discard changes
        </Button>
        <Button type="submit" disabled={!changed || save.isPending}>
          {save.isPending ? 'Saving…' : 'Save changes'}
        </Button>
      </div>
    </form>
  );
}
