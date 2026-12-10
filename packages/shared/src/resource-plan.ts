export type ResourceSalary = { from: string; to: string | null; amount: number; currency: string };
export type ResourcePerson = {
  id: string;
  name: string;
  roleId: string;
  role: string;
  department: string;
  departmentId: string | null;
  grade: string;
  status: string;
  hiredOn: string | null;
  leftOn: string | null;
  eligible: boolean[];
  totals: number[];
  salaries?: ResourceSalary[];
};
export type ResourceRow = {
  employeeId: string;
  months: number[];
  daily?: Record<string, number[]>;
  costs?: (number | null)[];
};
export type ResourceProject = {
  id: string;
  name: string;
  priority: number;
  rows: ResourceRow[];
  costs?: (number | null)[];
  limit?: number | null;
};
export type ResourcePlan = {
  year: number;
  owner: boolean;
  editable: boolean;
  financial: boolean;
  viewerFinancials?: boolean;
  employees: ResourcePerson[];
  projects: ResourceProject[];
  lastTransfer: string | null;
};
export type ResourceTransfer = {
  projectId: string;
  from: string;
  to: string;
  month: number;
  amount: number;
  reason: 'load' | 'budget';
  exact: boolean;
  sourceLoad: number;
  targetLoad: number;
  sourceCell: number;
  targetCell: number;
  budgetDelta?: number | null;
};
