const key = 'projo.pendingInvitation';

// Keep the code out of the SSO return URL. Local login also works with storage disabled.
function invitationStorage() {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

const storage = invitationStorage();
let pending = storage?.getItem(key) ?? null;

export function captureInvitation() {
  const params = new URLSearchParams(window.location.hash.slice(1));
  if (!params.has('invite')) return;
  const code = params.get('invite') ?? '';
  pending = code;
  try {
    storage?.setItem(key, code);
  } catch {
    storage?.removeItem(key);
  }
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
}

export function hasInvitation() {
  return pending !== null;
}

export function takeInvitation() {
  const code = pending;
  pending = null;
  storage?.removeItem(key);
  return code;
}

export function invitationUrl(code: string) {
  const url = new URL(window.location.pathname, window.location.origin);
  url.hash = new URLSearchParams({ invite: code }).toString();
  return url.href;
}
