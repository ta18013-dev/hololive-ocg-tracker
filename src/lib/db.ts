import Dexie, { type Table } from 'dexie';
import type { CollectionRow } from './types';

export interface KV {
  key: string;
  value: unknown;
}

class TrackerDB extends Dexie {
  collection!: Table<CollectionRow, string>;
  kv!: Table<KV, string>;
  constructor() {
    super('hololive-ocg-tracker');
    this.version(1).stores({ collection: 'variantId, updatedAt', kv: 'key' });
    // v2：「想要數 wanted」改為「目標數 target」；wanted 0（未設定）→ null（使用稀有度預設）
    this.version(2)
      .stores({ collection: 'variantId, updatedAt', kv: 'key' })
      .upgrade((tx) =>
        tx
          .table('collection')
          .toCollection()
          .modify((r: Record<string, unknown>) => {
            const w = Number(r.wanted);
            r.target = Number.isFinite(w) && w > 0 ? Math.floor(w) : null;
            delete r.wanted;
          })
      );
  }
}
export const db = new TrackerDB();

/** 只接受 0 以上整數（小數、負數、非數字自動修正） */
export const toCount = (n: unknown): number => {
  const v = Math.floor(Number(n));
  return Number.isFinite(v) ? Math.max(0, Math.min(9999, v)) : 0;
};

/** 更新某版本的持有數或目標數。target 傳 null＝改回稀有度預設。0 持有的列也保留，讓「刪除」能在合併時正確傳遞。 */
export type RowPatch = { owned?: number; target?: number | null; wish?: boolean };
export async function setRow(variantId: string, patch: RowPatch) {
  const cur = await db.collection.get(variantId);
  await db.collection.put({
    variantId,
    owned: toCount(patch.owned ?? cur?.owned ?? 0),
    target: patch.target === undefined ? cur?.target ?? null : patch.target === null ? null : toCount(patch.target),
    wish: patch.wish ?? cur?.wish ?? false,
    updatedAt: new Date().toISOString()
  });
}
