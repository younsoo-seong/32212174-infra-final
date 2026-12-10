const TOKEN_KEY = "clearledger_jwt";

let onUnauthorizedHandler = null;

export function setUnauthorizedHandler(fn) {
  onUnauthorizedHandler = fn;
}

export function getStoredToken() {
  return localStorage.getItem(TOKEN_KEY) || "";
}

export function saveToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export async function apiFetch(path, options = {}) {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  const res = await fetch(path, { ...options, headers });
  if (res.status === 401 && !path.startsWith("/api/auth/login") && !path.startsWith("/api/auth/register")) {
    if (onUnauthorizedHandler) onUnauthorizedHandler();
    throw new Error("세션이 만료되었습니다. 다시 로그인해 주세요.");
  }
  const contentType = res.headers.get("content-type") || "";
  const data = contentType.includes("application/json") ? await res.json() : null;
  if (!res.ok) {
    throw new Error((data && data.error) || `요청 오류 (${res.status})`);
  }
  return data;
}

export async function apiBlob(path) {
  const token = getStoredToken();
  const headers = new Headers();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  const res = await fetch(path, { headers });
  if (res.status === 401 && onUnauthorizedHandler) {
    onUnauthorizedHandler();
    throw new Error("세션이 만료되었습니다. 다시 로그인해 주세요.");
  }
  if (!res.ok) {
    throw new Error(`파일을 불러올 수 없습니다 (${res.status})`);
  }
  return res.blob();
}
