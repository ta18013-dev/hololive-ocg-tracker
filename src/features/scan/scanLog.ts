// 本次掃描紀錄（掃描規劃 6.3）：存在裝置 IndexedDB 的 kv 表，只保留最近一次掃描工作階段
import { db, setRow } from '../../lib/db';

export interface ScanEntry {
  variantId: string;
  number: string;
  label: string;
  qty: number;
  at: string;
}
const KEY = 'scan:session';

export async function loadSession(): Promise<ScanEntry[]> {
  return ((await db.kv.get(KEY))?.value as ScanEntry[] | undefined) ?? [];
}
export async function saveSession(list: ScanEntry[]) {
  await db.kv.put({ key: KEY, value: list });
}
export async function clearSession() {
  await db.kv.delete(KEY);
}

/** 寫入：持有數增加 qty，並記入本次紀錄 */
export async function addScan(entry: Omit<ScanEntry, 'at'>, list: ScanEntry[]): Promise<ScanEntry[]> {
  const cur = (await db.collection.get(entry.variantId))?.owned ?? 0;
  await setRow(entry.variantId, { owned: cur + entry.qty });
  const next = [...list, { ...entry, at: new Date().toISOString() }];
  await saveSession(next);
  return next;
}

/** 復原某一筆（預設最後一筆）：持有數減回該筆數量（最小 0） */
export async function undoScan(list: ScanEntry[], index = list.length - 1): Promise<ScanEntry[]> {
  const e = list[index];
  if (!e) return list;
  const cur = (await db.collection.get(e.variantId))?.owned ?? 0;
  await setRow(e.variantId, { owned: Math.max(0, cur - e.qty) });
  const next = list.filter((_, i) => i !== index);
  await saveSession(next);
  return next;
}
