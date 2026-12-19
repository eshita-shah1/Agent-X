import { api, apiRequest, saveToken } from '@/lib/api';
import type { Account, Preferences, User } from '@/types/api';

export async function login(email: string, password: string): Promise<void> {
  const data = await apiRequest<{ access_token: string }>('/auth/login', {
    method: 'POST',
    body: { email, password },
    token: null,
  });
  saveToken(data.access_token);
}

export async function register(email: string, password: string, initialCapital: string): Promise<void> {
  await apiRequest('/auth/register', {
    method: 'POST',
    body: { email, password, initial_capital: initialCapital },
    token: null,
  });
  await login(email, password);
}

/** Ends every session of the user on the backend, then this tab's. The tab signs out even if the backend is down. */
export async function logout(): Promise<void> {
  try {
    await api.post('/auth/logout');
  } finally {
    saveToken(null);
  }
}

export const accountApi = {
  me: () => api.get<User>('/auth/me'),
  account: () => api.get<Account>('/account'),
  preferences: () => api.get<Preferences>('/settings'),
  savePreferences: (body: Preferences) => api.put<Preferences>('/settings', body),
};
