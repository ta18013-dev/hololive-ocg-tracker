import type { PriceEntry, PriceFile, ScrapeResult } from './types.js';

/**
 * 把這次的抓取結果合併進既有價格檔。
 * 核心原則：抓取失敗或沒看到的商品，一律保留上一次的價格與擷取日期，不清空。
 */
export function mergePrices(prev: PriceFile | null, results: ScrapeResult[], fx: PriceFile['fx'], nowIso: string): PriceFile {
  const prices: Record<string, PriceEntry[]> = {};
  const sources: PriceFile['sources'] = { ...(prev?.sources ?? {}) };

  // 先複製舊資料
  for (const [id, list] of Object.entries(prev?.prices ?? {})) prices[id] = list.map((e) => ({ ...e }));

  for (const r of results) {
    const before = sources[r.shop];
    if (!r.ok) {
      sources[r.shop] = { lastSuccessAt: before?.lastSuccessAt ?? null, lastAttemptAt: nowIso, status: 'failed' };
      continue;
    }
    const seen = new Set<string>();
    for (const it of r.items) {
      seen.add(it.variantId);
      const list = (prices[it.variantId] ??= []);
      const cur = list.find((e) => e.shop === r.shop);
      const fetchedAt = it.fetchedAt ?? nowIso;
      if (it.price != null) {
        // 看到價格：更新價格與擷取時間
        const next: PriceEntry = { shop: r.shop, currency: it.currency, price: it.price, inStock: it.inStock, fetchedAt, checkedAt: nowIso, url: it.url ?? cur?.url };
        if (cur) Object.assign(cur, next);
        else list.push(next);
      } else if (cur) {
        // 沒有價格（通常是缺貨）：保留最後價格與其擷取時間，只更新庫存狀態與「看到的時間」
        cur.inStock = it.inStock;
        cur.checkedAt = nowIso;
        if (it.url) cur.url = it.url;
      } else {
        list.push({ shop: r.shop, currency: it.currency, price: null, inStock: it.inStock, fetchedAt, checkedAt: nowIso, url: it.url });
      }
    }
    // 這個來源以前有、這次沒出現的商品 → 視為 partial（價格保留）
    const missing = Object.entries(prices).some(([id, list]) => !seen.has(id) && list.some((e) => e.shop === r.shop));
    sources[r.shop] = {
      lastSuccessAt: nowIso,
      lastAttemptAt: nowIso,
      status: r.manual ? 'manual' : missing ? 'partial' : 'ok'
    };
  }

  return { generatedAt: nowIso, fx, sources, prices };
}
