// Google Sheets／Drive REST API（只用 drive.file 權限；規劃 13.5、13.6）
import { clearToken, getToken } from './googleAuth';
import { APP_PROP, META_TAB, SCHEMA_VERSION, SHEET_TITLE, TAB } from './config';
import { COLUMNS, colLetter, type Cell, type WritePlan } from './sheetFormat';

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number
  ) {
    super(message);
  }
}

/** 帶 Google 權杖呼叫 Sheets／Drive API（401 時重新登入一次；其他錯誤轉成中文說明） */
export const sheetCall = <T = unknown>(url: string, init: RequestInit = {}) => call<T>(url, init);

async function call<T>(url: string, init: RequestInit = {}, retried = false): Promise<T> {
  const t = await getToken();
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) }
  });
  if (res.status === 401 && !retried) {
    clearToken();
    return call<T>(url, init, true);
  }
  if (!res.ok) {
    let msg = `${res.status}`;
    try {
      const j = await res.json();
      msg = j?.error?.message ?? msg;
    } catch {
      /* 非 JSON */
    }
    throw new ApiError(explain(res.status, msg, url), res.status);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

function explain(status: number, msg: string, url: string): string {
  const api = url.includes('/drive/') ? 'Google Drive API' : 'Google Sheets API';
  if (status === 403 && /has not been used|is disabled|SERVICE_DISABLED/i.test(msg))
    return `${api} 尚未啟用：請到 Google Cloud Console 的「API 和服務 → 程式庫」啟用 ${api}，等幾分鐘後再試。`;
  if (status === 404) return '找不到這份 Google Sheet（可能已刪除，或不是用這個 Google 帳號建立的）。';
  if (status === 403) return `沒有權限存取這份 Google Sheet：${msg}`;
  return `Google ${api.includes('Drive') ? 'Drive' : 'Sheets'} 回應錯誤（${status}）：${msg}`;
}

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const range = (r: string) => encodeURIComponent(r);

export interface FoundSheet {
  id: string;
  name: string;
  modifiedTime: string;
}
/** 找出本網頁先前建立的同步用 Sheet（其他裝置建立的也找得到） */
export async function findSheets(): Promise<FoundSheet[]> {
  const q = `mimeType='application/vnd.google-apps.spreadsheet' and trashed=false and appProperties has { key='${APP_PROP.key}' and value='${APP_PROP.value}' }`;
  const r = await call<{ files: FoundSheet[] }>(`${DRIVE}?q=${encodeURIComponent(q)}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc&pageSize=10`);
  return r.files ?? [];
}

/** 建立新的同步用 Sheet：工作表 collection（標題列、凍結、variantId 欄保護）與 meta */
export async function createSheet(): Promise<string> {
  const f = await call<{ id: string }>(`${DRIVE}?fields=id`, {
    method: 'POST',
    body: JSON.stringify({ name: SHEET_TITLE, mimeType: 'application/vnd.google-apps.spreadsheet', appProperties: { [APP_PROP.key]: APP_PROP.value } })
  });
  const meta = await getMeta(f.id);
  const first = meta.sheets[0].properties.sheetId;
  await call(`${SHEETS}/${f.id}:batchUpdate`, {
    method: 'POST',
    body: JSON.stringify({
      requests: [
        { updateSheetProperties: { properties: { sheetId: first, title: TAB, gridProperties: { frozenRowCount: 1 } }, fields: 'title,gridProperties.frozenRowCount' } },
        { addSheet: { properties: { title: META_TAB } } },
        {
          addProtectedRange: {
            protectedRange: {
              range: { sheetId: first, startColumnIndex: 0, endColumnIndex: 1 },
              description: 'variantId 是同步用的鍵，請勿修改',
              warningOnly: true
            }
          }
        },
        { repeatCell: { range: { sheetId: first, startRowIndex: 0, endRowIndex: 1 }, cell: { userEnteredFormat: { textFormat: { bold: true } } }, fields: 'userEnteredFormat.textFormat.bold' } }
      ]
    })
  });
  await call(`${SHEETS}/${f.id}/values/${range(`${TAB}!A1`)}?valueInputOption=RAW`, {
    method: 'PUT',
    body: JSON.stringify({ values: [COLUMNS.map((c) => c.title)] })
  });
  return f.id;
}

interface SheetProps {
  sheetId: number;
  title: string;
  gridProperties: { rowCount: number; columnCount: number };
}
export interface SheetMeta {
  spreadsheetUrl: string;
  properties: { title: string };
  sheets: { properties: SheetProps }[];
}
export const getMeta = (id: string) => call<SheetMeta>(`${SHEETS}/${id}?fields=spreadsheetUrl,properties.title,sheets.properties`);

/** 讀取 collection 工作表全部內容；沒有這個工作表時建立 */
export async function readCollection(id: string): Promise<{ values: Cell[][]; tab: SheetProps; url: string }> {
  let meta = await getMeta(id);
  let tab = meta.sheets.find((s) => s.properties.title === TAB)?.properties;
  if (!tab) {
    await call(`${SHEETS}/${id}:batchUpdate`, { method: 'POST', body: JSON.stringify({ requests: [{ addSheet: { properties: { title: TAB, gridProperties: { frozenRowCount: 1 } } } }] }) });
    meta = await getMeta(id);
    tab = meta.sheets.find((s) => s.properties.title === TAB)!.properties;
  }
  const r = await call<{ values?: Cell[][] }>(`${SHEETS}/${id}/values/${range(TAB)}?valueRenderOption=UNFORMATTED_VALUE&majorDimension=ROWS`);
  return { values: r.values ?? [], tab, url: meta.spreadsheetUrl };
}

/** 依寫入規劃更新 Sheet：刪列 → 擴充格線 → 寫入網頁欄位 → 依卡號排序 → 更新 meta */
export async function writeCollection(id: string, tab: SheetProps, plan: WritePlan, device: string, now: string) {
  const sheetId = tab.sheetId;
  const req: unknown[] = plan.deleteRows.map((i) => ({ deleteDimension: { range: { sheetId, dimension: 'ROWS', startIndex: i, endIndex: i + 1 } } }));
  const rowsAfterDelete = tab.gridProperties.rowCount - plan.deleteRows.length;
  if (plan.totalRows > rowsAfterDelete) req.push({ appendDimension: { sheetId, dimension: 'ROWS', length: plan.totalRows - rowsAfterDelete + 20 } });
  if (plan.header.length > tab.gridProperties.columnCount)
    req.push({ appendDimension: { sheetId, dimension: 'COLUMNS', length: plan.header.length - tab.gridProperties.columnCount } });
  if (req.length) await call(`${SHEETS}/${id}:batchUpdate`, { method: 'POST', body: JSON.stringify({ requests: req }) });

  const data: { range: string; values: Cell[][] }[] = [{ range: `${TAB}!A1`, values: [plan.header] }];
  for (const { key } of COLUMNS) {
    const c = colLetter(plan.col[key]);
    if (plan.rows.length) data.push({ range: `${TAB}!${c}2:${c}${plan.rows.length + 1}`, values: plan.rows.map((r) => [r[key] ?? '']) });
  }
  data.push({ range: `${META_TAB}!A1:B4`, values: [['schemaVersion', SCHEMA_VERSION], ['lastUploadAt', now], ['lastUploadDevice', device], ['rows', plan.rows.length]] });
  await call(`${SHEETS}/${id}/values:batchUpdate`, {
    method: 'POST',
    body: JSON.stringify({ valueInputOption: 'RAW', data: data.filter((d) => d.values.length) })
  }).catch(async (e) => {
    // meta 工作表被刪掉時補建後重試
    if (e instanceof ApiError && e.status === 400 && /meta/i.test(e.message)) {
      await call(`${SHEETS}/${id}:batchUpdate`, { method: 'POST', body: JSON.stringify({ requests: [{ addSheet: { properties: { title: META_TAB } } }] }) });
      await call(`${SHEETS}/${id}/values:batchUpdate`, { method: 'POST', body: JSON.stringify({ valueInputOption: 'RAW', data: data.filter((d) => d.values.length) }) });
    } else throw e;
  });
  if (plan.rows.length > 1)
    await call(`${SHEETS}/${id}:batchUpdate`, {
      method: 'POST',
      body: JSON.stringify({
        requests: [{ sortRange: { range: { sheetId, startRowIndex: 1, endRowIndex: plan.rows.length + 1 }, sortSpecs: [{ dimensionIndex: plan.col.number, sortOrder: 'ASCENDING' }, { dimensionIndex: plan.col.variantId, sortOrder: 'ASCENDING' }] } }]
      })
    });
}
