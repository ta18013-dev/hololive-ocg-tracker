// Google 登入（Google Identity Services 權杖模式，無伺服器；規劃 13.5）
import { GOOGLE_CLIENT_ID, SCOPE } from './config';

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}
interface TokenClient {
  requestAccessToken(o?: { prompt?: string }): void;
}
interface Gis {
  accounts: {
    oauth2: {
      initTokenClient(c: {
        client_id: string;
        scope: string;
        callback: (r: TokenResponse) => void;
        error_callback?: (e: { type: string; message?: string }) => void;
      }): TokenClient;
      revoke(token: string, done?: () => void): void;
    };
  };
}
declare global {
  interface Window {
    google?: Gis;
  }
}

let loading: Promise<void> | null = null;
/** 載入 Google 的登入程式庫（開啟同步區塊時先載入，讓按鈕按下時能直接跳出登入視窗） */
export function loadGis(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      loading = null;
      reject(new Error('無法載入 Google 登入程式（請確認網路連線）'));
    };
    document.head.appendChild(s);
  });
  return loading;
}

let token: { value: string; exp: number } | null = null;
export const hasToken = () => !!token && token.exp > Date.now() + 60_000;
export const clearToken = () => {
  token = null;
};

/** 取得存取權杖；過期或沒有時跳出 Google 登入視窗（需在按鈕事件中呼叫，避免被擋） */
export async function getToken(): Promise<string> {
  if (token && token.exp > Date.now() + 60_000) return token.value;
  await loadGis();
  const g = window.google!;
  return new Promise((resolve, reject) => {
    const client = g.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: SCOPE,
      callback: (r) => {
        if (r.error || !r.access_token) {
          reject(new Error(authMessage(r.error, r.error_description)));
          return;
        }
        token = { value: r.access_token, exp: Date.now() + (r.expires_in ?? 3600) * 1000 };
        resolve(r.access_token);
      },
      error_callback: (e) =>
        reject(
          new Error(
            e.type === 'popup_closed'
              ? '登入視窗已關閉，未完成登入'
              : e.type === 'popup_failed_to_open'
                ? '登入視窗被瀏覽器擋住了，請允許此網站開啟彈出視窗後再按一次'
                : `Google 登入失敗（${e.type}）`
          )
        )
    });
    client.requestAccessToken({ prompt: '' });
  });
}

function authMessage(code?: string, desc?: string): string {
  if (code === 'access_denied') return '沒有取得授權。請確認：登入的帳號已加入 Google Cloud 的「測試使用者」，並在授權畫面允許存取。';
  return `Google 登入失敗：${code ?? ''} ${desc ?? ''}`.trim();
}

export function signOut() {
  if (token && window.google) window.google.accounts.oauth2.revoke(token.value);
  token = null;
}
