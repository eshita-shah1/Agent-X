import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { selectClass } from '@/components/journal/EntryForm';
import { errorText } from '@/lib/api';
import { useAgentConfigQuery, useSaveAgentConfigMutation } from '@/hooks/useAgentQueries';
import { useStrategyCatalogue } from '@/hooks/useBacktests';
import { useQuotes } from '@/hooks/useTrading';
import type { AgentConfig } from '@/types/agent';
import type { Candidate, Quote, StrategyCatalogue } from '@/types/api';

/** What the agent trades. The backend validates and versions it; it decides from which session it applies. */
export function AgentConfigDialog({ onClose }: { onClose: () => void }) {
  const config = useAgentConfigQuery();
  const catalogue = useStrategyCatalogue();
  const board = useQuotes();
  const failure = config.error ?? catalogue.error ?? board.error;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Configure the agent</DialogTitle>
          <DialogDescription className="pt-1 leading-relaxed">
            Strategies run with their approved parameters. Your risk limits apply to every order the agent submits.
          </DialogDescription>
        </DialogHeader>
        {failure && <p className="text-[12px] text-[#DC2626]">{errorText(failure)}</p>}
        {config.data !== undefined && catalogue.data && board.data ? (
          <ConfigForm saved={config.data} catalogue={catalogue.data} quotes={board.data.quotes} onClose={onClose} />
        ) : (
          !failure && <p className="text-[12px] text-[#71717A]">Loading the saved configuration…</p>
        )}
      </DialogContent>
    </Dialog>
  );
}

interface ConfigFormProps {
  saved: AgentConfig | null;
  catalogue: StrategyCatalogue;
  quotes: Quote[];
  onClose: () => void;
}

function ConfigForm({ saved, catalogue, quotes, onClose }: ConfigFormProps) {
  const save = useSaveAgentConfigMutation();
  const [mode, setMode] = useState(saved?.selection_mode ?? 'REGIME_PRIORITY');
  const [instruments, setInstruments] = useState<number[]>(saved?.instrument_ids ?? []);
  // Candidates in priority order; parameters saved earlier are kept as they are.
  const [candidates, setCandidates] = useState<Candidate[]>(
    [...(saved?.candidates ?? [])].sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0))
  );
  const [warmup, setWarmup] = useState(String(saved?.warmup_sessions ?? catalogue.engine.default_warmup_sessions));
  const pinned = mode === 'PINNED';
  const chosen = pinned ? candidates.slice(0, 1) : candidates;

  const toggleInstrument = (id: number) =>
    setInstruments((ids) => (ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]));
  const toggleStrategy = (id: string) =>
    setCandidates((list) => {
      if (chosen.some((c) => c.strategy_id === id)) return list.filter((c) => c.strategy_id !== id);
      const added = { config_id: id, strategy_id: id, params: {} };
      return pinned ? [added] : [...list, added];
    });

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    save.mutate(
      {
        instrument_ids: instruments,
        mode,
        candidates: chosen.map(({ config_id, strategy_id, params }, i) => ({
          config_id,
          strategy_id,
          params: params ?? {},
          priority: pinned ? null : i + 1,
        })),
        warmup_sessions: Number(warmup),
      },
      { onSuccess: onClose }
    );
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <fieldset>
        <legend className="text-[12.5px] font-medium text-[#18181B]">Instruments</legend>
        <div className="mt-1.5 grid max-h-44 grid-cols-2 gap-1.5 overflow-y-auto rounded-lg border border-[#E4E4E7] p-2.5">
          {quotes.map((q) => (
            <label key={q.instrument_id} className="flex items-center gap-2 text-[12.5px] text-[#18181B]">
              <input type="checkbox" checked={instruments.includes(q.instrument_id)}
                     onChange={() => toggleInstrument(q.instrument_id)} />
              {q.symbol}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="space-y-1">
        <Label htmlFor="agent-mode">Strategy selection</Label>
        <select id="agent-mode" className={selectClass} value={mode} onChange={(e) => setMode(e.target.value)}>
          <option value="REGIME_PRIORITY">By market regime, in priority order</option>
          <option value="PINNED">One fixed strategy</option>
        </select>
      </div>

      <fieldset>
        <legend className="text-[12.5px] font-medium text-[#18181B]">
          {pinned ? 'Strategy' : 'Strategies (tick them in priority order)'}
        </legend>
        <div className="mt-1.5 space-y-1.5">
          {catalogue.strategies.map((s) => {
            const position = chosen.findIndex((c) => c.strategy_id === s.strategy_id);
            return (
              <label key={s.strategy_id} className="flex items-start gap-2 text-[12.5px] text-[#18181B]">
                <input type={pinned ? 'radio' : 'checkbox'} className="mt-0.5" checked={position >= 0}
                       onChange={() => toggleStrategy(s.strategy_id)} />
                <span>
                  {s.strategy_id}
                  {!pinned && position >= 0 && <span className="text-[#71717A]"> · priority {position + 1}</span>}
                  <span className="block text-[11px] text-[#71717A]">{s.description}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="space-y-1">
        <Label htmlFor="agent-warmup">Warm-up sessions (history read before the first decision)</Label>
        <Input id="agent-warmup" type="number" min={0} max={catalogue.engine.max_warmup_sessions} required
               value={warmup} onChange={(e) => setWarmup(e.target.value)} />
      </div>

      {save.isError && <p role="alert" className="text-[12px] text-[#DC2626]">{errorText(save.error)}</p>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={save.isPending || instruments.length === 0 || chosen.length === 0}>
          {save.isPending ? 'Saving…' : 'Save configuration'}
        </Button>
      </DialogFooter>
    </form>
  );
}
