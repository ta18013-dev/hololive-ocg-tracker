// Google Drive 同步（尚未實作）。
//
// 規劃：用 Google Identity Services 在瀏覽器取得 access token，
// 權限只申請 https://www.googleapis.com/auth/drive.appdata（應用程式專屬資料夾），
// 把收藏存成 appDataFolder 裡的 collection.json。
// 同步流程：下載 → mergeCollections(local, remote) → 寫回本機 → 上傳。
//
// 需要先在 Google Cloud Console 建立 OAuth 用戶端 ID，並填入部署網址。
import type { CollectionRow } from './types';

export interface SyncProvider {
  signIn(): Promise<void>;
  pull(): Promise<CollectionRow[]>;
  push(rows: CollectionRow[]): Promise<void>;
}
