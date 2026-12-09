// Google Sheet 同步設定（規劃 13）。用戶端 ID 不是密碼，可放在程式中；不使用用戶端密鑰。
export const GOOGLE_CLIENT_ID = '735620116476-0b2d0pmfuoonik77fre9c3h63i12d6m9.apps.googleusercontent.com';
/** 只能存取本網頁自己建立的檔案（或使用者貼上網址開啟的檔案） */
export const SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const SHEET_TITLE = 'hololive OCG 收藏紀錄（同步）';
export const TAB = 'collection';
export const META_TAB = 'meta';
/** Drive 檔案屬性：用來在新裝置上找到同一份 Sheet */
export const APP_PROP = { key: 'hocgTracker', value: '1' };
export const SCHEMA_VERSION = 1;
/** 下載前的裝置端備份保留份數 */
export const KEEP_BACKUPS = 5;
