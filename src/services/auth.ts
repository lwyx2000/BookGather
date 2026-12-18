// 拾卷账号：登录令牌与当前用户信息，统一放在 localStorage。
// 书库服务（8102）要求除公开接口外的请求都带 Authorization: Bearer <token>。

export interface AuthUser {
  id: string;
  username: string;
  display_name: string;
  role: "admin" | "user" | string;
  disabled?: boolean;
  created_at?: string;
  updated_at?: string;
}

const TOKEN_KEY = "sj_auth_token";
const USER_KEY = "sj_auth_user";
const REMEMBER_KEY = "sj_auth_remember";
/** 记住账号的有效期：15 天 */
const REMEMBER_DAYS = 15;
const REMEMBER_MS = REMEMBER_DAYS * 24 * 60 * 60 * 1000;

export interface RememberCred {
  username: string;
  password: string;
  savedAt: number;
}

export function getAuthToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) || "";
  } catch (e) {
    return "";
  }
}

export function getAuthUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch (e) {
    return null;
  }
}

export function setAuth(token: string, user: AuthUser) {
  try {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch (e) {
    // ignore
  }
}

export function setAuthUser(user: AuthUser) {
  try {
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch (e) {
    // ignore
  }
}

export function clearAuth() {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  } catch (e) {
    // ignore
  }
}

/** 读取记住的账号密码；超过 15 天自动清除并返回 null */
export function getRemember(): RememberCred | null {
  try {
    const raw = localStorage.getItem(REMEMBER_KEY);
    if (!raw) return null;
    const cred = JSON.parse(raw) as RememberCred;
    if (!cred || !cred.username || !cred.password || !cred.savedAt) {
      localStorage.removeItem(REMEMBER_KEY);
      return null;
    }
    if (Date.now() - cred.savedAt > REMEMBER_MS) {
      localStorage.removeItem(REMEMBER_KEY);
      return null;
    }
    return cred;
  } catch (e) {
    return null;
  }
}

/** 保存账号密码用于自动登录，每次调用刷新保存时间 */
export function saveRemember(username: string, password: string) {
  try {
    localStorage.setItem(
      REMEMBER_KEY,
      JSON.stringify({ username, password, savedAt: Date.now() } as RememberCred)
    );
  } catch (e) {
    // ignore
  }
}

export function clearRemember() {
  try {
    localStorage.removeItem(REMEMBER_KEY);
  } catch (e) {
    // ignore
  }
}

export function isAdminUser(user?: AuthUser | null): boolean {
  const u = user === undefined ? getAuthUser() : user;
  return !!u && u.role === "admin";
}

/** 给需要放在地址里的文件/封面链接追加 token（服务端支持 ?token=） */
export function withAuthToken(url: string): string {
  const token = getAuthToken();
  if (!token || !url) return url;
  return `${url}${url.includes("?") ? "&" : "?"}token=${encodeURIComponent(token)}`;
}
