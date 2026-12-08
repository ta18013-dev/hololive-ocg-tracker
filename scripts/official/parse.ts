import * as cheerio from 'cheerio';

export interface OfficialItem {
  /** 官方卡片頁 ID（?id=...） */
  id: string;
  number: string; // 例：hBP03-051
  rarity: string; // 例：C / OSR / SEC
  /** 圖檔名尾碼：沒有代表該卡號＋稀有度的第一版，「02」「03」…代表另一款圖（異圖／再收錄） */
  suffix: string;
  name: string;
  imageFile: string;
  /** 卡圖完整網址（頁面 src 為絕對網址或以 / 開頭時才有；存檔頁面的相對路徑無法還原） */
  imageUrl?: string;
}
export interface OfficialPage {
  title: string;
  total: number | null;
  maxPage: number | null;
  items: OfficialItem[];
}

/** hBP03-051_C_02.png → { number: 'hBP03-051', rarity: 'C', suffix: '02' } */
export function parseImageName(file: string): { number: string; rarity: string; suffix: string } | null {
  const m = /^(.+?)_([A-Za-z]+)(?:_(\d+))?\.(?:png|jpe?g|webp)$/i.exec(file);
  return m ? { number: m[1], rarity: m[2], suffix: m[3] ?? '' } : null;
}

/** 解析官方卡表一頁（含第一頁，以及 cardsearch_ex 回傳的後續片段） */
export function parseOfficialList(html: string): OfficialPage {
  const $ = cheerio.load(html);
  const items: OfficialItem[] = [];
  $('li').each((_, li) => {
    const a = $(li).find('a[href*="id="]').first();
    const img = $(li).find('img').first();
    const id = /[?&]id=(\d+)/.exec(a.attr('href') ?? '')?.[1];
    const rawSrc = img.attr('src') ?? '';
    const src = decodeURIComponent(rawSrc.split('/').pop() ?? '');
    const parsed = parseImageName(src);
    if (!id || !parsed) return;
    const imageUrl = /^https?:\/\//.test(rawSrc) ? rawSrc : rawSrc.startsWith('/') ? 'https://hololive-official-cardgame.com' + rawSrc : undefined;
    items.push({ id, ...parsed, name: (img.attr('alt') ?? '').trim(), imageFile: src, ...(imageUrl ? { imageUrl } : {}) });
  });
  const total = Number($('.cardlist-Result_Target_Num .num').first().text()) || null;
  const maxPage = Number(/var max_page = (\d+)/.exec(html)?.[1]) || null;
  return { title: $('h2.product_List_Ttl').first().text().trim(), total, maxPage, items };
}
