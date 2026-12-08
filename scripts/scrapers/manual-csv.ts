import { existsSync, readFileSync } from 'node:fs';
import type { ScrapeResult } from '../lib/types.js';

/** 人工維護的價格 CSV（牌塔）。欄位：variantId,price,currency,updatedAt,url */
export function readManualCsv(path: string, shop: string): ScrapeResult {
  if (!existsSync(path)) return { shop, ok: false, error: `找不到 ${path}`, items: [] };
  const lines = readFileSync(path, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  const [header, ...rows] = lines;
  const cols = header.split(',').map((c) => c.trim());
  const idx = (n: string) => cols.indexOf(n);
  const items: ScrapeResult['items'] = [];
  for (const line of rows) {
    const c = line.split(',').map((x) => x.trim());
    const price = Number(c[idx('price')]);
    const currency = c[idx('currency')] === 'JPY' ? 'JPY' : 'TWD';
    const date = c[idx('updatedAt')];
    if (!c[idx('variantId')] || !Number.isFinite(price) || !/^\d{4}-\d{2}-\d{2}/.test(date)) continue;
    items.push({ variantId: c[idx('variantId')], currency, price, inStock: true, url: c[idx('url')] || undefined, fetchedAt: `${date.slice(0, 10)}T00:00:00Z` });
  }
  return { shop, ok: true, manual: true, items };
}
