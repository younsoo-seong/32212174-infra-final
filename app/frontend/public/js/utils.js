import { createLineSvg } from "./icons.js";

export const ROLE_LABELS = {
  OWNER: "회장 (OWNER)",
  VICE_OWNER: "부회장 (VICE_OWNER)",
  TREASURER: "총무 (TREASURER)",
  AUDITOR: "감사 (AUDITOR)",
  MEMBER: "모임원 (MEMBER)",
};

export const CATEGORY_LABELS = {
  MEMBERSHIP_FEE: "회비",
  FOOD_SNACK: "식비/다과",
  VENUE_RENTAL: "대관/장소",
  SUPPLIES: "비품/인쇄",
  EVENT: "행사/활동",
  OTHER: "기타",
};

export const ACTION_LABELS = {
  CREATE_GROUP: "모임 생성",
  UPDATE_GROUP: "모임 수정",
  DELETE_GROUP: "모임 삭제",
  INVITE_MEMBER: "모임원 초대",
  UPDATE_ROLE: "권한 변경",
  TRANSFER_OWNER: "회장 위임",
  LEAVE_GROUP: "모임 탈퇴",
  REMOVE_MEMBER: "모임원 내보내기",
  CREATE_TRANSACTION: "내역 등록",
  UPDATE_TRANSACTION: "내역 수정",
  DELETE_TRANSACTION: "내역 삭제",
};

export const $ = (id) => document.getElementById(id);

export function canWriteLedger(role) {
  return role === "OWNER" || role === "VICE_OWNER" || role === "TREASURER";
}

export function canReadAudit(role) {
  return role === "OWNER" || role === "VICE_OWNER" || role === "AUDITOR";
}

export function canManageMembers(role) {
  return role === "OWNER" || role === "VICE_OWNER";
}

export function actionBadgeClass(action) {
  if (action === "CREATE_TRANSACTION" || action === "CREATE_GROUP" || action === "INVITE_MEMBER") {
    return "semantic-badge badge-create";
  }
  if (action === "DELETE_TRANSACTION" || action === "DELETE_GROUP" || action === "REMOVE_MEMBER" || action === "LEAVE_GROUP") {
    return "semantic-badge badge-delete";
  }
  if (action === "UPDATE_TRANSACTION" || action === "UPDATE_GROUP" || action === "UPDATE_ROLE" || action === "TRANSFER_OWNER") {
    return "semantic-badge badge-update";
  }
  return "semantic-badge badge-neutral";
}

export function formatKRW(val) {
  return `${Number(val || 0).toLocaleString("ko-KR")}원`;
}

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function todayDateString() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function formatLocalDateTime(isoStr) {
  if (!isoStr) return "-";
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return isoStr;
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function showToast(msg, isError = false) {
  const el = $("toast");
  el.textContent = msg;
  el.className = isError ? "toast error" : "toast";
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => el.classList.add("hidden"), 3200);
}

export async function withButtonBusy(button, busyText, fn) {
  if (!button || button.disabled) return;
  const original = button.textContent;
  button.disabled = true;
  if (busyText) button.textContent = busyText;
  try {
    return await fn();
  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}

export function makeCell(label, text, className = "") {
  const td = document.createElement("td");
  td.dataset.label = label;
  if (className) td.className = className;
  td.textContent = text;
  return td;
}

export function renderEmptyTableState(tbody, colSpan, iconKind, title, subtitle) {
  tbody.replaceChildren();
  const tr = document.createElement("tr");
  const td = document.createElement("td");
  td.colSpan = colSpan;
  td.className = "table-empty-state";

  const iconWrap = document.createElement("div");
  iconWrap.className = "table-empty-svg";
  iconWrap.appendChild(createLineSvg(iconKind, 24));

  const titleEl = document.createElement("span");
  titleEl.className = "table-empty-title";
  titleEl.textContent = title;

  const subEl = document.createElement("span");
  subEl.className = "table-empty-sub";
  subEl.textContent = subtitle;

  td.append(iconWrap, titleEl, subEl);
  tr.appendChild(td);
  tbody.appendChild(tr);
}
