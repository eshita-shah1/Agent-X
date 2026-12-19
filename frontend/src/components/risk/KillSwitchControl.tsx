import { useState } from 'react';
import { OctagonX, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { errorText } from '@/lib/api';
import { useKillSwitchMutation } from '@/hooks/useAgentQueries';

/** Engages or releases the account's kill switch; the reason is recorded by the backend. */
export function KillSwitchControl({ engaged, agentConfigured }: { engaged: boolean; agentConfigured: boolean }) {
  const change = useKillSwitchMutation();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');

  const close = () => {
    setOpen(false);
    setReason('');
    change.reset();
  };

  return (
    <>
      <Button variant={engaged ? 'outline' : 'dangerOutline'} size="sm" onClick={() => setOpen(true)}>
        {engaged ? <ShieldCheck className="h-3.5 w-3.5" /> : <OctagonX className="h-3.5 w-3.5" />}
        {engaged ? 'Release kill switch' : 'Kill switch'}
      </Button>

      <Dialog open={open} onOpenChange={(next) => !next && close()}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{engaged ? 'Release the kill switch?' : 'Engage the kill switch?'}</DialogTitle>
            <DialogDescription className="pt-1 leading-relaxed">
              {engaged
                ? 'New entries are allowed again by the risk engine. The agent does NOT restart by itself: resume or start it from the Dashboard. Orders cancelled by the kill switch are not re-submitted.'
                : 'Blocks every new entry, cancels all open orders and pauses the agent. Open positions are NOT sold: they stay visible and keep their stop-loss/take-profit monitoring. Releasing the switch does not restart the agent.'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label htmlFor="kill-reason">Reason (recorded)</Label>
            <Input id="kill-reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
            {change.isError && <p className="text-[12px] text-[#DC2626]">{errorText(change.error)}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button
              variant={engaged ? 'default' : 'destructive'}
              disabled={!reason.trim() || change.isPending}
              onClick={() =>
                change.mutate({ engage: !engaged, reason: reason.trim(), agentConfigured }, { onSuccess: close })
              }
            >
              {engaged ? 'Release kill switch' : 'Engage kill switch'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
