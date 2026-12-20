// 遊々亭商品 → 官方版本 ID 的對應規則（v0.8.0 起由網頁與 scripts 共用）
/** 遊々亭商品的最小欄位（GitHub 抓取與 Google Sheet 讀回共用） */
export interface YuyuItem {
  number: string;
  rarity: string;
  marks: string[];
}

export interface KnownVariant { id: string; number: string; rarity: string; suffix?: string; products: string[] }
export type Resolution = { variantId: string } | { skip: string };

/**
 * 把遊々亭商品對應到官方版本 ID。原則：對不上就回報原因，不亂猜。
 *
 * 遊々亭卡名後的括號標記：
 *   （無）            → 該卡號＋稀有度的第一版（無圖檔尾碼）
 *   パラレル/<商品>    → 在該商品再收錄的異圖（需有尾碼且 products 含該商品）
 *   パラレル            → 該系列自己的異圖
 *   パラレル/サイン、パラレル/HR → 特殊版；稀有度本身已區分時只有唯一候選
 *   エラッタ前         → 修正前版本，官方沒有獨立版本，一律略過
 */
export function resolveYuyuVariant(item: YuyuItem, expansion: string, known: KnownVariant[]): Resolution {
  if (item.marks.includes('エラッタ前')) return { skip: 'エラッタ前（修正前版本，官方沒有對應版本）' };
  const cands = known.filter((v) => v.number === item.number && v.rarity === item.rarity);
  if (cands.length === 0) return { skip: '官方卡表找不到此卡號＋稀有度' };
  const mark = item.marks[0] ?? '';
  const reprint = /^パラレル\/(h[A-Za-z]+\d+)$/.exec(mark)?.[1];

  if (reprint) {
    const m = cands.filter((v) => v.suffix && v.products.includes(reprint));
    return m.length === 1 ? { variantId: m[0].id } : { skip: `無法唯一對應「${mark}」（候選 ${m.length} 個）` };
  }
  if (cands.length === 1) return { variantId: cands[0].id };
  if (mark === '') {
    const m = cands.filter((v) => !v.suffix);
    return m.length === 1 ? { variantId: m[0].id } : { skip: '無標記但找不到唯一的第一版' };
  }
  if (mark === 'パラレル') {
    const m = cands.filter((v) => v.suffix && v.products.includes(expansion));
    return m.length === 1 ? { variantId: m[0].id } : { skip: `無法唯一對應「パラレル」（候選 ${m.length} 個）` };
  }
  return { skip: `未處理的版本標記「${mark}」` };
}
