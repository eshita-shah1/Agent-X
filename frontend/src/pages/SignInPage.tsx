import { useState } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { errorText } from '@/lib/api';
import { login, register } from '@/services/auth';

/** The only page of a signed-out tab: sign in, or create an account with its own virtual capital. */
export function SignInPage({ expired }: { expired: boolean }) {
  const [creating, setCreating] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [capital, setCapital] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (creating) await register(email, password, capital);
      else await login(email, password);
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F9FAFB] p-5">
      <Card className="w-full max-w-sm p-6">
        <p className="text-[20px] font-semibold leading-none tracking-tight text-[#18181B]">AgentX</p>
        <p className="mt-1 text-[9.5px] font-medium uppercase tracking-[0.14em] text-[#71717A]">PAPER TRADING</p>
        <h1 className="mt-5 text-[15px] font-semibold text-[#18181B]">{creating ? 'Create an account' : 'Sign in'}</h1>
        {expired && !error && (
          <p role="status" className="mt-1 text-[12px] text-[#B45309]">
            Your session has ended. Sign in again to continue.
          </p>
        )}
        <form onSubmit={submit} className="mt-4 space-y-3">
          <div className="space-y-1">
            <Label htmlFor="auth-email">Email</Label>
            <Input id="auth-email" type="email" autoComplete="username" value={email} required
                   onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="auth-password">Password</Label>
            <Input id="auth-password" type="password" value={password} required
                   autoComplete={creating ? 'new-password' : 'current-password'}
                   onChange={(e) => setPassword(e.target.value)} />
            {creating && <p className="text-[11px] text-[#71717A]">At least 12 characters.</p>}
          </div>
          {creating && (
            <div className="space-y-1">
              <Label htmlFor="auth-capital">Virtual starting capital (INR)</Label>
              <Input id="auth-capital" type="number" min="0.01" step="0.01" value={capital} required
                     onChange={(e) => setCapital(e.target.value)} />
              <p className="text-[11px] text-[#71717A]">Simulated money. It cannot be changed later.</p>
            </div>
          )}
          {error && <p role="alert" className="text-[12px] text-[#DC2626]">{error}</p>}
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? 'Please wait…' : creating ? 'Create account' : 'Sign in'}
          </Button>
        </form>
        <Button variant="ghost" size="sm" className="mt-3 w-full"
                onClick={() => { setCreating(!creating); setError(null); }}>
          {creating ? 'I already have an account' : 'Create an account'}
        </Button>
      </Card>
    </main>
  );
}
