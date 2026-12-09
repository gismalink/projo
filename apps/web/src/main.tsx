import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './pages/App';
import { captureInvitation } from './invite-link';
import './styles/index.scss';

captureInvitation();

const buildVersion = import.meta.env.VITE_BUILD_VERSION;
async function checkRelease() {
  if (document.hidden || !buildVersion || buildVersion === 'dev') return;
  try {
    const [web, api] = await Promise.all([
      fetch('/version.json', { cache: 'no-store' }),
      fetch(`${import.meta.env.VITE_API_URL ?? '/api'}/health`, { cache: 'no-store' }),
    ]);
    if (!web.ok || !api.ok) return;
    const [{ version }, runtime] = await Promise.all([web.json(), api.json()]);
    if (version && version === runtime.version && version !== buildVersion) window.location.reload();
  } catch {
    // A rollout or a temporarily offline tab can be checked again on focus.
  }
}
window.addEventListener('focus', checkRelease);
void checkRelease();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
