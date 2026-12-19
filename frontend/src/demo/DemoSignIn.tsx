import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { api, errorText, saveToken } from '@/lib/api';
import { DEMO_LABEL } from '@/demo/mode';

let openedOnce = false;

/** Opens the one demo account: automatically on arrival, with a button after signing out. */
export function DemoSignIn() {
  const [error, setError] = useState<string | null>(null);
  const open = useCallback(() => {
    api.post<{ access_token: string }>('/demo/session').then((s) => saveToken(s.access_token), (e) => setError(errorText(e)));
  }, []);
  useEffect(() => {
    if (openedOnce) return;
    openedOnce = true;
    open();
  }, [open]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F9FAFB] p-5">
      <Card className="w-full max-w-sm p-6">
        <p className="text-[20px] font-semibold leading-none text-[#18181B]">AgentX</p>
        <h1 className="mt-4 text-[15px] font-semibold text-[#18181B]">{DEMO_LABEL}</h1>
        <p className="mt-1 text-[12.5px] text-[#52525B]">A past market session, replayed. No real money.</p>
        {error && <p role="alert" className="mt-3 text-[12px] text-[#DC2626]">{error}</p>}
        <Button className="mt-4 w-full" onClick={open}>Open the simulation</Button>
      </Card>
    </main>
  );
}
