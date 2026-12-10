import { apiFetch, getStoredToken, saveToken, setUnauthorizedHandler } from "./api.js";
import { bindAuditEvents, loadAuditLogs } from "./audit.js";
import { bindGroupEvents, closeGroupSwitcherMenu, renderAccountGroupsList, renderGroupSwitcher } from "./groups.js";
import {
  bindLedgerEvents,
  buildTxQueryString,
  renderRatioAndCategories,
  renderTransactions,
  resetTxForm,
  setTxFormOpen,
} from "./ledger.js";
import { bindMemberEvents, loadMembers, updateInviteRoleOptions } from "./members.js";
import { closeModal, initModalHandlers } from "./modals.js";
import { initCustomSelects } from "./selects.js";
import { GROUP_KEY, setWorkspaceLoading, state } from "./state.js";
import {
  $,
  ROLE_LABELS,
  canManageMembers,
  canReadAudit,
  canWriteLedger,
  formatKRW,
  showToast,
  withButtonBusy,
} from "./utils.js";

function renderAuthMode(mode) {
  const isLogin = mode === "login";
  $("tab-login").classList.toggle("active", isLogin);
  $("tab-register").classList.toggle("active", !isLogin);
  $("login-form").classList.toggle("hidden", !isLogin);
  $("register-form").classList.toggle("hidden", isLogin);
  $("auth-error").classList.add("hidden");
  $("reg-pw-hint").classList.add("hidden");
}

function updatePasswordMatchHint(pwId, confirmId, hintId) {
  const pw = $(pwId).value;
  const confirmVal = $(confirmId).value;
  const hint = $(hintId);
  if (!confirmVal) {
    hint.classList.add("hidden");
    hint.textContent = "";
    return;
  }
  hint.classList.remove("hidden", "ok", "mismatch");
  if (pw === confirmVal) {
    hint.classList.add("ok");
    hint.textContent = "비밀번호가 일치합니다.";
  } else {
    hint.classList.add("mismatch");
    hint.textContent = "비밀번호가 일치하지 않습니다.";
  }
}

function showAuthView() {
  $("auth-view").classList.remove("hidden");
  $("app-view").classList.add("hidden");
}

function showAppView() {
  $("auth-view").classList.add("hidden");
  $("app-view").classList.remove("hidden");
  $("open-account-btn").textContent = `${state.user.name} (@${state.user.username})`;
}

function logout(notify = true) {
  saveToken("");
  state.user = null;
  state.groups = [];
  state.activeGroupId = null;
  state.activeRole = null;
  state.latestBalanceProof = null;
  state.txFormOpen = false;
  localStorage.removeItem(GROUP_KEY);
  closeGroupSwitcherMenu();
  showAuthView();
  if (notify) showToast("로그아웃되었습니다.");
}

function updateRoleVisibility(role) {
  const writable = canWriteLedger(role);
  const auditAllowed = canReadAudit(role);
  const memberManageAllowed = canManageMembers(role);
  const isOwner = role === "OWNER";

  const badge = $("active-role-badge");
  badge.textContent = ROLE_LABELS[role] || role;
  badge.className = `role-badge role-${role}`;

  setTxFormOpen(writable ? state.txFormOpen : false);
  $("tx-actions-col").classList.toggle("hidden", !writable);
  $("nav-tab-audit").classList.toggle("hidden", !auditAllowed);
  $("owner-invite-card").classList.toggle("hidden", !memberManageAllowed);
  $("member-actions-col").classList.toggle("hidden", !memberManageAllowed);
  $("open-edit-group-btn").classList.toggle("hidden", !isOwner);
  $("leave-group-btn").classList.toggle("hidden", isOwner);

  if (memberManageAllowed) updateInviteRoleOptions(role);
  if (!auditAllowed && state.activeTab === "audit") switchTab("ledger");
}

function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tabName);
  });
  $("tab-ledger").classList.toggle("hidden", tabName !== "ledger");
  $("tab-members").classList.toggle("hidden", tabName !== "members");
  $("tab-audit").classList.toggle("hidden", tabName !== "audit");

  if (tabName === "members" && state.activeGroupId) {
    loadMembers({ onRoleSync: updateRoleVisibility, onOwnerTransferred: loadGroupsAndWorkspace });
  } else if (tabName === "audit" && state.activeGroupId && canReadAudit(state.activeRole)) {
    loadAuditLogs();
  }
}

async function switchActiveGroup(groupId) {
  state.activeGroupId = groupId;
  state.page = 1;
  state.auditPage = 1;
  localStorage.setItem(GROUP_KEY, String(groupId));
  setTxFormOpen(false);
  resetTxForm();
  renderGroupSwitcher(switchActiveGroup);
  await loadActiveGroupData();
}

async function loadActiveGroupData() {
  const group = state.groups.find((g) => g.id === state.activeGroupId);
  if (!group) return;

  setWorkspaceLoading(true);
  try {
    const [balRes, txRes] = await Promise.all([
      apiFetch(`/api/groups/${group.id}/balance`),
      apiFetch(`/api/groups/${group.id}/transactions${buildTxQueryString()}`),
    ]);

    group.role = balRes.role;
    group.balance = balRes.balance;
    state.activeRole = balRes.role;
    state.latestBalanceProof = balRes.latest_balance_proof || null;

    $("active-group-name").textContent = group.name;
    $("active-group-desc").textContent = group.description || "모임 공금 장부";
    updateRoleVisibility(balRes.role);
    renderGroupSwitcher(switchActiveGroup);

    $("stat-balance").textContent = formatKRW(balRes.balance);
    $("stat-income").textContent = `+${formatKRW(balRes.total_income)}`;
    $("stat-expense").textContent = `-${formatKRW(balRes.total_expense)}`;
    renderRatioAndCategories(balRes);
    $("latest-proof-btn").classList.toggle("hidden", !state.latestBalanceProof);

    renderTransactions(txRes, loadGroupsAndWorkspace);

    if (state.activeTab === "members") {
      await loadMembers({ onRoleSync: updateRoleVisibility, onOwnerTransferred: loadGroupsAndWorkspace });
    } else if (state.activeTab === "audit" && canReadAudit(balRes.role)) {
      await loadAuditLogs();
    }
  } finally {
    setWorkspaceLoading(false);
  }
}

async function loadGroupsAndWorkspace() {
  setWorkspaceLoading(true);
  try {
    const data = await apiFetch("/api/groups");
    state.groups = data.groups || [];
    renderGroupSwitcher(switchActiveGroup);
    if (state.activeGroupId) {
      await loadActiveGroupData();
    }
  } finally {
    setWorkspaceLoading(false);
  }
}

async function bootstrapSession() {
  if (!getStoredToken()) {
    showAuthView();
    return;
  }
  try {
    const me = await apiFetch("/api/auth/me");
    state.user = me.user;
    showAppView();
    resetTxForm();
    await loadGroupsAndWorkspace();
  } catch (err) {
    if (!getStoredToken()) {
      showAuthView();
    } else {
      showToast(`서버 연결 오류: ${err.message}`, true);
    }
  }
}

function bindEvents() {
  setUnauthorizedHandler(() => logout(false));
  initModalHandlers();

  $("tab-login").addEventListener("click", () => renderAuthMode("login"));
  $("tab-register").addEventListener("click", () => renderAuthMode("register"));

  $("reg-password").addEventListener("input", () =>
    updatePasswordMatchHint("reg-password", "reg-password-confirm", "reg-pw-hint")
  );
  $("reg-password-confirm").addEventListener("input", () =>
    updatePasswordMatchHint("reg-password", "reg-password-confirm", "reg-pw-hint")
  );
  $("new-password-input").addEventListener("input", () =>
    updatePasswordMatchHint("new-password-input", "new-password-confirm", "change-pw-hint")
  );
  $("new-password-confirm").addEventListener("input", () =>
    updatePasswordMatchHint("new-password-input", "new-password-confirm", "change-pw-hint")
  );

  $("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("auth-error").classList.add("hidden");
    await withButtonBusy($("login-submit-btn"), "로그인 중...", async () => {
      try {
        const data = await apiFetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            username: $("login-username").value.trim(),
            password: $("login-password").value,
          }),
        });
        saveToken(data.token);
        state.user = data.user;
        showAppView();
        resetTxForm();
        await loadGroupsAndWorkspace();
        showToast(`${data.user.name}님 환영합니다.`);
      } catch (err) {
        $("auth-error").textContent = err.message;
        $("auth-error").classList.remove("hidden");
      }
    });
  });

  $("register-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("auth-error").classList.add("hidden");
    const pw = $("reg-password").value;
    const pwConfirm = $("reg-password-confirm").value;
    if (pw !== pwConfirm) {
      $("auth-error").textContent = "비밀번호와 비밀번호 확인이 일치하지 않습니다.";
      $("auth-error").classList.remove("hidden");
      return;
    }
    await withButtonBusy($("register-submit-btn"), "가입 처리 중...", async () => {
      try {
        const data = await apiFetch("/api/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            username: $("reg-username").value.trim(),
            name: $("reg-name").value.trim(),
            password: pw,
            password_confirm: pwConfirm,
          }),
        });
        saveToken(data.token);
        state.user = data.user;
        showAppView();
        resetTxForm();
        await loadGroupsAndWorkspace();
        showToast("회원가입이 완료되었습니다.");
      } catch (err) {
        $("auth-error").textContent = err.message;
        $("auth-error").classList.remove("hidden");
      }
    });
  });

  $("logout-btn").addEventListener("click", () => logout(true));

  $("open-account-btn").addEventListener("click", () => {
    $("profile-name-input").value = state.user ? state.user.name : "";
    $("current-password-input").value = "";
    $("new-password-input").value = "";
    $("new-password-confirm").value = "";
    $("change-pw-hint").classList.add("hidden");
    renderAccountGroupsList(switchActiveGroup);
    $("account-modal").classList.remove("hidden");
  });

  $("profile-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    await withButtonBusy($("profile-save-btn"), "저장 중...", async () => {
      try {
        const data = await apiFetch("/api/auth/me", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: $("profile-name-input").value.trim() }),
        });
        state.user = data.user;
        showAppView();
        showToast("이름이 변경되었습니다.");
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });

  $("password-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const newPw = $("new-password-input").value;
    const newPwConfirm = $("new-password-confirm").value;
    if (newPw !== newPwConfirm) {
      showToast("새 비밀번호와 비밀번호 확인이 일치하지 않습니다.", true);
      return;
    }
    await withButtonBusy($("password-save-btn"), "변경 중...", async () => {
      try {
        await apiFetch("/api/auth/password", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            current_password: $("current-password-input").value,
            new_password: newPw,
            new_password_confirm: newPwConfirm,
          }),
        });
        $("current-password-input").value = "";
        $("new-password-input").value = "";
        $("new-password-confirm").value = "";
        $("change-pw-hint").classList.add("hidden");
        closeModal("account-modal");
        showToast("비밀번호가 변경되었습니다.");
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });

  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });
  $("refresh-btn").addEventListener("click", () => loadActiveGroupData());

  bindGroupEvents({ onReloadAll: loadGroupsAndWorkspace });
  bindLedgerEvents({ onReloadActive: loadActiveGroupData, onReloadAll: loadGroupsAndWorkspace });
  bindMemberEvents({ onRoleSync: updateRoleVisibility, onOwnerTransferred: loadGroupsAndWorkspace });
  bindAuditEvents();
  initCustomSelects();
}

bindEvents();
bootstrapSession();
