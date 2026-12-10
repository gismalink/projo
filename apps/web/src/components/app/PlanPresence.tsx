import { useEffect, useState } from 'react';
import { api, type PlanVisitor } from '../../api/client';
import { Collaboration } from './Collaboration';
import { Icon } from '../Icon';
import { toInitials } from '../initials';

const colors = ['#2455ad', '#08776d', '#a13f6c', '#6a49aa', '#9c501b', '#28677c'];

function avatarColor(id: string) {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return colors[hash % colors.length];
}

export function PlanPresence({ token, t }: { token: string; t: Record<string, string> }) {
  const [id] = useState(()=>crypto.randomUUID());
  const [visitors, setVisitors] = useState<PlanVisitor[]>([]);

  useEffect(() => {
    let tabId: string | undefined;
    let timer: number;

    async function refresh(id: string) {
      try {
        const people = await api.visitPlan(id, token);
        if (id === tabId) setVisitors(people);
      } catch {
        if (id === tabId) setVisitors([]);
      }
      if (id === tabId) timer = window.setTimeout(() => refresh(id), 6000);
    }

    function leave() {
      window.clearTimeout(timer);
      if (!tabId) return;
      void api.leavePlan(tabId, token).catch(() => {
        // The server also expires a tab if the browser closed offline.
      });
      tabId = undefined;
    }

    function sync() {
      if (document.hidden) {
        leave();
        setVisitors([]);
      } else if (!tabId) {
        tabId = id;
        void refresh(tabId);
      }
    }

    timer = window.setTimeout(sync, 0);
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('pageshow', sync);
      leave();
    };
  }, [token,id]);


  return (
    <><Collaboration token={token} tabId={id}/>
    <ul className="plan-presence" aria-label={t.viewingPlan}>
      {visitors.map(({ userId, fullName, canEdit }) => {
        const label = fullName + ' · ' + (canEdit ? t.presenceEdit : t.presenceView);
        return (
          <li key={userId} style={{ backgroundColor: avatarColor(userId) }} aria-label={label} data-tooltip={label} tabIndex={0}>
            {toInitials(fullName) || '?'}
            <span className="plan-presence-role">
              <Icon name={canEdit ? 'edit' : 'eye'} size={12} />
            </span>
          </li>
        );
      })}
    </ul></>
  );
}
