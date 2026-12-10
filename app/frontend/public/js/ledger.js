import { apiFetch, getStoredToken } from "./api.js";
import { confirmDialog, openAttachmentModal, openTxDetailModal } from "./modals.js";
import { syncCustomSelect } from "./selects.js";
import { setWorkspaceLoading, state } from "./state.js";
import {
  $,
  CATEGORY_LABELS,
  canWriteLedger,
  formatBytes,
  formatKRW,
  formatLocalDateTime,
  makeCell,
  renderEmptyTableState,
  showToast,
  todayDateString,
  withButtonBusy,
} from "./utils.js";

const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;
const ALLOWED_EXTS = new Set(["png", "jpg", "jpeg", "webp", "pdf"]);
const PAGE_SIZE = 15;

export function setTxFormOpen(open) {
  const writable = canWriteLedger(state.activeRole);
  state.txFormOpen = Boolean(open && writable);
  $("tx-editor-card").classList.toggle("hidden", !state.txFormOpen);
  const toggleBtn = $("toggle-tx-form-btn");
  toggleBtn.classList.toggle("hidden", !writable);
  toggleBtn.textContent = state.txFormOpen ? "등록 폼 닫기" : "+ 내역 등록";
}

function refreshDropzoneUI(inputId, dropzoneId, promptId, pillId, infoId) {
  const file = $(inputId).files[0];
  const zone = $(dropzoneId);
  const prompt = $(promptId);
  const pill = $(pillId);
  const info = $(infoId);

  zone.classList.remove("error");
  if (!file) {
    prompt.classList.remove("hidden");
    pill.classList.add("hidden");
    info.textContent = "";
    return;
  }

  prompt.classList.add("hidden");
  pill.classList.remove("hidden");
  const ext = file.name.includes(".") ? file.name.split(".").pop().toLowerCase() : "";
  if (!ALLOWED_EXTS.has(ext)) {
    zone.classList.add("error");
    info.textContent = `허용되지 않는 확장자 (.${ext})`;
  } else if (file.size > MAX_RECEIPT_BYTES) {
    zone.classList.add("error");
    info.textContent = `${file.name} (${formatBytes(file.size)}) — 5MB 초과`;
  } else {
    info.textContent = `${file.name} (${formatBytes(file.size)})`;
  }
}

function bindCustomDropzone(inputId, dropzoneId, promptId, pillId, infoId, clearBtnId) {
  const input = $(inputId);
  const zone = $(dropzoneId);
  const clearBtn = $(clearBtnId);

  zone.addEventListener("click", (e) => {
    if (e.target === clearBtn) return;
    input.click();
  });
  zone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      input.click();
    }
  });
  zone.addEventListener("dragover", (e) => {
    e.preventDefault();
    zone.classList.add("dragover");
  });
  zone.addEventListener("dragleave", () => zone.classList.remove("dragover"));
  zone.addEventListener("drop", (e) => {
    e.preventDefault();
    zone.classList.remove("dragover");
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      input.files = e.dataTransfer.files;
      refreshDropzoneUI(inputId, dropzoneId, promptId, pillId, infoId);
    }
  });
  input.addEventListener("change", () =>
    refreshDropzoneUI(inputId, dropzoneId, promptId, pillId, infoId)
  );
  clearBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    input.value = "";
    refreshDropzoneUI(inputId, dropzoneId, promptId, pillId, infoId);
  });
}

function updateAmountPreview() {
  const val = Number($("tx-amount").value);
  const preview = $("tx-amount-preview");
  if (!val || val <= 0 || Number.isNaN(val)) {
    preview.classList.add("hidden");
    preview.textContent = "";
    return;
  }
  preview.textContent = `입력 금액: ${formatKRW(val)}`;
  preview.classList.remove("hidden");
}

function isFileValidOrEmpty(file) {
  if (!file) return true;
  const ext = file.name.includes(".") ? file.name.split(".").pop().toLowerCase() : "";
  return ALLOWED_EXTS.has(ext) && file.size > 0 && file.size <= MAX_RECEIPT_BYTES;
}

export function resetTxForm() {
  $("tx-edit-id").value = "";
  $("tx-form-title").textContent = "입출금 내역 등록";
  $("tx-submit-btn").textContent = "내역 등록";
  $("tx-remove-receipt-wrap").classList.add("hidden");
  $("tx-remove-proof-wrap").classList.add("hidden");
  $("tx-remove-receipt").checked = false;
  $("tx-remove-proof").checked = false;
  $("tx-type").value = "income";
  $("tx-category").value = "MEMBERSHIP_FEE";
  syncCustomSelect("tx-type");
  syncCustomSelect("tx-category");
  $("tx-occurred-at").value = todayDateString();
  $("tx-amount").value = "";
  $("tx-title").value = "";
  $("tx-description").value = "";
  $("tx-receipt").value = "";
  $("tx-balance-proof").value = "";
  updateAmountPreview();
  refreshDropzoneUI("tx-receipt", "receipt-dropzone", "receipt-empty-prompt", "receipt-selected-pill", "tx-receipt-info");
  refreshDropzoneUI("tx-balance-proof", "proof-dropzone", "proof-empty-prompt", "proof-selected-pill", "tx-proof-info");
}

function startEditTx(tx) {
  $("tx-edit-id").value = String(tx.id);
  $("tx-form-title").textContent = `내역 #${tx.id} 수정`;
  $("tx-submit-btn").textContent = "수정 저장";
  $("tx-type").value = tx.tx_type;
  $("tx-category").value = tx.category || "OTHER";
  syncCustomSelect("tx-type");
  syncCustomSelect("tx-category");
  $("tx-occurred-at").value = tx.occurred_date || todayDateString();
  $("tx-amount").value = String(tx.amount);
  $("tx-title").value = tx.title || tx.description || "";
  $("tx-description").value = tx.description && tx.description !== tx.title ? tx.description : (tx.description || "");
  $("tx-receipt").value = "";
  $("tx-balance-proof").value = "";
  updateAmountPreview();
  refreshDropzoneUI("tx-receipt", "receipt-dropzone", "receipt-empty-prompt", "receipt-selected-pill", "tx-receipt-info");
  refreshDropzoneUI("tx-balance-proof", "proof-dropzone", "proof-empty-prompt", "proof-selected-pill", "tx-proof-info");
  $("tx-remove-receipt").checked = false;
  $("tx-remove-proof").checked = false;
  $("tx-remove-receipt-wrap").classList.toggle("hidden", !tx.receipt_filename);
  $("tx-remove-proof-wrap").classList.toggle("hidden", !tx.balance_proof_filename);
  setTxFormOpen(true);
  $("tx-editor-card").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

export function renderRatioAndCategories(balRes) {
  const totalIncome = balRes.total_income;
  const totalExpense = balRes.total_expense;
  const pct = totalIncome > 0 ? Math.min(100, Math.round((totalExpense / totalIncome) * 100)) : 0;
  $("ratio-label").textContent = totalIncome > 0 ? `${pct}%` : "수입 없음";
  $("ratio-fill").style.width = `${pct}%`;

  const wrap = $("category-summary-wrap");
  wrap.replaceChildren();
  const entries = Object.entries(balRes.expense_by_category || {}).sort((a, b) => b[1] - a[1]);
  if (entries.length === 0) {
    wrap.classList.add("hidden");
    return;
  }
  wrap.classList.remove("hidden");
  for (const [cat, amount] of entries) {
    const chip = document.createElement("span");
    chip.className = "cat-summary-chip";
    const label = document.createTextNode(`${CATEGORY_LABELS[cat] || cat} `);
    const strong = document.createElement("strong");
    strong.textContent = formatKRW(amount);
    chip.append(label, strong);
    wrap.appendChild(chip);
  }
}

export function buildTxQueryString() {
  const params = new URLSearchParams();
  const txType = $("filter-tx-type").value;
  if (txType) params.set("tx_type", txType);
  const category = $("filter-category").value;
  if (category) params.set("category", category);
  const month = $("filter-month").value;
  if (month) params.set("month", month);
  const q = $("filter-keyword").value.trim();
  if (q) params.set("q", q);
  params.set("page", String(state.page));
  params.set("limit", String(PAGE_SIZE));
  return `?${params.toString()}`;
}

function hasActiveTxFilters() {
  return Boolean(
    $("filter-tx-type").value ||
      $("filter-category").value ||
      $("filter-month").value ||
      $("filter-keyword").value.trim()
  );
}

export function renderTransactions(txRes, onDataChanged) {
  const transactions = txRes.transactions || [];
  state.page = txRes.page || 1;
  state.totalPages = txRes.total_pages || 1;

  const total = txRes.total_count ?? transactions.length;
  $("tx-count").textContent = `총 ${total}건`;
  $("tx-pagination").classList.toggle("hidden", state.totalPages <= 1);
  $("tx-page-info").textContent = `${state.page} / ${state.totalPages} 페이지`;
  $("tx-prev-page").disabled = state.page <= 1;
  $("tx-next-page").disabled = state.page >= state.totalPages;

  const summaryBar = $("period-summary-bar");
  if (hasActiveTxFilters() && txRes.period_summary) {
    const ps = txRes.period_summary;
    $("period-income").textContent = `수입 +${formatKRW(ps.total_income)}`;
    $("period-expense").textContent = `지출 -${formatKRW(ps.total_expense)}`;
    $("period-net").textContent = `순증감 ${ps.net_change >= 0 ? "+" : ""}${formatKRW(ps.net_change)}`;
    summaryBar.classList.remove("hidden");
  } else {
    summaryBar.classList.add("hidden");
  }

  const tbody = $("tx-tbody");
  const writable = canWriteLedger(state.activeRole);

  if (transactions.length === 0) {
    renderEmptyTableState(
      tbody,
      writable ? 7 : 6,
      hasActiveTxFilters() ? "search" : "ledger",
      hasActiveTxFilters() ? "검색 조건에 일치하는 내역이 없습니다" : "아직 등록된 공금 내역이 없습니다",
      hasActiveTxFilters()
        ? "필터 조건을 초기화하거나 다른 검색어로 조회해 보세요."
        : writable
          ? "상단의 '+ 내역 등록' 버튼을 눌러 첫 입출금 내역을 기록하세요."
          : "총무 또는 임원이 입출금 내역을 등록하면 이곳에 투명하게 공개됩니다."
    );
    return;
  }

  tbody.replaceChildren();
  for (const tx of transactions) {
    const tr = document.createElement("tr");
    const txDate = tx.occurred_date || (tx.created_at || "").slice(0, 10);
    const tdDate = makeCell("거래일", txDate, "nowrap-col");
    tdDate.title = `시스템 등록: ${formatLocalDateTime(tx.created_at)}`;
    tr.appendChild(tdDate);

    const tdClass = document.createElement("td");
    tdClass.dataset.label = "분류";
    tdClass.className = "nowrap-col";
    const typeSpan = document.createElement("span");
    typeSpan.className = `semantic-badge ${tx.tx_type === "income" ? "badge-income" : "badge-expense"}`;
    typeSpan.textContent = tx.tx_type === "income" ? "수입" : "지출";
    const catSpan = document.createElement("span");
    catSpan.className = "cat-badge";
    catSpan.textContent = CATEGORY_LABELS[tx.category] || tx.category || "기타";
    tdClass.append(typeSpan, catSpan);
    tr.appendChild(tdClass);

    const tdContent = document.createElement("td");
    tdContent.dataset.label = "제목 · 내용";
    const titleBtn = document.createElement("button");
    titleBtn.type = "button";
    titleBtn.className = "tx-title-btn";
    const titleEl = document.createElement("span");
    titleEl.className = "tx-title-main";
    titleEl.textContent = tx.title || tx.description || "-";
    titleBtn.appendChild(titleEl);
    titleBtn.addEventListener("click", () => openTxDetailModal(tx));
    tdContent.appendChild(titleBtn);

    if (tx.description && tx.description !== tx.title) {
      const descEl = document.createElement("span");
      descEl.className = "tx-desc-sub";
      descEl.textContent = tx.description;
      tdContent.appendChild(descEl);
    }
    tr.appendChild(tdContent);

    tr.appendChild(
      makeCell(
        "금액",
        `${tx.tx_type === "income" ? "+" : "-"}${formatKRW(tx.amount)}`,
        `num-col ${tx.tx_type === "income" ? "text-income" : "text-expense"}`
      )
    );

    const tdProofs = document.createElement("td");
    tdProofs.dataset.label = "증빙 자료";
    tdProofs.className = "nowrap-col";
    if (tx.receipt_url || tx.balance_proof_url) {
      const wrap = document.createElement("div");
      wrap.className = "proof-actions";
      if (tx.receipt_url) {
        const rBtn = document.createElement("button");
        rBtn.type = "button";
        rBtn.className = "btn btn-secondary btn-xs";
        rBtn.textContent = "영수증";
        rBtn.addEventListener("click", () =>
          openAttachmentModal(tx.receipt_url, tx.receipt_filename, tx.receipt_sha256, "영수증 증빙 미리보기")
        );
        wrap.appendChild(rBtn);
      }
      if (tx.balance_proof_url) {
        const pBtn = document.createElement("button");
        pBtn.type = "button";
        pBtn.className = "btn btn-accent btn-xs";
        pBtn.textContent = "잔액사진";
        pBtn.addEventListener("click", () =>
          openAttachmentModal(
            tx.balance_proof_url,
            tx.balance_proof_filename,
            tx.balance_proof_sha256,
            "통장 잔액 인증 미리보기"
          )
        );
        wrap.appendChild(pBtn);
      }
      tdProofs.appendChild(wrap);
    } else {
      tdProofs.textContent = "-";
    }
    tr.appendChild(tdProofs);

    tr.appendChild(makeCell("작성자", tx.created_by_name ? tx.created_by_name : "-", "nowrap-col"));

    if (writable) {
      const tdActions = document.createElement("td");
      tdActions.dataset.label = "관리";
      tdActions.className = "nowrap-col";
      const wrap = document.createElement("div");
      wrap.className = "row-actions";

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn btn-secondary btn-xs";
      editBtn.textContent = "수정";
      editBtn.addEventListener("click", () => startEditTx(tx));

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-danger btn-xs";
      delBtn.textContent = "삭제";
      delBtn.addEventListener("click", async () => {
        const ok = await confirmDialog({
          title: "내역 삭제",
          message: `입출금 내역 #${tx.id}을(를) 삭제하시겠습니까? 삭제 후 감사 로그에 기록됩니다.`,
          confirmLabel: "삭제",
        });
        if (!ok) return;
        try {
          await apiFetch(`/api/groups/${state.activeGroupId}/transactions/${tx.id}`, { method: "DELETE" });
          showToast("내역이 삭제되었습니다.");
          await onDataChanged();
        } catch (err) {
          showToast(err.message, true);
        }
      });

      wrap.append(editBtn, delBtn);
      tdActions.appendChild(wrap);
      tr.appendChild(tdActions);
    }

    tbody.appendChild(tr);
  }
}

async function downloadExportFile(endpoint, filename) {
  if (!state.activeGroupId) return;
  setWorkspaceLoading(true);
  try {
    const res = await fetch(`/api/groups/${state.activeGroupId}/${endpoint}${buildTxQueryString()}`, {
      headers: { Authorization: `Bearer ${getStoredToken()}` },
    });
    if (!res.ok) throw new Error(`파일 다운로드 실패 (${res.status})`);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  } catch (err) {
    showToast(err.message, true);
  } finally {
    setWorkspaceLoading(false);
  }
}

export function bindLedgerEvents({ onReloadActive, onReloadAll }) {
  $("tx-occurred-at").value = todayDateString();
  $("tx-amount").addEventListener("input", updateAmountPreview);

  bindCustomDropzone(
    "tx-receipt",
    "receipt-dropzone",
    "receipt-empty-prompt",
    "receipt-selected-pill",
    "tx-receipt-info",
    "clear-receipt-btn"
  );
  bindCustomDropzone(
    "tx-balance-proof",
    "proof-dropzone",
    "proof-empty-prompt",
    "proof-selected-pill",
    "tx-proof-info",
    "clear-proof-btn"
  );

  $("toggle-tx-form-btn").addEventListener("click", () => {
    const nextOpen = !state.txFormOpen;
    if (nextOpen && !$("tx-edit-id").value) resetTxForm();
    setTxFormOpen(nextOpen);
  });
  $("tx-close-form").addEventListener("click", () => {
    resetTxForm();
    setTxFormOpen(false);
  });
  $("tx-cancel-edit").addEventListener("click", () => {
    resetTxForm();
    setTxFormOpen(false);
  });

  $("latest-proof-btn").addEventListener("click", () => {
    const p = state.latestBalanceProof;
    if (!p) return;
    openAttachmentModal(p.url, p.filename, p.sha256, `최신 통장 잔액 인증 (거래 #${p.tx_id})`);
  });

  $("export-csv-btn").addEventListener("click", () =>
    downloadExportFile("transactions/export", `clearledger-group-${state.activeGroupId}.csv`)
  );
  $("export-pdf-btn").addEventListener("click", () =>
    downloadExportFile("transactions/export.pdf", `clearledger-group-${state.activeGroupId}.pdf`)
  );

  let filterTimer = null;
  for (const id of ["filter-tx-type", "filter-category", "filter-month"]) {
    $(id).addEventListener("change", () => {
      state.page = 1;
      onReloadActive();
    });
  }
  $("filter-keyword").addEventListener("input", () => {
    clearTimeout(filterTimer);
    filterTimer = setTimeout(() => {
      state.page = 1;
      onReloadActive();
    }, 250);
  });
  $("filter-reset-btn").addEventListener("click", () => {
    $("filter-tx-type").value = "";
    $("filter-category").value = "";
    syncCustomSelect("filter-tx-type");
    syncCustomSelect("filter-category");
    $("filter-month").value = "";
    $("filter-keyword").value = "";
    state.page = 1;
    onReloadActive();
  });

  $("tx-prev-page").addEventListener("click", () => {
    if (state.page > 1) {
      state.page -= 1;
      onReloadActive();
    }
  });
  $("tx-next-page").addEventListener("click", () => {
    if (state.page < state.totalPages) {
      state.page += 1;
      onReloadActive();
    }
  });

  $("tx-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.activeGroupId) return;

    const editId = $("tx-edit-id").value;
    const receiptFile = $("tx-receipt").files[0];
    const proofFile = $("tx-balance-proof").files[0];
    if (!isFileValidOrEmpty(receiptFile) || !isFileValidOrEmpty(proofFile)) {
      showToast("첨부 파일 형식 또는 5MB 용량 제한을 확인해 주세요.", true);
      return;
    }

    const formData = new FormData();
    formData.append("tx_type", $("tx-type").value);
    formData.append("category", $("tx-category").value);
    formData.append("occurred_at", $("tx-occurred-at").value);
    formData.append("amount", $("tx-amount").value);
    formData.append("title", $("tx-title").value.trim());
    formData.append("description", $("tx-description").value.trim());
    if (editId && $("tx-remove-receipt").checked) formData.append("remove_receipt", "true");
    if (editId && $("tx-remove-proof").checked) formData.append("remove_balance_proof", "true");
    if (receiptFile) formData.append("receipt", receiptFile);
    if (proofFile) formData.append("balance_proof", proofFile);

    await withButtonBusy($("tx-submit-btn"), "저장 중...", async () => {
      try {
        const url = editId
          ? `/api/groups/${state.activeGroupId}/transactions/${editId}`
          : `/api/groups/${state.activeGroupId}/transactions`;
        await apiFetch(url, { method: editId ? "PATCH" : "POST", body: formData });
        resetTxForm();
        setTxFormOpen(false);
        await onReloadAll();
        showToast(editId ? "내역이 수정되었습니다." : "내역이 등록되었습니다.");
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });
}
