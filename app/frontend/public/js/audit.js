import { apiFetch, getStoredToken } from "./api.js";
import { clearMultiSelect, getSelectedValues } from "./selects.js";
import { setWorkspaceLoading, state } from "./state.js";
import {
  $,
  ACTION_LABELS,
  actionBadgeClass,
  canReadAudit,
  formatKRW,
  formatLocalDateTime,
  makeCell,
  renderEmptyTableState,
  showToast,
} from "./utils.js";

const AUDIT_PAGE_SIZE = 15;

export function buildAuditQueryString() {
  const params = new URLSearchParams();
  const actions = getSelectedValues($("audit-filter-action"));
  if (actions.length > 0) params.set("action", actions.join(","));
  const q = $("audit-filter-keyword").value.trim();
  if (q) params.set("q", q);
  const occFrom = $("audit-occurred-from").value;
  if (occFrom) params.set("occurred_from", occFrom);
  const occTo = $("audit-occurred-to").value;
  if (occTo) params.set("occurred_to", occTo);
  const creFrom = $("audit-created-from").value;
  if (creFrom) params.set("created_from", creFrom);
  const creTo = $("audit-created-to").value;
  if (creTo) params.set("created_to", creTo);
  params.set("tz_offset", String(new Date().getTimezoneOffset()));
  params.set("page", String(state.auditPage));
  params.set("limit", String(AUDIT_PAGE_SIZE));
  return `?${params.toString()}`;
}

function hasActiveAuditFilters() {
  return Boolean(
    getSelectedValues($("audit-filter-action")).length > 0 ||
      $("audit-filter-keyword").value.trim() ||
      $("audit-occurred-from").value ||
      $("audit-occurred-to").value ||
      $("audit-created-from").value ||
      $("audit-created-to").value
  );
}

export async function loadAuditLogs() {
  if (!state.activeGroupId || !canReadAudit(state.activeRole)) return;
  setWorkspaceLoading(true);
  try {
    const data = await apiFetch(
      `/api/groups/${state.activeGroupId}/audit${buildAuditQueryString()}`
    );
    const logs = data.audit_logs || [];
    state.auditPage = data.page || 1;
    state.auditTotalPages = data.total_pages || 1;

    const total = data.total_count ?? logs.length;
    $("audit-count").textContent = `총 ${total}건`;
    $("audit-pagination").classList.toggle("hidden", state.auditTotalPages <= 1);
    $("audit-page-info").textContent = `${state.auditPage} / ${state.auditTotalPages} 페이지`;
    $("audit-prev-page").disabled = state.auditPage <= 1;
    $("audit-next-page").disabled = state.auditPage >= state.auditTotalPages;

    const tbody = $("audit-tbody");
    if (logs.length === 0) {
      renderEmptyTableState(
        tbody,
        7,
        "shield",
        hasActiveAuditFilters() ? "조건에 해당하는 감사 로그가 없습니다" : "기록된 감사 로그가 없습니다",
        hasActiveAuditFilters()
          ? "입력 기간·등록 기간 또는 작업 유형 필터를 조정해 보세요."
          : "모임의 장부 및 권한 변경 이력이 발생하면 자동으로 기록됩니다."
      );
      return;
    }

    tbody.replaceChildren();
    for (const log of logs) {
      const tr = document.createElement("tr");
      tr.appendChild(makeCell("ID", String(log.id)));

      const tdAction = document.createElement("td");
      tdAction.dataset.label = "작업";
      tdAction.className = "nowrap-col";
      const badge = document.createElement("span");
      badge.className = actionBadgeClass(log.action);
      badge.textContent = ACTION_LABELS[log.action] || log.action;
      tdAction.appendChild(badge);
      tr.appendChild(tdAction);

      const tdActor = document.createElement("td");
      tdActor.dataset.label = "수행자";
      tdActor.className = "nowrap-col";
      const actorMain = document.createElement("span");
      actorMain.textContent = `@${log.actor}`;
      const actorIp = document.createElement("span");
      actorIp.className = "actor-sub";
      actorIp.textContent = log.client_ip || "";
      tdActor.append(actorMain, actorIp);
      tr.appendChild(tdActor);

      tr.appendChild(makeCell("입력일(거래일)", log.tx_occurred_date || "-", "nowrap-col"));
      tr.appendChild(
        makeCell("금액", log.amount != null ? formatKRW(log.amount) : "-", "num-col")
      );
      tr.appendChild(makeCell("상세 변경 내역", log.detail || "-"));

      const tdDate = makeCell("등록일시", formatLocalDateTime(log.created_at), "nowrap-col");
      tdDate.title = `UTC: ${log.created_at}`;
      tr.appendChild(tdDate);
      tbody.appendChild(tr);
    }
  } catch (err) {
    showToast(err.message, true);
  } finally {
    setWorkspaceLoading(false);
  }
}

export function bindAuditEvents() {
  let auditTimer = null;
  for (const id of [
    "audit-filter-action",
    "audit-occurred-from",
    "audit-occurred-to",
    "audit-created-from",
    "audit-created-to",
  ]) {
    $(id).addEventListener("change", () => {
      state.auditPage = 1;
      loadAuditLogs();
    });
  }
  $("audit-filter-keyword").addEventListener("input", () => {
    clearTimeout(auditTimer);
    auditTimer = setTimeout(() => {
      state.auditPage = 1;
      loadAuditLogs();
    }, 250);
  });
  $("audit-filter-reset").addEventListener("click", () => {
    clearMultiSelect($("audit-filter-action"));
    $("audit-filter-keyword").value = "";
    $("audit-occurred-from").value = "";
    $("audit-occurred-to").value = "";
    $("audit-created-from").value = "";
    $("audit-created-to").value = "";
    state.auditPage = 1;
    loadAuditLogs();
  });

  $("audit-prev-page").addEventListener("click", () => {
    if (state.auditPage > 1) {
      state.auditPage -= 1;
      loadAuditLogs();
    }
  });
  $("audit-next-page").addEventListener("click", () => {
    if (state.auditPage < state.auditTotalPages) {
      state.auditPage += 1;
      loadAuditLogs();
    }
  });

  $("export-audit-csv-btn").addEventListener("click", async () => {
    if (!state.activeGroupId || !canReadAudit(state.activeRole)) return;
    setWorkspaceLoading(true);
    try {
      const res = await fetch(`/api/groups/${state.activeGroupId}/audit/export${buildAuditQueryString()}`, {
        headers: { Authorization: `Bearer ${getStoredToken()}` },
      });
      if (!res.ok) throw new Error(`감사 로그 CSV 다운로드 실패 (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `clearledger-audit-${state.activeGroupId}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      showToast(err.message, true);
    } finally {
      setWorkspaceLoading(false);
    }
  });
}
