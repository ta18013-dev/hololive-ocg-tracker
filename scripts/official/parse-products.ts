import * as cheerio from 'cheerio';
import { parseJpDate } from './parse-detail.js';

/** 官方卡表首頁（/cardlist/）上的一個商品 */
export interface OfficialProduct {
  code: string;
  name: string;
  /** 官方分類：Boosters / Decks / Accessory / PRカード */
  officialCategory: string;
  /** YYYY-MM-DD；PR 卡等沒有發售日時省略 */
  releaseDate?: string;
}

/**
 * 解析官方卡表首頁：
 *  - 「収録商品」下拉選單：取得所有商品代碼與名稱
 *  - 「商品から収録カードを探す」區塊：取得官方分類與發售日
 */
export function parseProducts(html: string): OfficialProduct[] {
  const $ = cheerio.load(html);
  const map = new Map<string, OfficialProduct>();
  $('select[name="expansion_name"] option').each((_, o) => {
    const code = ($(o).attr('value') ?? '').trim();
    if (code) map.set(code, { code, name: $(o).text().trim(), officialCategory: '' });
  });
  $('.product-item').each((_, li) => {
    const code = /expansion=([^&#"]+)/.exec($(li).find('a[href*="expansion="]').attr('href') ?? '')?.[1];
    if (!code) return;
    const cur = map.get(code) ?? { code, name: $(li).find('.name').first().text().trim(), officialCategory: '' };
    const releaseDate = parseJpDate($(li).find('.info .detail').first().text());
    map.set(code, {
      ...cur,
      officialCategory: $(li).find('.cat').first().text().trim() || cur.officialCategory,
      ...(releaseDate ? { releaseDate } : {})
    });
  });
  return [...map.values()];
}

export interface CategoryRule {
  category: 'booster' | 'deck' | 'other';
  subcategory?: string;
  pattern: string;
}

/** 依商品代碼規則分類；都不符合時回傳 other 並標記 unmatched */
export function categorize(code: string, rules: CategoryRule[]): { category: string; subcategory?: string; unmatched: boolean } {
  for (const r of rules) if (new RegExp(r.pattern).test(code)) return { category: r.category, ...(r.subcategory ? { subcategory: r.subcategory } : {}), unmatched: false };
  return { category: 'other', unmatched: true };
}
