import * as cheerio from 'cheerio';
import type { ScrapeResult } from '../lib/types.js';

/**
 * 遊々亭（hololive OCG）價格抓取。
 * 解析器依實際儲存的一覽頁（scripts/fixtures/yuyutei-list-hbp09.html）撰寫並有測試。
 * 抓取原則：低頻率（每週一次）、請求間隔數秒、帶可辨識的 User-Agent；
 * 使用前自行確認 robots.txt 與使用條款。
 */
export const SHOP_ID = 'yuyu-tei';
const BASE = 'https://yuyu-tei.jp/sell/hocg/s/';
const DELAY_MS = 3000;
const UA = 'hololive-ocg-tracker/0.1 (personal collection tool; weekly price snapshot)';

/** 官方商品代碼 → 遊々亭網址代碼（小寫）。要抓哪些系列就在這裡列出。 */
export const SET_SLUGS: Record<string, string> = {
  hBP09: 'hbp09'
};

export interface ParsedItem {
  number: string; // 卡號，例：hBP01-072
  rarity: string; // 稀有度，例：C / SEC / OUR
  name: string; // 去掉括號標記後的卡名
  marks: string[]; // 卡名後的括號標記，依序，例：['パラレル/hBP09', 'エラッタ前']
  priceJpy: number | null;
  inStock: boolean;
  stock: number | null; // 庫存數；顯示「◯」（充足）時為 null
  url?: string;
  cardId?: string;
}

const text = (s: string) => s.replace(/\s+/g, ' ').trim();

/** 解析系列一覽頁（https://yuyu-tei.jp/sell/hocg/s/<代碼>） */
export function parseListing(html: string): ParsedItem[] {
  const $ = cheerio.load(html);
  const items: ParsedItem[] = [];
  $('.card-product').each((_, el) => {
    const $el = $(el);
    const alt = text($el.find('img.card').first().attr('alt') ?? '');
    const m = /^(\S+)\s+(\S+)\s+(.+)$/.exec(alt); // 「卡號 稀有度 卡名(標記)」
    if (!m) return;
    const [, number, rarity, fullName] = m;
    const marks = [...fullName.matchAll(/\(([^()]*)\)/g)].map((x) => x[1]);
    const name = fullName.replace(/\([^()]*\)/g, '').trim();
    const priceText = text($el.find('strong.text-end').first().text());
    const pm = /([\d,]+)\s*円/.exec(priceText);
    const stockText = text($el.find('.cart_sell_zaiko').first().text());
    const sm = /(\d+)\s*点/.exec(stockText);
    const soldOut = $el.hasClass('sold-out') || /×/.test(stockText);
    const url = $el.find('a[href*="/sell/hocg/card/"]').first().attr('href');
    items.push({
      number,
      rarity,
      name,
      marks,
      priceJpy: pm ? Number(pm[1].replace(/,/g, '')) : null,
      inStock: !soldOut,
      stock: sm ? Number(sm[1]) : null,
      url,
      cardId: url?.split('/').pop()
    });
  });
  return items;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 抓取 SET_SLUGS 內所有系列。toVariantId 回傳 null 代表無法對應（由呼叫端記錄，不亂猜）。 */
export async function scrapeYuyuTei(toVariantId: (item: ParsedItem, expansion: string) => string | null): Promise<ScrapeResult> {
  const result: ScrapeResult = { shop: SHOP_ID, ok: true, items: [] };
  const entries = Object.entries(SET_SLUGS);
  if (entries.length === 0) return { ...result, ok: false, error: '尚未設定 SET_SLUGS' };
  try {
    for (const [expansion, slug] of entries) {
      const res = await fetch(BASE + slug, { headers: { 'User-Agent': UA } });
      if (!res.ok) throw new Error(`${slug}: HTTP ${res.status}`);
      const parsed = parseListing(await res.text());
      if (parsed.length === 0) throw new Error(`${slug}: 解析不到任何商品（頁面格式可能改版）`);
      for (const it of parsed) {
        const variantId = toVariantId(it, expansion);
        if (!variantId) continue;
        result.items.push({ variantId, currency: 'JPY', price: it.priceJpy, inStock: it.inStock, url: it.url });
      }
      await sleep(DELAY_MS);
    }
    return result;
  } catch (e) {
    return { ...result, ok: false, items: [], error: (e as Error).message };
  }
}
