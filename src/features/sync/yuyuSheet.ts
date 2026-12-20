// 遊々亭價格：由同步用 Google Sheet 的「yuyutei」工作表以 IMPORTXML 取得，網頁讀回（規劃 16）。
// 遊々亭封鎖 GitHub Actions 的連線（HTTP 403），但 Google 伺服器可以讀取（2026-12-20 實測）。
//
// 工作表格式（每個系列一欄）：
//   第 1 列：系列代碼（例：hBP09），用來對應版本（パラレル 標記需要知道是哪個商品）
//   第 2 列：遊々亭網址路徑（例：hbp09、search?vers[]=hsd01），可自行修改或新增欄位
//   第 3 列：IMPORTXML 公式（參照第 2 列），結果向下展開：卡片資訊（alt）與價格交錯排列
import { resolveYuyuVariant, type KnownVariant } from '../../lib/shared/resolveVariant';
import type { Card, PriceEntry } from '../../lib/types';
import { db } from '../../lib/db';
import { sheetCall } from './sheetsApi';
import { loadState } from './sync';
import type { Cell } from './sheetFormat';

export const YUYU_TAB = 'yuyutei';
export const YUYU_BASE = 'https://yuyu-tei.jp/sell/hocg/s/';
/**
 * 取每張卡的圖片替代文字（「卡號 稀有度 卡名(標記)」，不下載圖片）與價格（粗體文字），依頁面順序交錯。
 * 遊々亭改版時只需改這裡（已建立的工作表要在 Sheet 中手動修改公式，或刪除工作表讓網頁重建）。
 */
export const YUYU_XPATH =
  "//*[contains(@class,'card-product')]//img[contains(@class,'card')]/@alt | //*[contains(@class,'card-product')]//strong";

/** 系列代碼 → 遊々亭網址路徑：補充包有自己的頁面；預組等用搜尋頁（2026-12-20 確認 hbp09、search?vers[]=hsd01 可用） */
export function yuyuPath(code: string): string | null {
  if (/^hBP\d+$/i.test(code) || /^hEB\d+$/i.test(code)) return code.toLowerCase();
  if (/^hSD\d+$/i.test(code) || /^hYS\d+$/i.test(code)) return `search?vers[]=${code.toLowerCase()}`;
  return null; // エール、PR、hBD、オフィシャルホロカコレクション：遊々亭的代碼待確認，可在 Sheet 自行新增欄位
}

export const formulaFor = (col: string) => `=IMPORTXML("${YUYU_BASE}"&${col}2, "${YUYU_XPATH.replace(/"/g, '""')}")`;

const text = (c: Cell) => (c === null || c === undefined ? '' : String(c).trim());
const ALT = /^(h[A-Za-z]+\d*-\d{3})\s+(\S+)\s+(.+)$/;

export interface YuyuRow {
  number: string;
  rarity: string;
  name: string;
  marks: string[];
  price: number | null;
}

/** 解析一欄（第 3 列以後）：卡片資訊開始一張新卡，之後的「○○円」是它的價格（缺漏不會錯位） */
export function parseColumn(cells: Cell[]): YuyuRow[] {
  const out: YuyuRow[] = [];
  let cur: YuyuRow | null = null;
  for (const c of cells) {
    const s = text(c);
    if (!s) continue;
    const m = ALT.exec(s);
    if (m) {
      const [, number, rarity, full] = m;
      cur = { number, rarity, name: full.replace(/\([^()]*\)/g, '').trim(), marks: [...full.matchAll(/\(([^()]*)\)/g)].map((x) => x[1]), price: null };
      out.push(cur);
      continue;
    }
    const p = /([\d,]+)\s*円/.exec(s);
    if (p && cur && cur.price === null) cur.price = Number(p[1].replace(/,/g, ''));
  }
  return out;
}

export interface SeriesResult {
  code: string;
  path: string;
  ok: boolean;
  /** 讀到的卡片數 */
  items: number;
  /** 對應到版本的數量 */
  matched: number;
  error?: string;
}
export interface YuyuPrices {
  readAt: string;
  prices: Record<string, PriceEntry[]>;
  series: SeriesResult[];
  skipped: { reason: string; items: string[] }[];
}

/** 把讀回的各欄轉成版本價格（純函式，可測試） */
export function buildPrices(columns: Cell[][], cards: Card[], now: string): YuyuPrices {
  const known: KnownVariant[] = cards.flatMap((c) => c.variants.map((v) => ({ id: v.id, number: c.number, rarity: v.rarity, suffix: v.suffix, products: v.products })));
  const prices: Record<string, PriceEntry[]> = {};
  const series: SeriesResult[] = [];
  const skipped = new Map<string, string[]>();
  /** 同一版本在多欄出現（例：頁面上的「注目の商品」）：以卡號前綴與該欄系列相同者優先 */
  const fromOwn = new Set<string>();
  for (const col of columns) {
    const code = text(col[0]);
    const path = text(col[1]);
    if (!code) continue;
    const first = text(col[2]);
    if (!first || first.startsWith('#')) {
      series.push({ code, path, ok: false, items: 0, matched: 0, error: first || '沒有結果（公式尚未計算完成，或頁面沒有商品）' });
      continue;
    }
    const rows = parseColumn(col.slice(2));
    let matched = 0;
    for (const r of rows) {
      const res = resolveYuyuVariant(r, code, known);
      if (!('variantId' in res)) {
        skipped.set(res.skip, [...(skipped.get(res.skip) ?? []), `${r.number} ${r.rarity} ${r.name}${r.marks.map((m) => `(${m})`).join('')}`]);
        continue;
      }
      matched++;
      const own = r.number.toUpperCase().startsWith(code.toUpperCase() + '-');
      if (prices[res.variantId] && (fromOwn.has(res.variantId) || !own)) continue;
      prices[res.variantId] = [{ shop: 'yuyu-tei', currency: 'JPY', price: r.price, inStock: true, fetchedAt: now, url: `${YUYU_BASE}${path}` }];
      if (own) fromOwn.add(res.variantId);
    }
    series.push({ code, path, ok: rows.length > 0, items: rows.length, matched, ...(rows.length ? {} : { error: '讀不到卡片資訊（頁面格式可能改版）' }) });
  }
  return { readAt: now, prices, series, skipped: [...skipped].map(([reason, items]) => ({ reason, items })) };
}

// ---------------------------------------------------------------- Google Sheets 讀寫

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const colLetter = (i: number) => {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

/** 確保 yuyutei 工作表存在，並為還沒有的系列補上欄位（不改動已有的欄位，使用者自行新增的欄位也保留） */
export async function ensureYuyuTab(sheetId: string, codes: string[]): Promise<void> {
  const meta = await sheetCall<{ sheets: { properties: { title: string; sheetId: number; gridProperties: { columnCount: number } } }[] }>(
    `${SHEETS}/${sheetId}?fields=sheets.properties`
  );
  let tab = meta.sheets.find((s) => s.properties.title === YUYU_TAB)?.properties;
  if (!tab) {
    await sheetCall(`${SHEETS}/${sheetId}:batchUpdate`, {
      method: 'POST',
      body: JSON.stringify({ requests: [{ addSheet: { properties: { title: YUYU_TAB, gridProperties: { frozenRowCount: 2, rowCount: 1200, columnCount: Math.max(26, codes.length + 5) } } } }] })
    });
    tab = { title: YUYU_TAB, sheetId: -1, gridProperties: { columnCount: Math.max(26, codes.length + 5) } };
  }
  const head = await sheetCall<{ values?: Cell[][] }>(`${SHEETS}/${sheetId}/values/${encodeURIComponent(`${YUYU_TAB}!1:1`)}`);
  const have = (head.values?.[0] ?? []).map(text);
  const missing = codes.filter((c) => yuyuPath(c) && !have.some((h) => h.toUpperCase() === c.toUpperCase()));
  if (!missing.length) return;
  let next = have.length;
  const needCols = next + missing.length;
  if (needCols > tab.gridProperties.columnCount && tab.sheetId >= 0)
    await sheetCall(`${SHEETS}/${sheetId}:batchUpdate`, {
      method: 'POST',
      body: JSON.stringify({ requests: [{ appendDimension: { sheetId: tab.sheetId, dimension: 'COLUMNS', length: needCols - tab.gridProperties.columnCount + 5 } }] })
    });
  const data = missing.map((code) => {
    const col = colLetter(next++);
    return { range: `${YUYU_TAB}!${col}1:${col}3`, values: [[code], [yuyuPath(code)], [formulaFor(col)]] };
  });
  await sheetCall(`${SHEETS}/${sheetId}/values:batchUpdate`, { method: 'POST', body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data }) });
}

/** 讀回 yuyutei 工作表（以欄為單位） */
export async function readYuyuTab(sheetId: string): Promise<Cell[][]> {
  const r = await sheetCall<{ values?: Cell[][] }>(
    `${SHEETS}/${sheetId}/values/${encodeURIComponent(YUYU_TAB)}?majorDimension=COLUMNS&valueRenderOption=FORMATTED_VALUE`
  );
  return r.values ?? [];
}

/** 系列清單：商品主檔中有遊々亭網址路徑的系列（新到舊） */
export function defaultCodes(productCodes: string[]): string[] {
  return productCodes.filter((c) => yuyuPath(c)).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
}

// ---------------------------------------------------------------- 裝置上的儲存與更新

const STORE_KEY = 'prices:yuyu-sheet';
export const YUYU_EVENT = 'yuyu-prices-updated';
export const loadYuyu = async () => ((await db.kv.get(STORE_KEY))?.value as YuyuPrices | undefined) ?? null;

/** 從同步用 Google Sheet 讀回遊々亭價格並存到裝置（沒有連結 Sheet 時回傳 null） */
export async function refreshYuyu(cards: Card[], productCodes: string[]): Promise<YuyuPrices | null> {
  const { sheetId } = await loadState();
  if (!sheetId) return null;
  await ensureYuyuTab(sheetId, defaultCodes(productCodes));
  const result = buildPrices(await readYuyuTab(sheetId), cards, new Date().toISOString());
  await db.kv.put({ key: STORE_KEY, value: result });
  window.dispatchEvent(new Event(YUYU_EVENT));
  return result;
}

/** 讀取結果的摘要文字 */
export function yuyuSummary(r: YuyuPrices): string {
  const ok = r.series.filter((s) => s.ok);
  const bad = r.series.filter((s) => !s.ok);
  const n = Object.keys(r.prices).length;
  return `遊々亭價格 ${n} 個版本（${ok.length} 個系列）${bad.length ? `；讀不到：${bad.map((s) => s.code).join('、')}（新建立的公式需要幾分鐘計算，稍後再按一次）` : ''}`;
}
