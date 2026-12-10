import type { ResourcePerson } from '@projo/shared';

export type LoadSort = { departmentDesc: boolean; month: number | null; descending: boolean };
export const defaultSort: LoadSort = { departmentDesc: false, month: null, descending: false };

export function groupLoad(people: ResourcePerson[], sort: LoadSort, fallback: string, onlyDiff: boolean) {
  const groups = new Map<string, { id: string; name: string; members: ResourcePerson[] }>();
  for (const person of people) {
    const id = person.departmentId ?? 'unassigned';
    const group = groups.get(id) ?? {
      id,
      name: person.department || fallback,
      members: [] as ResourcePerson[],
    };
    group.members.push(person);
    groups.set(id, group);
  }
  const { month, descending } = sort;
  const collator = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' });
  for (const { members } of groups.values()) {
    members.sort((a, b) => {
      if (month !== null) {
        const visible = (p: ResourcePerson) => p.eligible[month] && (!onlyDiff || p.totals[month] !== 100);
        const first = visible(a),
          second = visible(b);
        if (first !== second) return first ? -1 : 1;
        if (first && a.totals[month] !== b.totals[month])
          return (a.totals[month] - b.totals[month]) * (descending ? -1 : 1);
      }
      return (
        (collator.compare(a.name, b.name) || a.id.localeCompare(b.id)) *
        (month === null && descending ? -1 : 1)
      );
    });
  }
  return [...groups.values()].sort(
    (a, b) => (collator.compare(a.name, b.name) || a.id.localeCompare(b.id)) * (sort.departmentDesc ? -1 : 1),
  );
}
