import { apiBlob } from "./api.js";
import { $, CATEGORY_LABELS, formatKRW, formatLocalDateTime, showToast } from "./utils.js";

let receiptObjectUrl = null;
let currentSha256 = "";

export function closeModal(id) {
  $(id).classList.add("hidden");
  if (id === "receipt-modal") {
    $("receipt-preview-body").replaceChildren();
    if (receiptObjectUrl) {
      URL.revokeObjectURL(receiptObjectUrl);
      receiptObjectUrl = null;
    }
    currentSha256 = "";
  }
}

export function initModalHandlers() {
  document.querySelectorAll("[data-close-modal]").forEach((el) => {
    el.addEventListener("click", () => closeModal(el.dataset.closeModal));
  });

  $("copy-sha256-btn").addEventListener("click", async () => {
    if (!currentSha256) return;
    try {
      await navigator.clipboard.writeText(currentSha256);
      showToast("SHA-256 해시가 복사되었습니다.");
    } catch {
      showToast("클립보드 복사를 지원하지 않는 환경입니다.", true);
    }
  });

  $("receipt-zoom-btn").addEventListener("click", () => {
    const img = $("receipt-preview-body").querySelector("img");
    if (!img) return;
    const zoomed = img.classList.toggle("zoomed");
    $("receipt-zoom-btn").textContent = zoomed ? "화면 맞춤" : "원본 크기";
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    for (const id of ["confirm-modal", "receipt-modal", "tx-detail-modal", "account-modal", "group-modal"]) {
      if (!$(id).classList.contains("hidden")) {
        if (id === "confirm-modal") {
          $("confirm-cancel-btn").click();
        } else {
          closeModal(id);
        }
        break;
      }
    }
  });
}

export async function openAttachmentModal(fileUrl, filename, sha256, title = "증빙 자료 미리보기") {
  try {
    const blob = await apiBlob(fileUrl);
    if (receiptObjectUrl) {
      URL.revokeObjectURL(receiptObjectUrl);
    }
    receiptObjectUrl = URL.createObjectURL(blob);

    $("receipt-modal-title").textContent = title;
    const body = $("receipt-preview-body");
    body.replaceChildren();
    const zoomBtn = $("receipt-zoom-btn");
    zoomBtn.classList.add("hidden");
    zoomBtn.textContent = "원본 크기";

    if (blob.type === "application/pdf" || (filename || "").toLowerCase().endsWith(".pdf")) {
      const frame = document.createElement("iframe");
      frame.src = receiptObjectUrl;
      frame.title = title;
      body.appendChild(frame);
    } else {
      const img = document.createElement("img");
      img.src = receiptObjectUrl;
      img.alt = title;
      img.addEventListener("click", () => zoomBtn.click());
      body.appendChild(img);
      zoomBtn.classList.remove("hidden");
    }

    currentSha256 = sha256 || "";
    $("receipt-sha256-text").textContent = currentSha256 || "없음";
    $("copy-sha256-btn").classList.toggle("hidden", !currentSha256);

    const link = $("receipt-download-link");
    link.href = receiptObjectUrl;
    link.download = filename || "attachment";
    $("receipt-modal").classList.remove("hidden");
  } catch (err) {
    showToast(err.message, true);
  }
}

export function openTxDetailModal(tx) {
  const body = $("tx-detail-body");
  body.replaceChildren();
  $("tx-detail-title").textContent = `내역 #${tx.id} 상세 정보`;

  const rows = [
    ["제목", tx.title || tx.description || "-"],
    ["유형 / 카테고리", `${tx.tx_type === "income" ? "수입" : "지출"} · ${CATEGORY_LABELS[tx.category] || tx.category || "기타"}`],
    ["금액", `${tx.tx_type === "income" ? "+" : "-"}${formatKRW(tx.amount)}`],
    ["거래 날짜", tx.occurred_date || "-"],
    ["상세 메모", tx.description || "없음"],
    ["작성자", tx.created_by_name ? `${tx.created_by_name} (@${tx.created_by_username})` : "-"],
    ["시스템 등록일시", formatLocalDateTime(tx.created_at)],
    ["최종 수정일시", formatLocalDateTime(tx.updated_at)],
  ];

  for (const [label, val] of rows) {
    const row = document.createElement("div");
    row.className = "detail-row";
    const lEl = document.createElement("span");
    lEl.className = "detail-label";
    lEl.textContent = label;
    const vEl = document.createElement("span");
    vEl.className = "detail-value";
    vEl.textContent = val;
    row.append(lEl, vEl);
    body.appendChild(row);
  }

  if (tx.receipt_url || tx.balance_proof_url) {
    const row = document.createElement("div");
    row.className = "detail-row";
    const lEl = document.createElement("span");
    lEl.className = "detail-label";
    lEl.textContent = "첨부 증빙";
    const vEl = document.createElement("div");
    vEl.className = "proof-actions";

    if (tx.receipt_url) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-secondary btn-xs";
      btn.textContent = "영수증 보기";
      btn.addEventListener("click", () =>
        openAttachmentModal(tx.receipt_url, tx.receipt_filename, tx.receipt_sha256, "영수증 증빙 미리보기")
      );
      vEl.appendChild(btn);
    }
    if (tx.balance_proof_url) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-accent btn-xs";
      btn.textContent = "잔액사진 보기";
      btn.addEventListener("click", () =>
        openAttachmentModal(tx.balance_proof_url, tx.balance_proof_filename, tx.balance_proof_sha256, "통장 잔액 인증 미리보기")
      );
      vEl.appendChild(btn);
    }
    row.append(lEl, vEl);
    body.appendChild(row);
  }

  $("tx-detail-modal").classList.remove("hidden");
}

export function confirmDialog({ title = "확인", message, confirmLabel = "확인" }) {
  return new Promise((resolve) => {
    $("confirm-modal-title").textContent = title;
    $("confirm-modal-message").textContent = message;
    $("confirm-ok-btn").textContent = confirmLabel;
    $("confirm-modal").classList.remove("hidden");

    const cleanup = (result) => {
      $("confirm-modal").classList.add("hidden");
      $("confirm-ok-btn").removeEventListener("click", onOk);
      $("confirm-cancel-btn").removeEventListener("click", onCancel);
      $("confirm-close-x").removeEventListener("click", onCancel);
      $("confirm-backdrop").removeEventListener("click", onCancel);
      resolve(result);
    };

    const onOk = () => cleanup(true);
    const onCancel = () => cleanup(false);

    $("confirm-ok-btn").addEventListener("click", onOk);
    $("confirm-cancel-btn").addEventListener("click", onCancel);
    $("confirm-close-x").addEventListener("click", onCancel);
    $("confirm-backdrop").addEventListener("click", onCancel);
  });
}
