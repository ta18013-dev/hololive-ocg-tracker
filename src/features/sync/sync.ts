// 同步流程：讀 Sheet → 三方比對 → （使用者確認）→ 備份 → 寫入裝置與 Sheet（規劃 13.3）
import { db } from '../../lib/db';
import type { CollectionRow } from '../../lib/types';
import { KEEP_BACKUPS } from './config';
import { countChanges, EMPTY, isEmpty, samePair, threeWayMerge, type ChangeCount, type MergeResult, type Pair } from './merge3';
import { parseSheet, planWrite, remotePairs, stampNow, type ParsedSheet, type Skipped, type VariantInfo } from './sheetFormat';
import { readCollection, writeCollection, type SheetMeta } from './sheetsApi';

const K = { sheet: 'sync:sheetId', base: 'sync:base', last: 'sync:lastSync', backups: 'sync:backups' };
const kvGet = async <T>(key: string): Promise<T | undefined> => (await db.kv.get(key))?.value as T | undefined;
const kvSet = (key: string, value: unknown) => db.kv.put({ key, value });

export interface SyncState {
  sheetId?: string;
  url?: string;
  lastSync?: string;
}
export const loadState = async (): Promise<SyncState> => (await kvGet<SyncState>(K.sheet)) ?? {};
export const saveState = (s: SyncState) => kvSet(K.sheet, s);
/** 解除連結：忘記 Sheet 與基準（裝置收藏不動） */
export async function unlink() {
  await db.kv.bulkDelete([K.sheet, K.base, K.last]);
}

// 基準：[持有, 目標, 想要]；v0.5.0 的基準沒有第 3 項，視為沒有想要標記
type BaseRec = Record<string, [number, number | null, boolean?]>;
const toMap = (b: BaseRec | undefined) => new Map(Object.entries(b ?? {}).map(([id, [owned, target, wish]]) => [id, { owned, target, wish: !!wish }]));

export interface Preview {
  sheetId: string;
  url: string;
  tab: Parameters<typeof writeCollection>[1];
  parsed: ParsedSheet;
  local: Map<string, Pair>;
  remote: Map<string, Pair>;
  result: MergeResult;
  skipped: Skipped[];
  firstSync: boolean;
}

export async function prepare(sheetId: string, known: (id: string) => boolean): Promise<Preview> {
  const { values, tab, url } = await readCollection(sheetId);
  const parsed = parseSheet(values, known);
  const rows = await db.collection.toArray();
  const local = new Map<string, Pair>();
  for (const r of rows) if (r.owned || r.target !== null || r.wish) local.set(r.variantId, { owned: r.owned, target: r.target, wish: !!r.wish });
  const baseRec = await kvGet<{ sheetId: string; rows: BaseRec }>(K.base);
  // 基準只對同一份 Sheet 有效；換了 Sheet 視為第一次同步
  const firstSync = !baseRec || baseRec.sheetId !== sheetId;
  const base = firstSync ? new Map<string, Pair>() : toMap(baseRec.rows);
  const remote = remotePairs(parsed, base, local);
  return { sheetId, url, tab, parsed, local, remote, result: threeWayMerge(base, local, remote), skipped: parsed.skipped, firstSync };
}

export function summarize(p: Preview, merged: Map<string, Pair>): { device: ChangeCount; sheet: ChangeCount } {
  return { device: countChanges(p.local, merged), sheet: countChanges(p.remote, merged) };
}

export interface Backup {
  at: string;
  reason: string;
  rows: CollectionRow[];
}
export const listBackups = async () => (await kvGet<Backup[]>(K.backups)) ?? [];
export async function backupNow(reason: string) {
  const rows = await db.collection.toArray();
  const list = [{ at: new Date().toISOString(), reason, rows }, ...(await listBackups())].slice(0, KEEP_BACKUPS);
  await kvSet(K.backups, list);
}
/** 以備份取代裝置上的收藏（還原前先備份目前內容） */
export async function restoreBackup(b: Backup) {
  await backupNow('還原前');
  await db.transaction('rw', db.collection, async () => {
    await db.collection.clear();
    await db.collection.bulkPut(b.rows);
  });
}

/** 套用合併結果：先備份裝置 → 寫入裝置 → 寫入 Sheet → 記錄新的基準 */
export async function apply(p: Preview, merged: Map<string, Pair>, info: (id: string) => VariantInfo | undefined): Promise<SyncState> {
  await backupNow('同步前');
  const now = new Date().toISOString();
  const changed: CollectionRow[] = [];
  for (const id of new Set([...p.local.keys(), ...merged.keys()])) {
    const m = merged.get(id) ?? EMPTY;
    const l = p.local.get(id) ?? EMPTY;
    if (!samePair(m, l)) changed.push({ variantId: id, owned: m.owned, target: m.target, wish: m.wish, updatedAt: now });
  }
  if (changed.length) await db.collection.bulkPut(changed);
  const stamp = stampNow();
  const plan = planWrite(p.parsed, merged, info, stamp);
  await writeCollection(p.sheetId, p.tab, plan, deviceName(), stamp);
  const rows: BaseRec = {};
  for (const [id, m] of merged) if (!isEmpty(m)) rows[id] = [m.owned, m.target, m.wish];
  await kvSet(K.base, { sheetId: p.sheetId, rows });
  const state = { sheetId: p.sheetId, url: p.url, lastSync: now };
  await saveState(state);
  return state;
}

export function deviceName(): string {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return 'Android';
  if (/iPhone|iPad/i.test(ua)) return 'iOS';
  if (/Windows/i.test(ua)) return 'Windows';
  if (/Mac/i.test(ua)) return 'Mac';
  return 'Browser';
}
export type { SheetMeta };
