// Sheet 表格 ↔ 收藏的轉換（規劃 13.2）。純函式，可測試。
import { EMPTY, isEmpty, type Pair } from './merge3';

export type ColKey = 'variantId' | 'number' | 'name' | 'rarity' | 'products' | 'owned' | 'target' | 'wish' | 'updatedAt';
/** 網頁讀寫的欄位（以標題文字找欄位，不依順序；使用者可自行增加其他欄位） */
export const COLUMNS: { key: ColKey; title: string }[] = [
  { key: 'variantId', title: 'variantId' },
  { key: 'number', title: '卡號' },
  { key: 'name', title: '卡名' },
  { key: 'rarity', title: '稀有度' },
  { key: 'products', title: '出處' },
  { key: 'owned', title: '持有' },
  { key: 'target', title: '目標' },
  { key: 'wish', title: '想要' },
  { key: 'updatedAt', title: '更新時間' }
];

export interface VariantInfo {
  number: string;
  name: string;
  label: string;
  products: string[];
}
export type Cell = string | number | boolean | null | undefined;

export interface Skipped {
  /** Sheet 上的列號（1 起算，含標題列） */
  row: number;
  variantId: string;
  reason: string;
}
export interface ParsedSheet {
  header: string[];
  /** 欄位位置（0 起算），找不到為 undefined */
  col: Partial<Record<ColKey, number>>;
  /** 有效版本：值與所在列（0 起算） */
  rows: Map<string, { pair: Pair; index: number }>;
  /** 讀不懂的列（不套用，視為 Sheet 沒改過） */
  skipped: Skipped[];
  /** 這些版本在 Sheet 上的值無法使用，比對時以基準值代替 */
  invalid: Set<string>;
  /** 重複的列（同一個 variantId 第二次以後出現），寫入時刪除 */
  duplicates: number[];
  /** 原始資料（含標題列） */
  values: Cell[][];
}

const text = (c: Cell) => (c === null || c === undefined ? '' : String(c).trim());

/** 想要欄：♥、✓、v、1、TRUE、○＝有；空白、0、FALSE＝沒有（規劃 14.4） */
function parseWish(c: Cell): boolean | 'bad' {
  if (c === true) return true;
  if (c === false) return false;
  const s = text(c).toLowerCase();
  if (s === '' || s === '0' || s === 'false') return false;
  if (['♥', '❤', '❤️', '✓', '✔', 'v', '1', 'true', '○', 'o', 'y', 'yes'].includes(s)) return true;
  return 'bad';
}

/** 解析整數（≥ 0）；空白回傳 blank */
function parseCount(c: Cell): number | 'blank' | 'bad' {
  const s = text(c);
  if (s === '') return 'blank';
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n) || n > 9999) return 'bad';
  return n;
}

export function parseSheet(values: Cell[][], known: (id: string) => boolean): ParsedSheet {
  const header = (values[0] ?? []).map(text);
  const col: ParsedSheet['col'] = {};
  for (const { key, title } of COLUMNS) {
    const i = header.indexOf(title);
    if (i >= 0) col[key] = i;
  }
  const rows: ParsedSheet['rows'] = new Map();
  const skipped: Skipped[] = [];
  const invalid = new Set<string>();
  const duplicates: number[] = [];
  if (col.variantId === undefined) return { header, col, rows, skipped, invalid, duplicates, values };
  for (let i = 1; i < values.length; i++) {
    const r = values[i] ?? [];
    const id = text(r[col.variantId]);
    if (!id) continue;
    if (!known(id)) {
      skipped.push({ row: i + 1, variantId: id, reason: '卡表中沒有這個 variantId（保留該列，不處理）' });
      continue;
    }
    if (rows.has(id) || invalid.has(id)) {
      duplicates.push(i);
      skipped.push({ row: i + 1, variantId: id, reason: '重複的列（以第一列為準，此列刪除）' });
      continue;
    }
    const o = col.owned === undefined ? 'blank' : parseCount(r[col.owned]);
    const t = col.target === undefined ? 'blank' : parseCount(r[col.target]);
    const w = col.wish === undefined ? false : parseWish(r[col.wish]);
    if (o === 'bad' || t === 'bad' || w === 'bad') {
      invalid.add(id);
      rows.set(id, { pair: EMPTY, index: i });
      const what = o === 'bad' ? '持有不是 0 以上的整數' : t === 'bad' ? '目標不是 0 以上的整數' : '想要欄看不懂（請用 ♥ 或留空）';
      skipped.push({ row: i + 1, variantId: id, reason: `${what}（改用裝置的值覆寫）` });
      continue;
    }
    rows.set(id, { pair: { owned: o === 'blank' ? 0 : o, target: t === 'blank' ? null : t, wish: w }, index: i });
  }
  return { header, col, rows, skipped, invalid, duplicates, values };
}

export function remotePairs(p: ParsedSheet, base: Map<string, Pair>, local: Map<string, Pair>): Map<string, Pair> {
  const m = new Map<string, Pair>();
  for (const [id, { pair }] of p.rows) {
    m.set(id, p.invalid.has(id) ? base.get(id) ?? local.get(id) ?? EMPTY : pair);
  }
  return m;
}

export interface WritePlan {
  header: string[];
  /** 要刪除的列（0 起算，由大到小） */
  deleteRows: number[];
  /** 刪除後、依序排列的所有資料列（不含標題）；每列只含網頁的欄位 */
  rows: Record<ColKey, Cell>[];
  /** 寫入後總列數（含標題） */
  totalRows: number;
  /** 網頁欄位的位置 */
  col: Record<ColKey, number>;
}

/**
 * 依合併結果規劃寫入：
 * - 既有列：仍有資料者更新網頁欄位（使用者自加的欄位不動）；合併後持有 0 且目標空白者刪除整列；重複列刪除。
 * - 卡表沒有的列、沒有 variantId 的列：原樣保留。
 * - 新的版本加在最後；之後再依卡號排序（整列一起移動）。
 */
export function planWrite(p: ParsedSheet, merged: Map<string, Pair>, info: (id: string) => VariantInfo | undefined, now: string): WritePlan {
  const header = [...p.header];
  while (header.length && header[header.length - 1] === '') header.pop();
  const col = {} as Record<ColKey, number>;
  for (const { key, title } of COLUMNS) {
    const existing = p.col[key];
    if (existing !== undefined) col[key] = existing;
    else {
      col[key] = header.length;
      header.push(title);
    }
  }
  const deleteSet = new Set(p.duplicates);
  for (const [id, { index }] of p.rows) {
    const m = merged.get(id) ?? EMPTY;
    if (isEmpty(m)) deleteSet.add(index);
  }
  const row = (id: string, m: Pair, stamp: Cell, old?: Cell[]): Record<ColKey, Cell> => {
    const i = info(id);
    return {
      variantId: id,
      number: i?.number ?? '',
      name: i?.name ?? '',
      rarity: i?.label ?? '',
      products: i?.products.join('、') ?? '',
      owned: m.owned,
      target: m.target ?? '',
      wish: m.wish ? '♥' : '',
      updatedAt: stamp ?? (old && p.col.updatedAt !== undefined ? old[p.col.updatedAt] ?? '' : '')
    };
  };
  const rows: Record<ColKey, Cell>[] = [];
  const present = new Set<string>();
  for (let i = 1; i < p.values.length; i++) {
    if (deleteSet.has(i)) continue;
    const r = p.values[i] ?? [];
    const id = p.col.variantId === undefined ? '' : text(r[p.col.variantId]);
    const entry = id ? p.rows.get(id) : undefined;
    if (entry && entry.index === i) {
      const m = merged.get(id)!;
      const changed = p.invalid.has(id) || entry.pair.owned !== m.owned || entry.pair.target !== m.target || entry.pair.wish !== m.wish;
      rows.push(row(id, m, changed ? now : undefined, r));
      present.add(id);
    } else {
      // 原樣保留：把網頁欄位的原值寫回
      const keep = {} as Record<ColKey, Cell>;
      for (const { key } of COLUMNS) keep[key] = p.col[key] === undefined ? '' : r[p.col[key]!] ?? '';
      rows.push(keep);
    }
  }
  const added = [...merged.entries()].filter(([id, m]) => !present.has(id) && !isEmpty(m));
  added.sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }));
  for (const [id, m] of added) rows.push(row(id, m, now));
  return { header, deleteRows: [...deleteSet].sort((a, b) => b - a), rows, totalRows: rows.length + 1, col };
}

/** 欄號（0 起算）→ A、B…、AA */
export function colLetter(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** 從 Google Sheet 網址或 ID 取出檔案 ID */
export function sheetIdFrom(input: string): string | null {
  const s = input.trim();
  const m = s.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{20,}$/.test(s) ? s : null;
}

/** 台北時間 yyyy-mm-dd hh:mm */
export function stampNow(d = new Date()): string {
  const t = new Date(d.getTime() + 8 * 3600_000);
  return t.toISOString().slice(0, 16).replace('T', ' ');
}
