import { FormEvent } from 'react';
import { readView, saveView } from '../../view-memory';
import { hasInvitation, takeInvitation } from '../../invite-link';
import { api, type LoginResponse, uploadResourcePlan, setApiSession, sessionIsCurrent } from '../../api/client';
import { HandlerDeps } from './handler-deps';
import { runWithErrorToast, runWithErrorToastVoid } from './handler-utils';

export function createAuthHandlers({ state, t, errorText, pushToast, refreshData, switchSequence }: HandlerDeps) {
  const AUTH_MODE = (import.meta.env.VITE_AUTH_MODE ?? 'local').toLowerCase();
  const AUTH_BASE_URL_OVERRIDE = import.meta.env.VITE_AUTH_BASE_URL ?? '';

  function resolveAuthBaseUrl() {
    if (AUTH_BASE_URL_OVERRIDE) {
      return String(AUTH_BASE_URL_OVERRIDE).replace(/\/+$/, '');
    }
    if (typeof window === 'undefined') {
      return 'https://auth.gismalink.art';
    }
    const isTest = window.location.hostname.startsWith('test.');
    return isTest ? 'https://test.auth.gismalink.art' : 'https://auth.gismalink.art';
  }

  function redirectToSsoLogin(provider: 'google' | 'yandex' = 'google') {
    const authBase = resolveAuthBaseUrl();
    const returnUrl = typeof window === 'undefined' ? '/' : window.location.href;
    window.location.href = `${authBase}/auth/${provider}?returnUrl=${encodeURIComponent(returnUrl)}`;
  }

  function redirectToSsoLogout() {
    const authBase = resolveAuthBaseUrl();
    const returnUrl = typeof window === 'undefined' ? '/' : window.location.href;
    window.location.href = `${authBase}/auth/logout?returnUrl=${encodeURIComponent(returnUrl)}`;
  }

  const EMAIL_PATTERN =
    /^(?=.{6,254}$)(?=.{1,64}@)(?!.*\.\.)[a-z0-9](?:[a-z0-9_%+-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9_%+-]*[a-z0-9])?)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/i;

  function normalizeEmail(value: string) {
    return value.trim().toLowerCase();
  }

  function isValidEmail(value: string) {
    return EMAIL_PATTERN.test(value);
  }

  function applyAuthSession(
    payload: {
      accessToken: string;
      user: {
        id: string;
        email: string;
        fullName: string;
        role: string;
        workspaceId?: string;
        workspaceRole?: string;
      };
    },
    options?: { includeIdentity?: boolean },
  ) {
    setApiSession(payload);
    state.planPosition.current = {};
    state.companyTabReturnRef.current = null;
    state.setResources(false);
    state.setTimelineOrder([]);
    state.setRoles([]);
    state.setSkills([]);
    state.setDepartments([]);
    state.setTeamTemplates([]);
    state.setSelectedProjectId('');
    state.setExpandedProjectIds([]);
    state.setIsEmployeeModalOpen(false);
    state.setIsEmployeeCreateModalOpen(false);
    state.setEmployeeSalary('');
    state.setProjects([]);
    state.setAssignments([]);
    state.setEmployees([]);
    state.setVacations([]);
    state.setTimeline([]);
    state.setProjectDetails({});
    state.setSelectedProjectDetail(null);
    state.setEmployeeSalaryById({});
    state.setSalaryCurrency({});
    state.setToken(payload.accessToken);
    state.setCurrentUserRole(payload.user.workspaceRole ?? payload.user.role);
    state.setCurrentWorkspaceId(payload.user.workspaceId ?? '');

    if (options?.includeIdentity) {
      state.setCurrentUserId(payload.user.id);
      state.setCurrentUserEmail(payload.user.email);
      state.setCurrentUserFullName(payload.user.fullName);
    }
  }

  async function loadSession(token: string, year = state.selectedYear) {
    const [, , projects] = await Promise.all([refreshData(token, year), loadMyCompanies(token), loadMyProjects(token)]);
    return projects;
  }

  async function loadMyProjects(tokenOverride?: string) {
    const authToken = tokenOverride ?? state.token;
    if (!authToken) return;

    const projects = await runWithErrorToast({
      operation: () => api.getMyProjects(authToken),
      fallbackMessage: t.uiLoadProjectsFailed,
      errorText,
      pushToast,
    });

    if (projects && sessionIsCurrent(authToken)) {
      state.setMyProjectSpaces(projects.myProjects);
      state.setSharedProjectSpaces(projects.sharedProjects);
      state.setActiveProjectSpaceId(projects.activeProjectId);
      return projects;
    }
  }

  async function loadMyCompanies(tokenOverride?: string) {
    const authToken = tokenOverride ?? state.token;
    if (!authToken) return;

    const companiesResult = await runWithErrorToast({
      operation: () => api.getMyCompanies(authToken),
      fallbackMessage: t.uiLoadCompaniesFailed,
      errorText,
      pushToast,
    });

    if (companiesResult && sessionIsCurrent(authToken)) {
      state.setCompanies(companiesResult.companies);
      state.setActiveCompanyId(companiesResult.activeCompanyId);
    }
  }

  async function acceptPendingInvitation(token: string) {
    const code = takeInvitation();
    if (code === null) return false;
    if (!/^[A-Za-z0-9_-]{43}$/.test(code)) {
      pushToast(errorText.ERR_AUTH_INVITATION_INVALID);
      return false;
    }
    const result = await runWithErrorToast({
      operation: () => api.acceptInviteLink(code, token),
      fallbackMessage: t.uiInviteFailed,
      errorText,
      pushToast,
    });
    if (!result || !sessionIsCurrent(token)) return false;
    applyAuthSession(result);
    state.setRestoringView(false);
    state.setActiveTab('timeline');
    state.setIsProjectHomeOpen(false);
    const projects = await loadMyProjects(result.accessToken);
    if (!sessionIsCurrent(result.accessToken)) return true;
    const project = projects?.sharedProjects.find(item => item.id === result.user.workspaceId);
    const year = project?.previewYear ?? state.selectedYear;
    state.setSelectedYear(year);
    await runWithErrorToast({
      operation: () => Promise.all([loadMyCompanies(result.accessToken), refreshData(result.accessToken, year)]),
      fallbackMessage: t.uiLoadProjectsFailed,
      errorText,
      pushToast,
    });
    return true;
  }

  async function finishLogin(session: LoginResponse) {
    let view = hasInvitation() ? null : readView(session.user.id);
    state.setRestoringView(!!view);
    applyAuthSession(session, { includeIdentity: true });
    state.setActiveTab('timeline');
    if (await acceptPendingInvitation(session.accessToken)) return;
    if (!sessionIsCurrent(session.accessToken)) return;
    let token = session.accessToken;
    try {
      // Another tab may have changed the default plan. Always let the API check membership.
      if (view && view.workspaceId !== session.user.workspaceId) {
        const workspaceId = view.workspaceId;
        const next = await runWithErrorToast({
          operation: () => api.switchProjectSpace(workspaceId, token),
          fallbackMessage: t.uiSwitchProjectSpaceFailed,
          errorText,
          pushToast,
        });
        if (!sessionIsCurrent(token)) return;
        if (next && next.user.workspaceId === workspaceId) {
          applyAuthSession(next);
          token = next.accessToken;
        } else {
          view = null;
        }
      }
      if (!view) {
        state.setIsProjectHomeOpen(true);
        await loadSession(token);
        return;
      }

      state.setSelectedYear(view.year);
      const projects = await loadSession(token, view.year);
      if (!sessionIsCurrent(token)) return;
      const { workspaceId, order, expanded, tab, fromHome, position, resources } = view;
      const available = projects && [...projects.myProjects, ...projects.sharedProjects].some(item => item.id === workspaceId);
      if (!available && (tab === 'timeline' || !fromHome)) {
        state.setIsProjectHomeOpen(true);
        return;
      }
      state.setTimelineOrder(current => {
        const kept = order.filter(id => current.includes(id));
        return [...kept, ...current.filter(id => !kept.includes(id))];
      });
      state.setExpandedProjectIds(expanded.filter(id => order.includes(id)));
      state.planPosition.current = position;
      state.setResources(resources);
      if (tab !== 'timeline') {
        state.companyTabReturnRef.current = { activeTab: 'timeline', isProjectHomeOpen: fromHome };
      }
      state.setActiveTab(tab);
      state.setIsProjectHomeOpen(false);
    } catch (error) {
      if (sessionIsCurrent(token)) {
        state.setIsProjectHomeOpen(true);
        pushToast(error instanceof Error ? error.message : t.uiLoadProjectsFailed);
      }
    } finally {
      if (sessionIsCurrent(token)) state.setRestoringView(false);
    }
  }

  async function handleLogin(event: FormEvent) {
    event.preventDefault();

    const normalizedEmail = normalizeEmail(state.email);
    const trimmedPassword = state.password.trim();

    if (!normalizedEmail || !trimmedPassword) {
      pushToast(t.uiAuthEmailPasswordRequired);
      return;
    }
    if (!isValidEmail(normalizedEmail)) {
      pushToast(t.uiAuthEmailInvalid);
      return;
    }
    if (trimmedPassword.length < 8) {
      pushToast(t.uiAuthPasswordMinLength);
      return;
    }

    await runWithErrorToast({
      operation: async () => {
        const result = await api.login(normalizedEmail, trimmedPassword);
        state.setEmail(normalizedEmail);
        state.setPassword('');
        await finishLogin(result);
      },
      fallbackMessage: t.uiLoginFailed,
      errorText,
      pushToast,
    });
  }

  async function handleRegister(
    event: FormEvent,
    payload: {
      email: string;
      fullName: string;
      password: string;
    },
  ) {
    event.preventDefault();

    const normalizedEmail = normalizeEmail(payload.email);
    const trimmedFullName = payload.fullName.trim();
    const trimmedPassword = payload.password.trim();

    if (!normalizedEmail || !trimmedPassword || !trimmedFullName) {
      pushToast(t.uiRegisterRequiredFields);
      return;
    }
    if (!isValidEmail(normalizedEmail)) {
      pushToast(t.uiAuthEmailInvalid);
      return;
    }
    if (trimmedFullName.length < 2) {
      pushToast(t.uiRegisterFullNameMinLength);
      return;
    }
    if (trimmedPassword.length < 8) {
      pushToast(t.uiAuthPasswordMinLength);
      return;
    }

    await runWithErrorToast({
      operation: async () => {
        const result = await api.register({
          email: normalizedEmail,
          fullName: trimmedFullName,
          password: trimmedPassword,
        });
        state.setEmail(normalizedEmail);
        state.setPassword('');
        await finishLogin(result);
      },
      fallbackMessage: t.uiRegisterFailed,
      errorText,
      pushToast,
    });
  }

  async function handleCreateProjectSpace(name: string) {
    if (!state.token) return;

    const trimmedName = name.trim();
    if (!trimmedName) {
      pushToast(t.uiProjectNameRequired);
      return;
    }

    return runWithErrorToast({
      operation: async () => {
        const result = await api.createProjectSpace(trimmedName, state.token as string);
        applyAuthSession(result);
        await loadSession(result.accessToken);
        return result;
      },
      fallbackMessage: t.uiCreateProjectSpaceFailed,
      errorText,
      pushToast,
    });
  }

  async function handleCreateCompany(name: string) {
    if (!state.token) return false;

    const trimmedName = name.trim();
    if (!trimmedName) {
      pushToast(t.uiCompanyNameRequired);
      return false;
    }

    const created = await runWithErrorToastVoid({
      operation: async () => {
        const result = await api.createCompany(trimmedName, state.token as string);
        applyAuthSession(result);
        await loadSession(result.accessToken);
      },
      fallbackMessage: t.uiCreateCompanyFailed,
      errorText,
      pushToast,
    });

    return created;
  }

  async function handleSwitchCompany(companyId: string) {
    if (!state.token) return;

    await runWithErrorToast({
      operation: async () => {
        const sequence = ++switchSequence.current;
        const result = await api.switchCompany(companyId, state.token as string);
        if (sequence !== switchSequence.current) return;
        applyAuthSession(result);
        await loadSession(result.accessToken);
      },
      fallbackMessage: t.uiSwitchCompanyFailed,
      errorText,
      pushToast,
    });
  }

  async function handleUpdateCompanyName(companyId: string, name: string) {
    if (!state.token) return false;

    const trimmedName = name.trim();
    if (!trimmedName) {
      pushToast(t.uiCompanyNameRequired);
      return false;
    }

    const updated = await runWithErrorToastVoid({
      operation: async () => {
        await api.updateCompanyName(companyId, trimmedName, state.token as string);
        await loadMyCompanies(state.token as string);
      },
      fallbackMessage: t.uiUpdateCompanyFailed,
      errorText,
      pushToast,
    });

    if (updated) {
      pushToast(t.uiUpdateCompanySuccess);
      return true;
    }

    return false;
  }

  async function handleImportCompanyXlsx(file: File) {
    if (!state.token) return false;

    let applied = false;

    const imported = await runWithErrorToastVoid({
      operation: async () => {
        const sheetsResponse = await api.listCompanyXlsxImportSheets(file, state.token as string);
        const sheets = sheetsResponse.sheets;
        if (sheets.length === 0) {
          pushToast(t.uiImportCompanyXlsxPreviewInvalid);
          return;
        }

        if (['Задействования','Контроль сумм трудозатрат','Сотрудники-оклады'].every(name=>sheets.includes(name))) {
          const chosen=window.prompt('Для какого года импортировать ресурсный план?',String(state.selectedYear));
          if(chosen===null)return;
          const year=Number(chosen);
          if(!Number.isInteger(year)||year<1900||year>2200){pushToast('Укажите год от 1900 до 2200');return;}
          const destination=window.prompt(t.importDestination,'1')?.trim();
          if(destination!=='1' && destination!=='2')return;
          const token=state.token as string;
          const preview=await uploadResourcePlan(file,year,token,undefined,destination==='1');
          const {projects,employees,assignments}=preview.counts;
          if(!window.confirm(`Импорт на ${year} год · ${destination==='1'?'новая компания':'текущий план'}\nПроектов ${projects}, сотрудников ${employees}, назначений ${assignments}. Применить?`))return;
          const result=await uploadResourcePlan(file,year,token,preview.digest,destination==='1');
          await handleSwitchProjectSpace(result.workspaceId!);
          applied=true;
          return;
        }

        let selectedSheetName = sheets[0];
        if (sheets.length > 1) {
          const preferredCandidateIndex = sheets.findIndex((sheet) => {
            const normalized = sheet.trim().toLowerCase();
            return normalized.includes('задейств') && !normalized.includes('old');
          });
          const preferredSheetIndex = preferredCandidateIndex >= 0 ? preferredCandidateIndex : 0;

          const numberedSheets = sheets.map((sheet, index) => `${index + 1}. ${sheet}`).join('\n');
          const selectedInput = window.prompt(
            `${t.uiImportCompanyXlsxSelectSheet}\n\n${numberedSheets}\n\n${t.uiImportCompanyXlsxSelectSheetHint}`,
            String(preferredSheetIndex + 1),
          );

          if (selectedInput === null) {
            return;
          }

          const selectedIndex = Number(selectedInput.trim());
          if (!Number.isInteger(selectedIndex) || selectedIndex < 1 || selectedIndex > sheets.length) {
            pushToast(t.uiImportCompanyXlsxSelectSheetInvalid);
            return;
          }

          selectedSheetName = sheets[selectedIndex - 1];
        }

        const preview = await api.previewCompanyXlsxImport(file, state.token as string, selectedSheetName);

        if (preview.errors.length > 0) {
          pushToast(
            `${t.uiImportCompanyXlsxPreviewFailed}: ${preview.errors[0]?.message ?? t.uiImportCompanyXlsxPreviewInvalid}`,
          );
          return;
        }

        const confirmed = window.confirm(
          `${t.confirmImportCompanyXlsx}\n\nprojects: ${preview.counts.projects}\nemployees: ${preview.counts.employees}\nassignments: ${preview.counts.assignments}`,
        );
        if (!confirmed) return;

        const destination = window.prompt(t.importDestination, '1')?.trim();
        if (destination !== '1' && destination !== '2') return;
        const result = await api.applyCompanyXlsxImport(file, state.token as string, selectedSheetName,
          destination === '2' ? state.currentWorkspaceId : undefined, preview.digest);
        await handleSwitchProjectSpace(result.workspace.id);
        applied = true;
      },
      fallbackMessage: t.uiImportCompanyXlsxFailed,
      errorText,
      pushToast,
    });

    if (imported && applied) {
      pushToast(t.uiImportCompanyXlsxSuccess);
      return true;
    }

    return false;
  }

  async function handleDeleteCompany(companyId: string) {
    if (!state.token) return false;

    const deleted = await runWithErrorToastVoid({
      operation: async () => {
        const result = await api.deleteCompany(companyId, state.token as string);
        applyAuthSession(result);
        await loadSession(result.accessToken);
      },
      fallbackMessage: t.uiDeleteCompanyFailed,
      errorText,
      pushToast,
    });

    if (deleted) {
      pushToast(t.uiDeleteCompanySuccess);
      return true;
    }

    return false;
  }

  async function handleSwitchProjectSpace(projectId: string, previewYear?: number) {
    if (!state.token) return;

    await runWithErrorToast({
      operation: async () => {
        const sequence = ++switchSequence.current;
        const result = await api.switchProjectSpace(projectId, state.token as string);
        if (sequence !== switchSequence.current) return;
        applyAuthSession(result);
        if (previewYear !== undefined) state.setSelectedYear(previewYear);
        await loadSession(result.accessToken, previewYear);
      },
      fallbackMessage: t.uiSwitchProjectSpaceFailed,
      errorText,
      pushToast,
    });
  }

  async function handleUpdateProjectSpaceName(projectId: string, name: string) {
    if (!state.token) return false;

    const trimmedName = name.trim();
    if (!trimmedName) {
      pushToast(t.uiProjectNameRequired);
      return false;
    }

    const updated = await runWithErrorToastVoid({
      operation: async () => {
        await api.updateProjectSpaceName(projectId, trimmedName, state.token as string);
        await loadMyProjects(state.token as string);
      },
      fallbackMessage: t.uiUpdateProjectSpaceFailed,
      errorText,
      pushToast,
    });

    if (updated) {
      pushToast(t.uiUpdateProjectSpaceSuccess);
      return true;
    }

    return false;
  }

  async function handleDeleteProjectSpace(projectId: string) {
    if (!state.token) return false;

    const deleted = await runWithErrorToastVoid({
      operation: async () => {
        const result = await api.deleteProjectSpace(projectId, state.token as string);
        applyAuthSession(result);
        await loadSession(result.accessToken);
      },
      fallbackMessage: t.uiDeleteProjectSpaceFailed,
      errorText,
      pushToast,
    });

    if (deleted) {
      pushToast(t.uiDeleteProjectSpaceSuccess);
      return true;
    }

    return false;
  }

  async function handleCopyProjectSpace(projectId: string, name: string) {
    if (!state.token) return false;

    const trimmedName = name.trim();
    if (!trimmedName) {
      pushToast(t.uiProjectNameRequired);
      return false;
    }

    const copied = await runWithErrorToastVoid({
      operation: async () => {
        await api.copyProjectSpace(projectId, trimmedName, state.token as string);
        await loadMyCompanies(state.token as string);
        await loadMyProjects(state.token as string);
      },
      fallbackMessage: t.uiCopyProjectSpaceFailed,
      errorText,
      pushToast,
    });

    if (copied) {
      pushToast(t.uiCopyProjectSpaceSuccess);
      return true;
    }

    return false;
  }

  async function loadProjectMembers(projectId: string) {
    if (!state.token) return null;

    return (
      (await runWithErrorToast({
        operation: async () => {
          const result = await api.getProjectMembers(projectId, state.token as string);
          return result.members;
        },
        fallbackMessage: t.uiLoadProjectMembersFailed,
        errorText,
        pushToast,
      })) ?? null
    );
  }

  async function handleInviteProjectMember(projectId: string, email: string, permission: 'viewer' | 'editor') {
    if (!state.token) return null;

    const normalizedEmail = normalizeEmail(email);
    if (!normalizedEmail) {
      pushToast(t.uiInviteEmailRequired);
      return null;
    }
    if (!isValidEmail(normalizedEmail)) {
      pushToast(t.uiInviteEmailInvalid);
      return null;
    }

    const members = await runWithErrorToast({
      operation: async () => {
        const result = await api.inviteProjectMember(projectId, normalizedEmail, permission, state.token as string);
        return result.members;
      },
      fallbackMessage: t.uiInviteFailed,
      errorText,
      pushToast,
    });

    if (members) {
      pushToast(t.uiInviteSuccess);
      return members;
    }

    return null;
  }

  async function handleUpdateProjectMemberPermission(
    projectId: string,
    targetUserId: string,
    permission: 'viewer' | 'editor',
  ) {
    if (!state.token) return null;

    const members = await runWithErrorToast({
      operation: async () => {
        const result = await api.updateProjectMemberPermission(projectId, targetUserId, permission, state.token as string);
        await loadMyProjects(state.token as string);
        return result.members;
      },
      fallbackMessage: t.uiMemberRoleUpdateFailed,
      errorText,
      pushToast,
    });

    if (members) {
      pushToast(t.uiMemberRoleUpdated);
      return members;
    }

    return null;
  }

  async function handleRemoveProjectMember(projectId: string, targetUserId: string) {
    if (!state.token) return null;

    const members = await runWithErrorToast({
      operation: async () => {
        const result = await api.removeProjectMember(projectId, targetUserId, state.token as string);
        await loadMyProjects(state.token as string);
        return result.members;
      },
      fallbackMessage: t.uiMemberRemoveFailed,
      errorText,
      pushToast,
    });

    if (members) {
      pushToast(t.uiMemberRemoved);
      return members;
    }

    return null;
  }

  async function handleUpdateMyProfile(fullName: string) {
    if (!state.token) return;
    const user = await runWithErrorToast({
      operation: () => api.updateMe({ fullName }, state.token as string),
      fallbackMessage: t.uiUpdateProfileFailed,
      errorText,
      pushToast,
    });

    if (user) {
      state.setCurrentUserFullName(user.fullName);
    }
  }

  async function handleChangeMyPassword(currentPassword: string, newPassword: string) {
    if (!state.token) return;
    const changed = await runWithErrorToastVoid({
      operation: async () => {
        await api.changePassword({ currentPassword, newPassword }, state.token as string);
      },
      fallbackMessage: t.uiChangePasswordFailed,
      errorText,
      pushToast,
    });

    if (changed) {
      pushToast(t.passwordChangedSuccess);
    }
  }

  async function handleLogout() {
    const shouldRedirectToSso = AUTH_MODE === 'sso';

    if (state.token) {
      try {
        await api.logout(state.token);
      } catch {
        // client-side logout should proceed even if API logout fails
      }
    }

    saveView(null);
    setApiSession(null);
    state.setToken(null);
    state.setCurrentUserRole(null);
    state.setCurrentUserId('');
    state.setCurrentUserEmail('');
    state.setCurrentUserFullName('');
    state.setCurrentWorkspaceId('');
    state.setMyProjectSpaces([]);
    state.setSharedProjectSpaces([]);
    state.setActiveProjectSpaceId('');
    state.setCompanies([]);
    state.setActiveCompanyId('');

    if (shouldRedirectToSso) {
      redirectToSsoLogout();
    }
  }

  async function bootstrapSsoSession() {
    if (AUTH_MODE !== 'sso') return;
    if (state.token) return;

    const result = await runWithErrorToast({
      operation: () => api.ssoGetToken(),
      fallbackMessage: t.uiLoginFailed,
      errorText,
      pushToast,
    });

    const tokenResult =
      result && result.authenticated && result.token
        ? result
        : await (async () => {
            try {
              const authBase = resolveAuthBaseUrl();
              const response = await fetch(`${authBase}/auth/get-token`, {
                method: 'GET',
                credentials: 'include',
                headers: {
                  accept: 'application/json',
                },
              });

              if (!response.ok) {
                return null;
              }

              const direct = (await response.json()) as { authenticated?: unknown; token?: unknown };
              if (!direct || direct.authenticated !== true || typeof direct.token !== 'string' || !direct.token) {
                return null;
              }

              return { authenticated: true, token: direct.token };
            } catch {
              return null;
            }
          })();

    if (!tokenResult?.token) {
      return;
    }

    const session = await runWithErrorToast({
      operation: () => api.bindSession(tokenResult.token as string),
      fallbackMessage: t.uiLoginFailed,
      errorText,
      pushToast,
    });
    if (!session) return;
    await finishLogin(session);
  }

  function handleOauthLoginGoogle() {
    redirectToSsoLogin('google');
  }

  function handleOauthLoginYandex() {
    redirectToSsoLogin('yandex');
  }

  return {
    handleLogin,
    handleRegister,
    handleOauthLoginGoogle,
    handleOauthLoginYandex,
    bootstrapSsoSession,
    acceptPendingInvitation,
    loadMyProjects,
    loadMyCompanies,
    handleCreateCompany,
    handleSwitchCompany,
    handleUpdateCompanyName,
    handleDeleteCompany,
    handleCreateProjectSpace,
    handleImportCompanyXlsx,
    handleSwitchProjectSpace,
    handleUpdateProjectSpaceName,
    handleDeleteProjectSpace,
    handleCopyProjectSpace,
    loadProjectMembers,
    handleInviteProjectMember,
    handleUpdateProjectMemberPermission,
    handleRemoveProjectMember,
    handleUpdateMyProfile,
    handleChangeMyPassword,
    handleLogout,
  };
}
