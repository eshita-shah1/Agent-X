import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SESSION_EVENT, loadToken, saveToken, type SessionChange } from '@/lib/api';
import { accountApi } from '@/services/auth';

export function useSession(): SessionChange {
  const [session, setSession] = useState<SessionChange>(() => ({ token: loadToken(), expired: false }));
  useEffect(() => {
    const sync = (e: Event) => setSession((e as CustomEvent<SessionChange>).detail);
    window.addEventListener(SESSION_EVENT, sync);
    return () => window.removeEventListener(SESSION_EVENT, sync);
  }, []);
  return session;
}

// The access token for this browser tab (sessionStorage), shared by every panel that talks to the backend.
export function useSessionToken(): [string | null, (token: string | null) => void] {
  return [useSession().token, saveToken];
}

export const useMe = () => useQuery({ queryKey: ['me'], queryFn: accountApi.me, staleTime: Infinity });

export const useAccount = () => useQuery({ queryKey: ['account'], queryFn: accountApi.account, staleTime: Infinity });

export const usePreferences = () =>
  useQuery({ queryKey: ['preferences'], queryFn: accountApi.preferences, staleTime: Infinity });

export function useSavePreferences() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: accountApi.savePreferences,
    onSuccess: (saved) => client.setQueryData(['preferences'], saved), // what the backend stored
  });
}
