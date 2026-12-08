import ExcelJS from 'devextreme-exceljs-fork';
import { BadRequestException } from '@nestjs/common';
import type { ResourcePlan, ResourceSalary } from '@projo/shared';
import { checkPercent, iso, round } from './monthly';
import { sumCosts } from './finance';

const ASSIGN = 'Задействования',
  CONTROL = 'Контроль сумм трудозатрат',
  PAY = 'Сотрудники-оклады';
const MONTHS = [
  'январь',
  'февраль',
  'март',
  'апрель',
  'май',
  'июнь',
  'июль',
  'август',
  'сентябрь',
  'октябрь',
  'ноябрь',
  'декабрь',
];
export const nameKey = (s: string) => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase('ru');
const bad = (msg: string): never => {
  throw new BadRequestException(msg);
};
type PayEntry = ResourceSalary;
type Person = {
  name: string;
  department: string;
  grade: string;
  hiredOn: string | null;
  leftOn: string | null;
  status: string;
  salaries: PayEntry[];
};
type InputProject = {
  name: string;
  priority: number;
  limit?: number;
  rows: Map<string, number[]>;
  daily: Map<string, Record<string, number[]>>;
};
export type WorkbookData = {
  employmentColumns: boolean;
  people: Map<string, Person>;
  projects: Map<string, InputProject>;
  assignments: number;
};
function scalar(cell: ExcelJS.Cell) {
  const v = cell.value;
  if (v && typeof v === 'object' && ('formula' in v || 'sharedFormula' in v)) return cell.result;
  return v;
}
function str(cell: ExcelJS.Cell) {
  const v = scalar(cell);
  return v == null ? '' : String(v).trim();
}
function num(cell: ExcelJS.Cell, required = true) {
  const v = scalar(cell);
  if (v === null || v === undefined || v === '') {
    if (required) bad('Нет значения в ' + cell.address);
    return null;
  }
  if (typeof v !== 'number' && typeof v !== 'string') return bad('Некорректное число в ' + cell.address);
  const n = typeof v === 'number' ? v : Number(v.replace(',', '.').replace(/\s|%/g, ''));
  if (!Number.isFinite(n)) return bad('Некорректное число в ' + cell.address);
  return n;
}
function percentage(c: ExcelJS.Cell, required = false) {
  const n = num(c, required) ?? 0;
  return round(typeof scalar(c) === 'number' && c.numFmt?.includes('%') ? n * 100 : n);
}
function date(c: ExcelJS.Cell) {
  const raw = scalar(c);
  if (raw == null || raw === '') return null;
  const s = raw instanceof Date ? iso(raw) : String(raw);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !Number.isFinite(Date.parse(s)) || iso(new Date(s)) !== s)
    return bad('Некорректная дата в ' + c.address);
  return s;
}
function getSheet(w: ExcelJS.Workbook, name: string) {
  const s = w.getWorksheet(name);
  if (!s) return bad('Отсутствует лист «' + name + '»');
  return s;
}
function monthsHeader(s: ExcelJS.Worksheet, first: number) {
  MONTHS.forEach((m, i) => {
    if (!nameKey(str(s.getCell(1, first + i))).startsWith(m))
      bad('Неверный месяц на листе «' + s.name + '», столбец ' + (first + i));
  });
}
export async function parseWorkbook(buffer: Buffer, year: number): Promise<WorkbookData> {
  const w = new ExcelJS.Workbook();
  try {
    await w.xlsx.load(buffer as unknown as Parameters<typeof w.xlsx.load>[0]);
  } catch {
    bad('Не удалось открыть XLSX');
  }
  const a = getSheet(w, ASSIGN),
    c = getSheet(w, CONTROL),
    s = getSheet(w, PAY);
  monthsHeader(a, 5);
  monthsHeader(c, 2);
  if (
    !/сотрудник|фио/i.test(str(s.getCell('A1'))) ||
    !/квалификац/i.test(str(s.getCell('B1'))) ||
    !/оклад|зарплат/i.test(str(s.getCell('C1')))
  )
    bad('Проверьте заголовки листа окладов');
  const people = new Map<string, Person>(),
    projects = new Map<string, InputProject>();
  s.eachRow((row, i) => {
    if (i === 1) return;
    const name = str(row.getCell(1)),
      key = nameKey(name);
    if (!name) return;
    const grade = str(row.getCell(2)),
      amount = num(row.getCell(3), false),
      from = date(row.getCell(4)) ?? year + '-01-01',
      to = date(row.getCell(5));
    const data = {
      name,
      grade,
      department: str(row.getCell(7)),
      hiredOn: date(row.getCell(8)),
      leftOn: date(row.getCell(9)),
      status: str(row.getCell(10)) || 'active',
    };
    const person = people.get(key) ?? { ...data, salaries: [] as PayEntry[] };
    if (
      person.grade !== grade ||
      person.hiredOn !== data.hiredOn ||
      person.leftOn !== data.leftOn ||
      person.status !== data.status ||
      person.department !== data.department
    )
      bad('Несовместимые записи сотрудника ' + name);
    if (data.leftOn && data.hiredOn && data.leftOn < data.hiredOn) bad('Проверьте даты работы ' + name);
    if (people.has(key) && (!str(row.getCell(4)) || person.salaries.some((r) => r.from === from)))
      bad('Неоднозначное ФИО в окладах: ' + name);
    if (amount !== null) {
      if (amount <= 0 || amount > 999999999999 || round(amount) !== amount || (to && to < from))
        bad('Некорректный оклад или период у ' + name);
      person.salaries.push({ from, to, amount, currency: str(row.getCell(6)) || 'RUB' });
    }
    people.set(key, person);
  });
  let active = '',
    assignments = 0;
  const sums = new Map<string, number[]>();
  a.eachRow((row, i) => {
    if (i === 1) return;
    active = str(row.getCell(1)) || active;
    const name = str(row.getCell(3)),
      priority = num(row.getCell(2), false);
    if (!name && !str(row.getCell(1))) return;
    if (!active) bad('Нет проекта в строке ' + i);
    const key = nameKey(active),
      project =
        projects.get(key) ??
        ({
          name: active,
          priority: priority ?? 1,
          rows: new Map<string, number[]>(),
          daily: new Map<string, Record<string, number[]>>(),
        } as InputProject);
    if (
      !Number.isInteger(project.priority) ||
      project.priority < 1 ||
      (priority !== null && priority !== project.priority)
    )
      bad('Проверьте приоритет проекта ' + active);
    const limit = num(row.getCell(19), false);
    if (limit !== null) {
      if (limit < 0 || limit > 999999999999 || (project.limit !== undefined && project.limit !== limit))
        bad('Проверьте лимит ' + active);
      project.limit = limit;
    }
    projects.set(key, project);
    if (!name) return;
    const who = nameKey(name),
      person = people.get(who);
    if (!person) return bad('В листе окладов отсутствует ' + name);
    const dept = str(row.getCell(4));
    if (dept && person.department && nameKey(dept) !== nameKey(person.department))
      bad('Разные отделы у ' + name);
    if (dept) person.department = dept;
    if (project.rows.has(who)) bad('Повтор назначения ' + active + ' / ' + name);
    const values = MONTHS.map((_, m) => {
      const v = percentage(row.getCell(5 + m));
      checkPercent(v);
      return v;
    });
    if (str(a.getCell('T1')) === 'Дневной профиль') project.daily.set(who, {});
    if (project.daily.has(who) && str(row.getCell(20))) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(str(row.getCell(20)));
      } catch {
        bad('Некорректный дневной профиль в строке ' + i);
      }
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed))
        return bad('Некорректный дневной профиль в строке ' + i);
      const daily: Record<string, number[]> = {};
      for (const [month, days] of Object.entries(parsed)) {
        if (
          !/^(?:[1-9]|1[0-2])$/.test(month) ||
          !Array.isArray(days) ||
          !days.length ||
          days.length > 31 ||
          days.some((v) => typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 100)
        )
          bad('Некорректный дневной профиль в строке ' + i);
        if (
          round(days.reduce((a: number, b: number) => a + b, 0) / days.length) === values[Number(month) - 1]
        )
          daily[month] = days;
      }
      project.daily.set(who, daily);
    }
    project.rows.set(who, values);
    assignments++;
    const total = sums.get(who) ?? Array(12).fill(0);
    values.forEach((v, m) => (total[m] = round(total[m] + v)));
    sums.set(who, total);
  });
  const checked = new Set<string>();
  c.eachRow((row, i) => {
    if (i === 1) return;
    const key = nameKey(str(row.getCell(1)));
    if (!key) return;
    if (!people.has(key) || checked.has(key)) bad('Неоднозначное ФИО в контроле: ' + str(row.getCell(1)));
    const person = people.get(key)!;
    const department = str(row.getCell(14));
    if (department && person.department && nameKey(department) !== nameKey(person.department))
      bad('Разные отделы у ' + person.name);
    if (department) person.department = department;
    checked.add(key);
    MONTHS.forEach((m, j) => {
      const cell = row.getCell(j + 2);
      if (scalar(cell) == null && cell.type === ExcelJS.ValueType.Formula)
        bad('Пересчитайте формулу ' + cell.address + ' перед импортом');
      if (percentage(cell) !== (sums.get(key)?.[j] ?? 0))
        bad('Расхождение на листе контроля: ' + str(row.getCell(1)) + ', ' + m);
    });
  });
  for (const [id, p] of people) if (!checked.has(id)) bad('В контроле отсутствует ' + p.name);
  if (!people.size || !projects.size) bad('В книге отсутствуют сотрудники или проекты');
  return {
    employmentColumns:
      str(s.getCell('H1')) === 'Дата приёма' &&
      str(s.getCell('I1')) === 'Дата увольнения' &&
      str(s.getCell('J1')) === 'Статус',
    people,
    projects,
    assignments,
  };
}

function addSheet(w: ExcelJS.Workbook, name: string, header: string[], widths: number[]) {
  const s = w.addWorksheet(name, {
    views: [{ state: 'frozen', ySplit: 1, xSplit: name === ASSIGN ? 4 : 1 }],
  });
  s.addRow(header);
  s.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  s.getRow(1).eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF35495E' } };
  });
  widths.forEach((width, i) => (s.getColumn(i + 1).width = width));
  return s;
}
export async function exportWorkbook(plan: ResourcePlan) {
  const w = new ExcelJS.Workbook();
  const money = (v: (number | null)[]) => sumCosts(v);
  const fin = plan.financial;
  const a = addSheet(
    w,
    ASSIGN,
    [
      'Проект',
      'Приоритет',
      'Сотрудник',
      'Отдел',
      ...MONTHS.map((m) => m + ', %'),
      ...(fin ? ['Затраты на сотрудника, ₽', 'Бюджет проекта, ₽', 'Лимит, ₽', 'Дневной профиль'] : []),
    ],
    [28, 12, 30, 24, ...Array(12).fill(12), ...(fin ? [26, 24, 20] : [])],
  );
  if (fin) a.getColumn(20).hidden = true;
  const c = addSheet(w, CONTROL, ['Сотрудник', ...MONTHS, 'Отдел'], [30, ...Array(12).fill(12), 24]);
  const people = new Map(plan.employees.map((e) => [e.id, e]));
  for (const project of plan.projects) {
    if (!project.rows.length)
      a.addRow([
        project.name,
        project.priority,
        ...Array(14).fill(null),
        ...(fin ? [null, 0, project.limit] : []),
      ]);
    for (const row of project.rows) {
      const person = people.get(row.employeeId)!;
      a.addRow([
        project.name,
        project.priority,
        person.name,
        person.department,
        ...row.months,
        ...(fin
          ? [
              money(row.costs!),
              money(project.costs!),
              project.limit,
              row.daily ? JSON.stringify(row.daily) : null,
            ]
          : []),
      ]);
    }
  }
  for (const p of plan.employees) {
    const row = c.addRow([p.name, ...p.totals, p.department]);
    p.totals.forEach((value, i) => {
      const col = a.getColumn(i + 5).letter;
      const end = Math.max(2, a.rowCount);
      // SUMIF wildcard characters in employee names must be treated literally.
      const criteria = 'SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(A' + row.number + ',"~","~~"),"*","~*"),"?","~?")';
      row.getCell(i + 2).value = {
        formula:
          "SUMIF('" +
          ASSIGN +
          "'!$C$2:$C$" +
          end +
          ',' +
          criteria +
          ",'" +
          ASSIGN +
          "'!" +
          col +
          '$2:' +
          col +
          '$' +
          end +
          ')',
        result: value,
      };
    });
  }
  if (fin) {
    const s = addSheet(
      w,
      PAY,
      [
        'Сотрудник',
        'Квалификация',
        'Зарплата, р',
        'Действует с',
        'Действует по',
        'Валюта',
        'Отдел',
        'Дата приёма',
        'Дата увольнения',
        'Статус',
      ],
      [30, 18, 18, 16, 16, 12, 22, 18, 18, 14],
    );
    for (const p of plan.employees) {
      const rates = p.salaries?.length ? p.salaries : [null];
      for (const r of rates)
        s.addRow([
          p.name,
          p.grade,
          r?.amount ?? null,
          r?.from ?? null,
          r?.to ?? null,
          r?.currency ?? null,
          p.department,
          p.hiredOn,
          p.leftOn,
          p.status,
        ]);
    }
  }
  return Buffer.from(await w.xlsx.writeBuffer());
}
