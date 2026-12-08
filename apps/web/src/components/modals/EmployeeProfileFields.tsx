import { DepartmentItem } from '../../api/client';
import { Role } from '../../pages/app-types';

type EmployeeProfileFieldsProps = {
  salaryCurrency: string;
  salaryStartDate: string;
  setSalaryStartDate: (date: string) => void;
  t: Record<string, string>;
  roles: Role[];
  departments: DepartmentItem[];
  gradeOptions: string[];
  fullName: string;
  email: string;
  roleId: string;
  departmentId: string;
  grade: string;
  status: string;
  salary: string;
  compactMeta?: boolean;
  setFullName: (value: string) => void;
  setEmail: (value: string) => void;
  setRoleId: (value: string) => void;
  setDepartmentId: (value: string) => void;
  setGrade: (value: string) => void;
  setStatus: (value: string) => void;
  setSalary: (value: string) => void;
};

export function EmployeeProfileFields({
  t,
  roles,
  departments,
  gradeOptions,
  fullName,
  email,
  roleId,
  departmentId,
  grade,
  status,
  salary,
  salaryStartDate, setSalaryStartDate, salaryCurrency,
  compactMeta = false,
  setFullName,
  setEmail,
  setRoleId,
  setDepartmentId,
  setGrade,
  setStatus,
  setSalary,
}: EmployeeProfileFieldsProps) {
  const emailPattern =
    /^(?=.{6,254}$)(?=.{1,64}@)(?!.*\.\.)[a-z0-9](?:[a-z0-9_%+-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9_%+-]*[a-z0-9])?)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/i;
  const emailValue = email.trim().toLowerCase();
  const isEmailValid = Boolean(emailValue) && emailPattern.test(emailValue);

  const departmentField = (
    <label>
      <span className="field-label optional">{t.department}</span>
      <select value={departmentId} onChange={(event) => setDepartmentId(event.target.value)}>
        <option value="">{t.selectDepartment}</option>
        {departments.map((department) => (
          <option key={department.id} value={department.id}>
            {department.name}
          </option>
        ))}
      </select>
    </label>
  );

  const roleField = (
    <label>
      <span className="field-label required">{t.role}</span>
      <select value={roleId} onChange={(event) => setRoleId(event.target.value)} required>
        <option value="">{t.selectRole}</option>
        {roles.map((role) => (
          <option key={role.id} value={role.id}>
            {role.name}
          </option>
        ))}
      </select>
    </label>
  );

  const gradeField = (
    <label>
      <span className="field-label optional">{t.grade}</span>
      <select value={grade} onChange={(event) => setGrade(event.target.value)}>
        <option value="">—</option>
        {gradeOptions.map((gradeOption) => (
          <option key={gradeOption} value={gradeOption}>
            {gradeOption}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <>
      <label>
        <span className="field-label required">{t.fullName}</span>
        <input
          value={fullName}
          placeholder={t.fullName}
          required
          onChange={(event) => setFullName(event.target.value)}
        />
      </label>
      <label>
        <span className="field-label optional">{t.email}</span>
        <input
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="name@example.com"
          value={email}
          maxLength={254}
          onChange={(event) => setEmail(event.target.value)}
        />
        {emailValue ? (
          <span className={isEmailValid ? 'field-status success' : 'field-status error'}>
            {isEmailValid ? t.uiStatusEmailValid : t.uiStatusEmailInvalid}
          </span>
        ) : null}
      </label>

      {compactMeta ? (
        <div className="employee-meta-compact">
          {departmentField}
          {roleField}
          {gradeField}
        </div>
      ) : (
        <>
          {roleField}
          {departmentField}
          {gradeField}
        </>
      )}

      <label>
        <span className="field-label required">{t.status}</span>
        <select value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="active">{t.statusActive}</option>
          <option value="inactive">{t.statusInactive}</option>
        </select>
      </label>
      <label>
        <span className="field-label optional">{t.salaryPerMonth} ({salaryCurrency})</span>
        <input
          type="number"
          min={0}
          step="0.01"
          placeholder="0"
          value={salary}
          onChange={(event) => setSalary(event.target.value)}
          onBlur={(event) => {
            const normalized = event.target.value.replace(',', '.').trim();
            if (!normalized) return;
            const parsed = Number(normalized);
            if (!Number.isFinite(parsed) || parsed <= 0) return;
            setSalary(String(Number(parsed.toFixed(2))));
          }}
        />
      </label>
      <label>{t.salaryEffectiveDate}<input type="date" required value={salaryStartDate} onChange={event => setSalaryStartDate(event.target.value)} /></label>
    </>
  );
}
