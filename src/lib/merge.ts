import type { CollectionRow } from './types';

/** 以 variantId 合併兩份收藏：同一筆取 updatedAt 較新者（最後寫入為準）。 */
export function mergeCollections(local: CollectionRow[], incoming: CollectionRow[]): CollectionRow[] {
  const map = new Map<string, CollectionRow>();
  for (const r of [...local, ...incoming]) {
    const cur = map.get(r.variantId);
    if (!cur || r.updatedAt > cur.updatedAt) map.set(r.variantId, r);
  }
  return [...map.values()];
}
