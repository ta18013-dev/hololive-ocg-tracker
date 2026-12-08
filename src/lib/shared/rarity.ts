// 純函式：瀏覽器與 scripts 共用（不得依賴 DOM 或 Node）
import type { Card, RarityOrder, TargetDefaults, Variant } from '../types';

/** 依卡片種類取得階級表名稱 */
export function tableOf(order: RarityOrder, type: string | undefined): string {
  return order.typeToTable[type ?? ''] ?? order.typeToTable['*'] ?? 'default';
}

/**
 * 稀有度在該卡階級表中的名次（同級名次相同）。
 * untiered（P）回傳 Infinity；不在表中的稀有度視為最高階（表長度）。
 */
export function rarityRank(order: RarityOrder, type: string | undefined, rarity: string): number {
  if (order.untiered.includes(rarity)) return Infinity;
  const steps = order.tables[tableOf(order, type)] ?? [];
  const i = steps.findIndex((s) => (Array.isArray(s) ? s.includes(rarity) : s === rarity));
  return i >= 0 ? i : steps.length;
}

export function isKnownRarity(order: RarityOrder, type: string | undefined, rarity: string): boolean {
  if (order.untiered.includes(rarity)) return true;
  return (order.tables[tableOf(order, type)] ?? []).some((s) => (Array.isArray(s) ? s.includes(rarity) : s === rarity));
}

const idNum = (v: Variant) => Number(v.officialId ?? Number.MAX_SAFE_INTEGER);

/**
 * 格狀畫面要顯示的版本（規劃 10.2）：
 *  - 只在符合條件的版本中（keep：勾選的稀有度、收錄商品等；省略＝全部）取最低階級
 *  - 同階級取官方 ID 較小者（先發行），沒有官方 ID 時取無尾碼的第一版
 *  - P 不參與比較：只有沒有其他符合的版本時才顯示
 */
export function displayVariant(card: Card, order: RarityOrder, keep?: (v: Variant) => boolean): Variant | undefined {
  const pool = keep ? card.variants.filter(keep) : card.variants;
  if (pool.length === 0) return undefined;
  return [...pool].sort((a, b) => {
    const ra = rarityRank(order, card.type, a.rarity);
    const rb = rarityRank(order, card.type, b.rarity);
    if (ra !== rb) return ra - rb;
    if (Boolean(a.suffix) !== Boolean(b.suffix)) return a.suffix ? 1 : -1;
    return idNum(a) - idNum(b) || a.id.localeCompare(b.id);
  })[0];
}

/** 預設目標數量：使用者覆寫 > target-defaults.json 的 byRarity > default */
export function defaultTarget(defaults: TargetDefaults, rarity: string, overrides: Record<string, number> = {}): number {
  return overrides[rarity] ?? defaults.byRarity[rarity] ?? defaults.default;
}

/** 尚缺 = 目標 − 持有，最小 0 */
export const missingCount = (target: number, owned: number) => Math.max(0, target - owned);

/**
 * 顯示卡圖用的版本：依 rarity-order.json 的 sharedImage（例：S 共用 C／U／R 的圖），
 * 優先找同尾碼的對應版本；找不到或該版本沒有卡圖網址時，用自己的圖。
 */
export function imageVariant(card: Card, v: Variant, order: RarityOrder): Variant {
  const from = order.sharedImage?.[v.rarity];
  if (!from?.length) return v;
  const cands = card.variants.filter((x) => from.includes(x.rarity) && x.imageUrl);
  const base = cands.find((x) => (x.suffix ?? '') === (v.suffix ?? '')) ?? cands[0];
  return base ?? v;
}
