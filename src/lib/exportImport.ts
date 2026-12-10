import { db, toCount } from './db';
import { mergeCollections } from './merge';
import type { CollectionRow } from './types';

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
const stamp = () => new Date().toISOString().slice(0, 10);

export async function exportJson() {
  const rows = await db.collection.toArray();
  download(
    `ocg-collection-${stamp()}.json`,
    JSON.stringify({ app: 'hololive-ocg-tracker', version: 3, exportedAt: new Date().toISOString(), rows }, null, 2),
    'application/json'
  );
}

export async function exportCsv(infoOf: (variantId: string) => { number: string; name: string; label: string; target: number }) {
  const rows = await db.collection.toArray();
  const lines = ['variantId,number,name,version,owned,target,missing,wish'];
  for (const r of rows) {
    if (r.owned === 0 && r.target === null && !r.wish) continue;
    const l = infoOf(r.variantId);
    const target = r.target ?? l.target;
    lines.push([r.variantId, l.number, l.name, l.label, r.owned, target, Math.max(0, target - r.owned), r.wish ? '♥' : ''].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','));
  }
  download(`ocg-collection-${stamp()}.csv`, '\ufeff' + lines.join('\n'), 'text/csv');
}

/** 匯入 JSON 並與現有資料合併（不覆蓋較新的本機資料）。回傳匯入的筆數。 */
export async function importJson(file: File): Promise<number> {
  const data = JSON.parse(await file.text());
  // 舊版（version 1）的 wanted 轉為 target：0 → null（使用稀有度預設）
  const rows: CollectionRow[] = (data.rows ?? [])
    .filter((r: Record<string, unknown>) => typeof r?.variantId === 'string' && Number.isFinite(r.owned) && typeof r.updatedAt === 'string')
    .map((r: Record<string, unknown>) => {
      const t = r.target !== undefined ? r.target : Number(r.wanted) > 0 ? r.wanted : null;
      return {
        variantId: r.variantId as string,
        owned: toCount(r.owned),
        target: t === null || t === undefined ? null : toCount(t),
        wish: r.wish === true,
        updatedAt: r.updatedAt as string
      };
    });
  if (!rows.length) throw new Error('檔案中沒有可匯入的收藏資料');
  const merged = mergeCollections(await db.collection.toArray(), rows);
  await db.collection.bulkPut(merged);
  return rows.length;
}
