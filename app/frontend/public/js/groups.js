import { apiFetch } from "./api.js";
import { closeModal, confirmDialog } from "./modals.js";
import { GROUP_KEY, state } from "./state.js";
import { $, ROLE_LABELS, formatKRW, showToast, withButtonBusy } from "./utils.js";

export function closeGroupSwitcherMenu() {
  $("group-switcher-menu").classList.add("hidden");
  $("group-switcher-btn").classList.remove("open");
  $("group-switcher-btn").setAttribute("aria-expanded", "false");
}

export function renderGroupSwitcher(onSwitch) {
  const switcherBtn = $("group-switcher-btn");
  const menu = $("group-switcher-menu");
  menu.replaceChildren();

  if (state.groups.length === 0) {
    switcherBtn.classList.add("hidden");
    closeGroupSwitcherMenu();
    $("empty-groups-state").classList.remove("hidden");
    $("workspace").classList.add("hidden");
    state.activeGroupId = null;
    state.activeRole = null;
    return;
  }

  $("empty-groups-state").classList.add("hidden");
  $("workspace").classList.remove("hidden");

  if (!state.groups.some((g) => g.id === state.activeGroupId)) {
    state.activeGroupId = state.groups[0].id;
    localStorage.setItem(GROUP_KEY, String(state.activeGroupId));
  }

  if (state.groups.length <= 1) {
    switcherBtn.classList.add("hidden");
    closeGroupSwitcherMenu();
    return;
  }

  switcherBtn.classList.remove("hidden");
  for (const grp of state.groups) {
    const item = document.createElement("button");
    item.type = "button";
    item.role = "menuitem";
    item.className = grp.id === state.activeGroupId ? "switcher-item active" : "switcher-item";

    const left = document.createElement("div");
    const title = document.createElement("span");
    title.className = "switcher-item-title";
    title.textContent = grp.name;
    const sub = document.createElement("span");
    sub.className = "switcher-item-sub";
    sub.textContent = `잔액 ${formatKRW(grp.balance)}`;
    left.append(title, sub);

    const badge = document.createElement("span");
    badge.className = `role-badge role-${grp.role}`;
    badge.textContent =
      (grp.id === state.activeGroupId ? "✓ " : "") +
      (ROLE_LABELS[grp.role] || grp.role).split(" ")[0];

    item.append(left, badge);
    item.addEventListener("click", async () => {
      closeGroupSwitcherMenu();
      if (grp.id === state.activeGroupId) return;
      await onSwitch(grp.id);
    });
    menu.appendChild(item);
  }
}

export function renderAccountGroupsList(onSwitch) {
  const wrap = $("account-groups-list");
  wrap.replaceChildren();
  if (state.groups.length === 0) {
    const empty = document.createElement("span");
    empty.className = "muted";
    empty.textContent = "소속된 모임이 없습니다.";
    wrap.appendChild(empty);
    return;
  }

  for (const grp of state.groups) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "account-group-chip";

    const left = document.createElement("span");
    left.style.fontWeight = "600";
    left.style.color = "var(--brand-navy)";
    left.textContent = `${grp.name} (${formatKRW(grp.balance)})`;

    const badge = document.createElement("span");
    badge.className = `role-badge role-${grp.role}`;
    badge.textContent = (ROLE_LABELS[grp.role] || grp.role).split(" ")[0];

    btn.append(left, badge);
    btn.addEventListener("click", async () => {
      closeModal("account-modal");
      if (grp.id !== state.activeGroupId) {
        await onSwitch(grp.id);
      }
    });
    wrap.appendChild(btn);
  }
}

export function openGroupModal(mode) {
  const isEdit = mode === "edit";
  $("group-modal-mode").value = mode;
  $("group-modal-title").textContent = isEdit ? "모임 설정 수정" : "새 모임 만들기";
  $("group-modal-submit").textContent = isEdit ? "변경 저장" : "생성하기";
  $("delete-group-btn").classList.toggle("hidden", !isEdit);

  if (isEdit) {
    const grp = state.groups.find((g) => g.id === state.activeGroupId);
    $("group-modal-name").value = grp ? grp.name : "";
    $("group-modal-desc").value = grp ? grp.description : "";
  } else {
    $("group-modal-name").value = "";
    $("group-modal-desc").value = "";
  }
  $("group-modal").classList.remove("hidden");
}

export function bindGroupEvents({ onReloadAll }) {
  $("group-switcher-btn").addEventListener("click", (e) => {
    e.stopPropagation();
    const menu = $("group-switcher-menu");
    const willOpen = menu.classList.contains("hidden");
    menu.classList.remove("align-right");
    menu.classList.toggle("hidden", !willOpen);
    $("group-switcher-btn").classList.toggle("open", willOpen);
    $("group-switcher-btn").setAttribute("aria-expanded", String(willOpen));
    if (willOpen) {
      const rect = menu.getBoundingClientRect();
      if (rect.right > window.innerWidth - 16) {
        menu.classList.add("align-right");
      }
    }
  });
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".group-switcher-wrap")) closeGroupSwitcherMenu();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeGroupSwitcherMenu();
  });

  $("open-create-group").addEventListener("click", () => openGroupModal("create"));
  $("empty-create-group-btn").addEventListener("click", () => openGroupModal("create"));
  $("open-edit-group-btn").addEventListener("click", () => openGroupModal("edit"));

  $("group-modal-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const isEdit = $("group-modal-mode").value === "edit";
    await withButtonBusy($("group-modal-submit"), "저장 중...", async () => {
      try {
        const payload = {
          name: $("group-modal-name").value.trim(),
          description: $("group-modal-desc").value.trim(),
        };
        if (isEdit) {
          await apiFetch(`/api/groups/${state.activeGroupId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          showToast("모임 정보가 수정되었습니다.");
        } else {
          const data = await apiFetch("/api/groups", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          state.activeGroupId = data.group.id;
          state.page = 1;
          state.auditPage = 1;
          localStorage.setItem(GROUP_KEY, String(data.group.id));
          showToast(`'${data.group.name}' 모임이 생성되었습니다.`);
        }
        closeModal("group-modal");
        await onReloadAll();
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });

  $("delete-group-btn").addEventListener("click", async () => {
    const ok = await confirmDialog({
      title: "모임 삭제",
      message: "이 모임과 모든 공금 내역·영수증·잔액 사진이 영구 삭제됩니다. 계속하시겠습니까?",
      confirmLabel: "영구 삭제",
    });
    if (!ok) return;

    try {
      await apiFetch(`/api/groups/${state.activeGroupId}`, { method: "DELETE" });
      closeModal("group-modal");
      state.activeGroupId = null;
      localStorage.removeItem(GROUP_KEY);
      showToast("모임이 삭제되었습니다.");
      await onReloadAll();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  $("leave-group-btn").addEventListener("click", async () => {
    const ok = await confirmDialog({
      title: "모임 나가기",
      message: "이 모임에서 탈퇴하시겠습니까?",
      confirmLabel: "나가기",
    });
    if (!ok) return;

    try {
      await apiFetch(`/api/groups/${state.activeGroupId}/members/me`, { method: "DELETE" });
      state.activeGroupId = null;
      localStorage.removeItem(GROUP_KEY);
      showToast("모임에서 나갔습니다.");
      await onReloadAll();
    } catch (err) {
      showToast(err.message, true);
    }
  });
}
