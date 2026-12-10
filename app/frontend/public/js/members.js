import { apiFetch } from "./api.js";
import { confirmDialog } from "./modals.js";
import { enhanceSelect, syncCustomSelect } from "./selects.js";
import { setWorkspaceLoading, state } from "./state.js";
import {
  $,
  ROLE_LABELS,
  canManageMembers,
  formatLocalDateTime,
  makeCell,
  showToast,
  withButtonBusy,
} from "./utils.js";

export function updateInviteRoleOptions(myRole) {
  const select = $("invite-role");
  const isOwner = myRole === "OWNER";
  select.replaceChildren();

  const options = isOwner
    ? [
        ["MEMBER", "모임원 (MEMBER)"],
        ["TREASURER", "총무 (TREASURER)"],
        ["AUDITOR", "감사 (AUDITOR)"],
        ["VICE_OWNER", "부회장 (VICE_OWNER)"],
      ]
    : [["MEMBER", "모임원 (MEMBER)"]];

  for (const [val, label] of options) {
    const opt = document.createElement("option");
    opt.value = val;
    opt.textContent = label;
    select.appendChild(opt);
  }
  $("invite-panel-title").textContent = isOwner
    ? "모임원 초대 (회장 전용 전체 역할)"
    : "일반 모임원 초대 (부회장 권한)";
  syncCustomSelect(select);
}

export async function searchUsersForInvite() {
  if (!state.activeGroupId || !canManageMembers(state.activeRole)) return;
  const q = $("user-search-input").value.trim();
  try {
    const data = await apiFetch(
      `/api/users/search?q=${encodeURIComponent(q)}&group_id=${state.activeGroupId}`
    );
    const wrap = $("user-search-results");
    wrap.replaceChildren();
    if (data.users.length === 0) {
      const span = document.createElement("span");
      span.className = "muted";
      span.textContent = "검색 결과가 없습니다.";
      wrap.appendChild(span);
      return;
    }
    for (const u of data.users) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = u.is_member ? "chip chip-joined" : "chip";
      chip.disabled = Boolean(u.is_member);
      chip.textContent = u.is_member
        ? `${u.name} (@${u.username}) · 소속됨`
        : `${u.name} (@${u.username})`;
      if (!u.is_member) {
        chip.addEventListener("click", () => {
          $("invite-username").value = u.username;
        });
      }
      wrap.appendChild(chip);
    }
  } catch (err) {
    showToast(err.message, true);
  }
}

export async function loadMembers({ onRoleSync, onOwnerTransferred }) {
  if (!state.activeGroupId) return;
  setWorkspaceLoading(true);
  try {
    const data = await apiFetch(`/api/groups/${state.activeGroupId}/members`);
    state.activeRole = data.my_role;
    onRoleSync(data.my_role);

    const tbody = $("members-tbody");
    tbody.replaceChildren();
    $("member-count").textContent = `총 ${data.members.length}명`;
    const isOwner = data.my_role === "OWNER";
    const canManage = canManageMembers(data.my_role);

    for (const m of data.members) {
      const tr = document.createElement("tr");
      tr.appendChild(makeCell("이름", m.name));
      tr.appendChild(makeCell("아이디", `@${m.username}`));

      const tdRole = document.createElement("td");
      tdRole.dataset.label = "역할";
      const pill = document.createElement("span");
      pill.className = `role-badge role-${m.role}`;
      pill.textContent = ROLE_LABELS[m.role] || m.role;
      tdRole.appendChild(pill);
      tr.appendChild(tdRole);

      const tdJoined = makeCell("가입일", formatLocalDateTime(m.joined_at), "nowrap-col");
      tdJoined.title = `UTC: ${m.joined_at}`;
      tr.appendChild(tdJoined);

      if (canManage) {
        const tdAct = document.createElement("td");
        tdAct.dataset.label = "권한 관리";
        tdAct.className = "nowrap-col";
        if (isOwner && m.role !== "OWNER") {
          const wrap = document.createElement("div");
          wrap.className = "row-actions";

          const roleSel = document.createElement("select");
          roleSel.className = "role-select-xs";
          for (const [val, label] of [
            ["MEMBER", "모임원"],
            ["TREASURER", "총무"],
            ["AUDITOR", "감사"],
            ["VICE_OWNER", "부회장"],
          ]) {
            const opt = document.createElement("option");
            opt.value = val;
            opt.textContent = label;
            if (m.role === val) opt.selected = true;
            roleSel.appendChild(opt);
          }
          roleSel.addEventListener("change", async () => {
            try {
              await apiFetch(`/api/groups/${state.activeGroupId}/members/${m.user_id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ role: roleSel.value }),
              });
              showToast(`권한이 ${ROLE_LABELS[roleSel.value] || roleSel.value}(으)로 변경되었습니다.`);
            } catch (err) {
              showToast(err.message, true);
            }
            await loadMembers({ onRoleSync, onOwnerTransferred });
          });

          const transferBtn = document.createElement("button");
          transferBtn.type = "button";
          transferBtn.className = "btn btn-secondary btn-xs";
          transferBtn.textContent = "회장 위임";
          transferBtn.addEventListener("click", async () => {
            const ok = await confirmDialog({
              title: "회장 권한 위임",
              message: `@${m.username} 님에게 회장(OWNER) 권한을 위임하시겠습니까? 위임 후 회원님은 부회장(VICE_OWNER)으로 전환됩니다.`,
              confirmLabel: "위임하기",
            });
            if (!ok) return;
            try {
              await apiFetch(`/api/groups/${state.activeGroupId}/transfer-owner`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ target_user_id: m.user_id }),
              });
              showToast(`@${m.username} 님에게 회장 권한을 위임했습니다.`);
              await onOwnerTransferred();
            } catch (err) {
              showToast(err.message, true);
            }
          });

          const kickBtn = document.createElement("button");
          kickBtn.type = "button";
          kickBtn.className = "btn btn-danger btn-xs";
          kickBtn.textContent = "내보내기";
          kickBtn.addEventListener("click", () =>
            handleRemoveMember(m.user_id, m.username, { onRoleSync, onOwnerTransferred })
          );

          wrap.append(roleSel, transferBtn, kickBtn);
          enhanceSelect(roleSel);
          tdAct.appendChild(wrap);
        } else if (data.my_role === "VICE_OWNER" && m.role === "MEMBER") {
          const kickBtn = document.createElement("button");
          kickBtn.type = "button";
          kickBtn.className = "btn btn-danger btn-xs";
          kickBtn.textContent = "내보내기";
          kickBtn.addEventListener("click", () =>
            handleRemoveMember(m.user_id, m.username, { onRoleSync, onOwnerTransferred })
          );
          tdAct.appendChild(kickBtn);
        } else {
          tdAct.textContent = "-";
        }
        tr.appendChild(tdAct);
      }

      tbody.appendChild(tr);
    }
  } catch (err) {
    showToast(err.message, true);
  } finally {
    setWorkspaceLoading(false);
  }
}

async function handleRemoveMember(userId, username, callbacks) {
  const ok = await confirmDialog({
    title: "모임원 내보내기",
    message: `@${username} 님을 모임에서 내보내시겠습니까?`,
    confirmLabel: "내보내기",
  });
  if (!ok) return;

  try {
    await apiFetch(`/api/groups/${state.activeGroupId}/members/${userId}`, { method: "DELETE" });
    showToast(`@${username} 님을 내보냈습니다.`);
    await loadMembers(callbacks);
    await searchUsersForInvite();
  } catch (err) {
    showToast(err.message, true);
  }
}

export function bindMemberEvents(callbacks) {
  let searchTimer = null;
  $("user-search-btn").addEventListener("click", searchUsersForInvite);
  $("user-search-input").addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(searchUsersForInvite, 250);
  });

  $("invite-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    await withButtonBusy($("invite-submit-btn"), "초대 중...", async () => {
      try {
        await apiFetch(`/api/groups/${state.activeGroupId}/members`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            username: $("invite-username").value.trim(),
            role: $("invite-role").value,
          }),
        });
        $("invite-username").value = "";
        showToast("모임원을 초대했습니다.");
        await loadMembers(callbacks);
        await searchUsersForInvite();
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });
}
