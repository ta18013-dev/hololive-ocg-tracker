// 卡片排序（規劃 10.2，v3.13）：系列新到舊，系列內依卡號排序。純函式。
import type { Card, Products, Variant } from '../types';

const numCmp = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });

/**
 * 每張卡歸到哪個系列：
 *  - 有勾選收錄商品：顯示版本的收錄商品中，屬於勾選且發售日最新的那一個（同一張卡只出現一次）
 *  - 沒有勾選：卡號前綴（hBP09-001 → hBP09）
 */
export function seriesOf(card: Card, variant: Variant, products: Products, selected: string[]): string {
  if (selected.length) {
    const cands = variant.products.filter((p) => selected.includes(p));
    if (cands.length) return cands.sort((a, b) => (products[b]?.releaseDate ?? '').localeCompare(products[a]?.releaseDate ?? '') || a.localeCompare(b))[0];
  }
  return card.number.split('-')[0];
}

/** 系列依發售日新到舊（沒有發售日的排最後，同日依代碼），系列內依卡號（數字自然排序） */
export function orderCards<T extends { card: Card; variant: Variant }>(list: T[], products: Products, selected: string[]): T[] {
  const keyed = list.map((e) => ({ e, s: seriesOf(e.card, e.variant, products, selected) }));
  return keyed
    .sort((a, b) => {
      if (a.s !== b.s) {
        const da = products[a.s]?.releaseDate ?? '';
        const db = products[b.s]?.releaseDate ?? '';
        if (da !== db) return db.localeCompare(da);
        return numCmp(a.s, b.s);
      }
      return numCmp(a.e.card.number, b.e.card.number);
    })
    .map((x) => x.e);
}
