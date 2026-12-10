import { useState } from 'react';
import type { ResourcePerson } from '@projo/shared';

export function PersonForm({
  person,
  owner,
  busy,
  saveDates,
  saveSalary,
}: {
  person: ResourcePerson;
  owner: boolean;
  busy: boolean;
  saveDates: (a: string, b: string) => void;
  saveSalary: (n: number, date: string) => void;
}) {
  const [hire, setHire] = useState(person.hiredOn ?? ''),
    [leave, setLeave] = useState(person.leftOn ?? '');
  const [salary, setSalary] = useState(''),
    [from, setFrom] = useState(new Date().toISOString().slice(0, 10));
  return (
    <article className="resource-person">
      <h3>{person.name}</h3>
      <p>
        {[person.department, person.grade, person.status === 'active' ? 'Работает' : 'Неактивен']
          .filter(Boolean)
          .join(' · ')}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          saveDates(hire, leave);
        }}
      >
        <label>
          Дата приёма
          <input
            type="date"
            disabled={!owner || busy}
            value={hire}
            onChange={(e) => setHire(e.target.value)}
            max={leave || undefined}
          />
        </label>
        <label>
          Дата увольнения
          <input
            type="date"
            disabled={!owner || busy}
            value={leave}
            min={hire || undefined}
            onChange={(e) => setLeave(e.target.value)}
          />
        </label>
        {owner && <button disabled={busy}>Сохранить даты</button>}
      </form>
      {person.salaries && (
        <>
          <h4>Оклады за период</h4>
          {person.salaries.length ? (
            <ul>
              {person.salaries.map((r) => (
                <li key={r.from + r.currency}>
                  С {r.from}
                  {r.to ? ' по ' + r.to : ''} · {r.amount.toLocaleString('ru-RU')} {r.currency}
                </li>
              ))}
            </ul>
          ) : (
            <p>Оклад не задан</p>
          )}
          {owner && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveSalary(Number(salary), from);
              }}
            >
              <label>
                Оклад, ₽
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={salary}
                  onChange={(e) => setSalary(e.target.value)}
                />
              </label>
              <label>
                Действует с
                <input type="date" required value={from} onChange={(e) => setFrom(e.target.value)} />
              </label>
              <button disabled={busy}>Сохранить оклад</button>
            </form>
          )}
        </>
      )}
    </article>
  );
}
