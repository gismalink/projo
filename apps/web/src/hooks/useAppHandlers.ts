import { useEffect, useRef } from 'react';
import { api, ApiError, ProjectDetail, canReadRates, sessionIsCurrent } from '../api/client';
import { MONTHLY_HOURS, TOAST_AUTO_DISMISS_MS, TOAST_ID_RANDOM_RANGE } from '../constants/app.constants';
import { Toast } from '../pages/app-types';
import { withDepartmentColors } from './department-colors';
import { roleColorOrDefault } from './app-helpers';
import { createAssignmentsHandlers } from './handlers/assignments.handlers';
import { createAuthHandlers } from './handlers/auth.handlers';
import { createPersonnelHandlers } from './handlers/personnel.handlers';
import { createProjectsHandlers } from './handlers/projects.handlers';
import { createTimelineHandlers } from './handlers/timeline.handlers';
import { AppState } from './useAppState';

type Params = {
  state: AppState;
  t: Record<string, string>;
  errorText: Record<string, string>;
};

export function useAppHandlers({ state, t, errorText }: Params) {
  const timelineRequest = useRef(0);
  const calendarRequest = useRef(0);
  const switchSequence = useRef(0);
  function pushToast(message: string) {
    const toast: Toast = { id: Date.now() + Math.floor(Math.random() * TOAST_ID_RANDOM_RANGE), message };
    state.setToasts((prev) => [...prev, toast]);
    setTimeout(() => {
      state.setToasts((prev) => prev.filter((item) => item.id !== toast.id));
    }, TOAST_AUTO_DISMISS_MS);
  }

  function setAssignmentEditorFromDetail(detail: ProjectDetail, assignmentId?: string) {
    if (detail.assignments.length === 0) {
      state.setEditAssignmentId('');
      state.setEditAssignmentStartDate('');
      state.setEditAssignmentEndDate('');
      state.setEditAssignmentPercent(0);
      return;
    }

    const picked = assignmentId ? detail.assignments.find((assignment) => assignment.id === assignmentId) : null;
    if (!picked) {
      state.setEditAssignmentId('');
      state.setEditAssignmentStartDate('');
      state.setEditAssignmentEndDate('');
      state.setEditAssignmentPercent(0);
      return;
    }

    state.setEditAssignmentId(picked.id);
    state.setEditAssignmentStartDate(new Date(picked.assignmentStartDate).toISOString().slice(0, 10));
    state.setEditAssignmentEndDate(new Date(picked.assignmentEndDate).toISOString().slice(0, 10));
    state.setEditAssignmentPercent(Number(picked.allocationPercent));
  }

  async function loadProjectDetail(authToken: string, projectId: string, preserveEditor = true) {
    const sequence=timelineRequest.current;
    const detail = await api.getProject(projectId, authToken);
    if(!sessionIsCurrent(authToken) || sequence!==timelineRequest.current) return;
    state.setProjectDetails((prev) => ({
      ...prev,
      [projectId]: detail,
    }));
    state.setExpandedProjectIds((prev) => (prev.includes(projectId) ? prev : [...prev, projectId]));
    state.setSelectedProjectId(projectId);
    state.setSelectedProjectDetail(detail);

    if (preserveEditor) {
      setAssignmentEditorFromDetail(detail, state.editAssignmentId);
    } else {
      setAssignmentEditorFromDetail(detail);
    }
  }

  async function refreshTimelineYearData(authToken: string, year: number, timelineDataArg?: typeof state.timeline, sequence = ++timelineRequest.current) {
    const [timelineData, details, assignments] = timelineDataArg ? [timelineDataArg, null, null] : await Promise.all([
      api.getTimelineYear(year, authToken), api.getYearDetails(year, authToken), api.getAssignments(authToken),
    ]);
    if (!sessionIsCurrent(authToken) || sequence !== timelineRequest.current) return;
    if (assignments) state.setAssignments(assignments);
    if (details) state.setProjectDetails(prev => ({
      ...prev, ...Object.fromEntries(details.map(detail => [detail.id, detail])),
    }));
    state.setTimeline(timelineData);

    const calendarSequence=++calendarRequest.current;
    const [calendarYearResult, calendarHealthResult] = await Promise.allSettled([
      api.getCalendarYear(year, authToken),
      api.getCalendarHealth(authToken),
    ]);
    if (!sessionIsCurrent(authToken) || calendarSequence !== calendarRequest.current) return;
    if (calendarYearResult.status === 'fulfilled') {
      state.setCalendarDays(calendarYearResult.value.days);
    } else {
      state.setCalendarDays([]);
    }
    if (calendarHealthResult.status === 'fulfilled') {
      state.setCalendarHealth(calendarHealthResult.value);
    } else {
      state.setCalendarHealth(null);
    }

    if (sequence !== timelineRequest.current) return;
    state.setTimelineOrder((prev) => {
      const ids = timelineData.map((row) => row.id);
      const kept = prev.filter((id) => ids.includes(id));
      const appended = ids.filter((id) => !kept.includes(id));
      return [...kept, ...appended];
    });
  }

  async function refreshData(authToken: string, year: number, preferredProjectId?: string) {
    const sequence = ++timelineRequest.current;
    const [rolesData, skillsData, departmentsData, teamTemplatesData, employeesData, vacationsData, assignmentsData, projectsData, timelineData, costRatesData] =
      await Promise.all([
        api.getRoles(authToken),
        api.getSkills(authToken),
        api.getDepartments(authToken),
        api.getTeamTemplates(authToken),
        api.getEmployees(authToken),
        api.getVacations(authToken),
        api.getAssignments(authToken),
        api.getProjects(authToken),
        api.getTimelineYear(year, authToken),
        canReadRates(authToken) ? api.getCostRates(authToken).catch(error => {
          if (error instanceof ApiError && error.status === 403) return [];
          throw error;
        }) : [],
      ]);

    if (!sessionIsCurrent(authToken) || sequence !== timelineRequest.current) return;
    const nextRoles = rolesData as typeof state.roles;
    const nextSkills = skillsData as typeof state.skills;
    const nextDepartments = withDepartmentColors(departmentsData);
    const nextTeamTemplates = teamTemplatesData as typeof state.teamTemplates;
    const nextEmployees = employeesData as typeof state.employees;
    const nextVacations = vacationsData as typeof state.vacations;
    const nextAssignments = assignmentsData as typeof state.assignments;
    const nextProjects = projectsData as typeof state.projects;

    state.setRoles(nextRoles);
    state.setSkills(nextSkills);
    state.setDepartments(nextDepartments);
    state.setTeamTemplates(nextTeamTemplates);
    state.setEmployees(nextEmployees);
    state.setVacations(nextVacations);
    state.setAssignments(nextAssignments);
    state.setProjects(nextProjects);
    await refreshTimelineYearData(authToken, year, timelineData, sequence);

    if (!sessionIsCurrent(authToken) || sequence !== timelineRequest.current) return;
    const now = new Date();
    const employeeSalaryById: Record<string, number> = {};
    const currencies: Record<string, string> = {};
    const activePersonalRates = costRatesData
      .filter((rate) => Boolean(rate.employeeId))
      .filter((rate) => {
        const validFrom = new Date(rate.validFrom);
        const validTo = rate.validTo ? new Date(rate.validTo) : null;
        return validFrom <= now && (!validTo || validTo >= now);
      })
      .sort((left, right) => new Date(right.validFrom).getTime() - new Date(left.validFrom).getTime());

    for (const rate of activePersonalRates) {
      const employeeId = rate.employeeId;
      if (!employeeId) continue;
      if (employeeSalaryById[employeeId] !== undefined) continue;
      const hourly = Number(rate.amountPerHour);
      if (rate.amountPerMonth == null && (!Number.isFinite(hourly) || hourly <= 0)) continue;
      currencies[employeeId] = rate.currency;
      employeeSalaryById[employeeId] = rate.amountPerMonth == null ? Math.round(hourly * MONTHLY_HOURS) : Number(rate.amountPerMonth);
    }

    state.setSalaryCurrency(currencies);
    state.setEmployeeSalaryById(employeeSalaryById);

    state.setRoleColorDrafts((prev) => {
      const next = { ...prev };
      for (const role of nextRoles) {
        if (!next[role.id]) next[role.id] = roleColorOrDefault(role.colorHex);
      }
      return next;
    });

    if (!state.employeeRoleId && nextRoles[0]) state.setEmployeeRoleId(nextRoles[0].id);
    if (!state.employeeDepartmentId && nextDepartments[0]) state.setEmployeeDepartmentId(nextDepartments[0].id);
    if (!state.vacationEmployeeId && nextEmployees[0]) state.setVacationEmployeeId(nextEmployees[0].id);
    if (!state.assignmentProjectId && nextProjects[0]) state.setAssignmentProjectId(nextProjects[0].id);
    if (!state.assignmentEmployeeId && nextEmployees[0]) state.setAssignmentEmployeeId(nextEmployees[0].id);

    const knownProjectIds = new Set(nextProjects.map((project) => project.id));
    const timelineProjectIds = timelineData.map((row) => row.id).filter((id) => knownProjectIds.has(id));
    const expandedIds = state.expandedProjectIds.filter((id) => knownProjectIds.has(id));
    const shouldLoadPreferred =
      Boolean(preferredProjectId) &&
      Boolean(
        (preferredProjectId && expandedIds.includes(preferredProjectId)) ||
          (preferredProjectId && state.projectDetails[preferredProjectId]) ||
          preferredProjectId === state.selectedProjectId,
      );
    const expandedAndPreferredIds = shouldLoadPreferred && preferredProjectId
      ? Array.from(new Set([...expandedIds, preferredProjectId]))
      : expandedIds;
    const kpiIdsToLoad = timelineProjectIds;
    const idsToLoad = Array.from(new Set([...expandedAndPreferredIds, ...kpiIdsToLoad]));

    if (idsToLoad.length === 0) {
      state.setExpandedProjectIds(prev=>prev.filter(id=>knownProjectIds.has(id)));
      state.setSelectedProjectId('');
      state.setSelectedProjectDetail(null);
      state.setEditAssignmentId('');
      return;
    }

    const yearDetails = kpiIdsToLoad.length ? await api.getYearDetails(year, authToken) : [];
    const loadedIds = new Set(yearDetails.map(item => item.id));
    const remaining = idsToLoad.filter(id => !loadedIds.has(id));
    const details = [...yearDetails, ...await Promise.all(remaining.map(id => api.getProject(id, authToken)))];
    if (!sessionIsCurrent(authToken) || sequence !== timelineRequest.current) return;
    const detailsMap: Record<string, ProjectDetail> = {};
    for (const detail of details) detailsMap[detail.id] = detail;

    state.setExpandedProjectIds(prev=>prev.filter(id=>knownProjectIds.has(id)));
    state.setProjectDetails((prev) => {
      const retained: Record<string, ProjectDetail> = {};
      for (const [projectId, detail] of Object.entries(prev)) {
        if (knownProjectIds.has(projectId)) {
          retained[projectId] = detail;
        }
      }
      return {
        ...retained,
        ...detailsMap,
      };
    });

    const preferredActive =
      preferredProjectId && (detailsMap[preferredProjectId] || state.projectDetails[preferredProjectId])
        ? preferredProjectId
        : undefined;
    const nextActive =
      preferredActive ??
      (state.selectedProjectId && (detailsMap[state.selectedProjectId] || state.projectDetails[state.selectedProjectId])
        ? state.selectedProjectId
        : expandedAndPreferredIds[0] ?? '');
    const nextDetail = nextActive ? (detailsMap[nextActive] ?? state.projectDetails[nextActive] ?? null) : null;
    state.setSelectedProjectId(nextActive);
    state.setSelectedProjectDetail(nextDetail);
    if (nextDetail) {
      setAssignmentEditorFromDetail(nextDetail, state.editAssignmentId || undefined);
    } else {
      state.setEditAssignmentId('');
    }
  }

  // Read all views for one revision without resetting selection, filters or open editors.
  async function syncPlan(token: string, year: number) {
    const sequence = ++timelineRequest.current;
    const [timeline, details, assignments, projects, employees, roles, departments, vacations] = await Promise.all(
      [
        api.getTimelineYear(year, token),
        api.getYearDetails(year, token),
        api.getAssignments(token),
        api.getProjects(token),
        api.getEmployees(token),
        api.getRoles(token),
        api.getDepartments(token),
        api.getVacations(token),
      ],
    );
    if (!sessionIsCurrent(token) || sequence !== timelineRequest.current) return;
    const byId = Object.fromEntries(details.map((p) => [p.id, p]));
    const all = projects as typeof state.projects;
    const ids = new Set(all.map((p) => p.id));
    state.setTimeline(timeline);
    state.setAssignments(assignments);
    state.setProjects(all);
    state.setEmployees(employees as typeof state.employees);
    state.setRoles(roles as typeof state.roles);
    state.setDepartments(withDepartmentColors(departments));
    state.setVacations(vacations as typeof state.vacations);
    state.setExpandedProjectIds((prev) => prev.filter((id) => ids.has(id)));
    state.setProjectDetails(byId);
    state.setSelectedProjectDetail((prev) => (prev ? (byId[prev.id] ?? null) : null));
    state.setTimelineOrder((prev) => {
      const visible = new Set(timeline.map((row) => row.id));
      return [...prev.filter((id) => visible.has(id)), ...Array.from(visible).filter((id) => !prev.includes(id))];
    });
  }

  useEffect(() => {
    const token = state.token;
    if (!token) return;
    let retry: number | undefined;
    const changed = () => {
      clearTimeout(retry);
      void syncPlan(token, state.selectedYear).catch(() => {
        if (sessionIsCurrent(token) && timelineRequest.current === sequence)
          retry = window.setTimeout(changed, 3000);
      });
      const sequence = timelineRequest.current;
    };
    window.addEventListener('plan:changed', changed);
    return () => {
      clearTimeout(retry);
      window.removeEventListener('plan:changed', changed);
    };
  }, [state.token, state.selectedYear]);

  async function refreshEditedProject(token: string, _projectId: string) {
    await syncPlan(token, state.selectedYear);
  }

  const deps = {
    switchSequence,
    state,
    t,
    errorText,
    pushToast,
    refreshEditedProject,
    refreshData,
    refreshTimelineYearData: (authToken: string, year: number) => refreshTimelineYearData(authToken, year),
    loadProjectDetail,
    setAssignmentEditorFromDetail,
  };

  return {
    refreshData,
    pushToast,
    ...createAuthHandlers(deps),
    ...createPersonnelHandlers(deps),
    ...createProjectsHandlers(deps),
    ...createAssignmentsHandlers(deps),
    ...createTimelineHandlers(deps),
  };
}
