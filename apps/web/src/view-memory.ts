import type { ActiveTab } from './pages/app-types';

const key = 'projo.view.v1';

export type PlanPosition = {
  pageTop?: number;
  projectsTop?: number;
  benchTop?: number;
  tableTop?: number;
  tableLeft?: number;
  employee?: string;
  department?: string;
  departmentId?: string | null;
  roles?: string[];
  onlyDiff?: boolean;
  loadSort?: import('./components/resource-plan/load-groups').LoadSort;
  step?: 1 | 7 | 30;
  columns?: boolean;
};

type SavedView = {
  userId: string;
  workspaceId: string;
  tab: ActiveTab;
  resources: boolean;
  year: number;
  expanded: string[];
  order: string[];
  position: PlanPosition;
  fromHome: boolean;
};

export function saveView(view: SavedView | null) {
  try {
    if (view) sessionStorage.setItem(key, JSON.stringify(view));
    else sessionStorage.removeItem(key);
  } catch {
    // Navigation still works when browser storage is unavailable.
  }
}

function ids(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(id => typeof id === 'string');
}

export function readView(userId: string): SavedView | null {
  try {
    const view = JSON.parse(sessionStorage.getItem(key) ?? 'null') as SavedView | null;
    if (!view || view.userId !== userId || !userId || typeof view.workspaceId !== 'string' || !view.workspaceId) return null;
    if (!['timeline', 'personnel', 'roles', 'instruction', 'admin'].includes(view.tab)) return null;
    if (!Number.isInteger(view.year) || view.year < 1900 || view.year > 2200) return null;
    if (typeof view.resources !== 'boolean' || typeof view.fromHome !== 'boolean') return null;
    if (!ids(view.expanded) || !ids(view.order) || !view.position || typeof view.position !== 'object') return null;
    if (Array.isArray(view.position) || new Set(view.order).size !== view.order.length) return null;
    const { employee, department, departmentId, onlyDiff, columns } = view.position;
    if ([employee, department, departmentId].some(value => value != null && typeof value !== 'string')) return null;
    if ([onlyDiff, columns].some(value => value !== undefined && typeof value !== 'boolean')) return null;
    const sort = view.position.loadSort;
    if (sort !== undefined && (!sort || typeof sort.departmentDesc !== 'boolean' || typeof sort.descending !== 'boolean'
      || (sort.month !== null && (!Number.isInteger(sort.month) || sort.month < 0 || sort.month > 11)))) delete view.position.loadSort;
    if (view.position.roles !== undefined && !ids(view.position.roles)) return null;
    if (view.position.step !== undefined && ![1, 7, 30].includes(view.position.step)) return null;
    return view;
  } catch {
    return null;
  }
}
