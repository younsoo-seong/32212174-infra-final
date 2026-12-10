export const GROUP_KEY = "clearledger_active_group";

export const state = {
  user: null,
  groups: [],
  activeGroupId: Number(localStorage.getItem(GROUP_KEY) || 0) || null,
  activeRole: null,
  activeTab: "ledger",
  txFormOpen: false,
  page: 1,
  totalPages: 1,
  auditPage: 1,
  auditTotalPages: 1,
  latestBalanceProof: null,
  loadingCount: 0,
};

export function setWorkspaceLoading(isLoading) {
  state.loadingCount = Math.max(0, state.loadingCount + (isLoading ? 1 : -1));
  const bar = document.getElementById("workspace-loading");
  if (bar) bar.classList.toggle("hidden", state.loadingCount === 0);
}
