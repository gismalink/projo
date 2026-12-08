import type { LoginResponse } from './client';

let activeSession: LoginResponse | null = null;
let sessionRequests = new AbortController();

export function setApiSession(next: LoginResponse | null) {
  sessionRequests.abort();
  sessionRequests = new AbortController();
  activeSession = next;
}

export function sessionIsCurrent(token: string) {
  return activeSession?.accessToken === token;
}

export function canReadRates(token: string) {
  if (!sessionIsCurrent(token)) return false;
  const role = activeSession?.user.workspaceRole ?? activeSession?.user.role;
  return role === 'ADMIN' || role === 'FINANCE';
}

export function requestSignal(token?: string, binding = false) {
  if (token && !sessionIsCurrent(token) && !(binding && !activeSession)) {
    throw new DOMException('Session changed', 'AbortError');
  }
  return sessionRequests.signal;
}
