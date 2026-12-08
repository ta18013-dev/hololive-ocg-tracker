import * as cheerio from 'cheerio';
import { parseImageName } from './parse.js';

export const ORIGIN = 'https://hololive-official-cardgame.com';

/** 官方單張卡片頁的「収録商品」區塊一筆 */
export interface DetailProduct {
  /** 商品代碼（CARD LIST 連結的 expansion=），例：hBP09 */
  code: string;
  name: string;
  /** 官方分類文字，例：Boosters */
  officialCategory: string;
  /** YYYY-MM-DD；沒有發售日（PR 卡等）時省略 */
  releaseDate?: string;
}

/** 官方單張卡片頁（/cardlist/?id=...）解析結果 */
export interface OfficialDetail {
  name: string;
  number: string;
  rarity: string;
  /** 官方「カードタイプ」原文，例：ホロメン、サポート・イベント・LIMITED */
  typeRaw: string;
  tags: string[]; // 含 # ，例：['#JP', '#4期生']
  products: DetailProduct[];
  /** 卡片敘述：アーツ、エクストラ、能力テキスト等文字（圖示以 alt 文字代替，保留換行） */
  text: string;
  /** 敘述中以〈〉括住的卡名參照（去重），例：['雪花ラミィ'] */
  mentions: string[];
  /** 官方顏色原文（可能多個），例：['紫']；支援卡沒有顏色欄位時為空陣列 */
  colorsRaw: string[];
  hp?: number;
  bloom?: string;
  illustrator?: string;
  imageFile?: string;
  /** 卡圖完整網址（頁面上的 src 為絕對網址或以 / 開頭時才有） */
  imageUrl?: string;
}

const clean = (s: string) =>
  s
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** 取得某元素的文字：<br> 轉換行、<img> 以 alt 取代 */
function textOf($: cheerio.CheerioAPI, el: cheerio.Cheerio<any>): string {
  const c = el.clone();
  c.find('br').replaceWith('\n');
  c.find('img').each((_, i) => {
    $(i).replaceWith($(i).attr('alt') ?? '');
  });
  return clean(c.text());
}

/** 2026年09月19日(土) → 2026-09-19 */
export function parseJpDate(s: string): string | undefined {
  const m = /(\d{4})年(\d{1,2})月(\d{1,2})日/.exec(s);
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : undefined;
}

/** 〈雪花ラミィ〉 → ['雪花ラミィ'] */
export function extractMentions(text: string): string[] {
  return [...new Set([...text.matchAll(/〈([^〈〉]+)〉/g)].map((m) => m[1].trim()).filter(Boolean))];
}

/** 頁面上的 src 轉成官方完整網址；存檔頁面的相對路徑（./xxx_files/…）無法還原時回傳 undefined */
export function toOfficialUrl(src: string | undefined): string | undefined {
  if (!src) return undefined;
  if (/^https?:\/\//.test(src)) return src;
  if (src.startsWith('/')) return ORIGIN + src;
  return undefined;
}

export function parseDetail(html: string): OfficialDetail | null {
  const $ = cheerio.load(html);
  const box = $('.cardlist-Detail_Box').first();
  if (!box.length) return null;

  const fields = new Map<string, cheerio.Cheerio<any>>();
  box.find('.info dl').each((_, dl) => {
    $(dl)
      .children('dt')
      .each((__, dt) => {
        fields.set($(dt).text().trim(), $(dt).next('dd'));
      });
  });

  const number = box.find('.illustrator .number span').first().text().trim();
  const rarity = fields.get('レアリティ')?.text().trim() ?? '';
  if (!number || !rarity) return null;

  // 敘述 1：支援卡等在 .info 內的「能力テキスト」
  const blocks: string[] = [];
  const ability = fields.get('能力テキスト');
  if (ability) {
    const t = textOf($, ability);
    if (t) blocks.push(t);
  }
  // 敘述 2：.txt-Inner 內除了 .info 與 .illustrator 之外的區塊（アーツ、エクストラ、推しスキル…）
  const inner = box.find('.txt-Inner').first().clone();
  inner.find('.info, .illustrator').remove();
  inner.children().each((_, b) => {
    const ps = $(b).children('p');
    if (ps.length >= 2) {
      // 「<p>アーツ</p><p>内容</p>」→「アーツ：內容」
      const label = textOf($, ps.first());
      const body = ps
        .slice(1)
        .toArray()
        .map((p) => textOf($, $(p)))
        .filter(Boolean)
        .join('\n');
      if (body) blocks.push(`${label}：${body}`);
    } else {
      const t = textOf($, $(b));
      if (t) blocks.push(t);
    }
  });
  const text = blocks.join('\n');

  // 収録商品：頁面下方的商品區塊（可多筆，含分類與發售日）
  const products: DetailProduct[] = [];
  $('.cardlist-Detail_Products .products').each((_, p) => {
    const code = /expansion=([^&#"]+)/.exec($(p).find('a[href*="expansion="]').attr('href') ?? '')?.[1];
    if (!code) return;
    const releaseDate = parseJpDate($(p).find('dd').first().text());
    products.push({
      code,
      name: $(p).find('.products-ttl p').first().text().trim(),
      officialCategory: $(p).find('.products-ttl .cat').first().text().trim(),
      ...(releaseDate ? { releaseDate } : {})
    });
  });

  const hp = Number(fields.get('HP')?.text().trim());
  const imgSrc = box.find('.img img').first().attr('src');
  const imageFile = imgSrc?.split('/').pop();
  const imageUrl = toOfficialUrl(imgSrc);
  const colorDd = fields.get('色');
  const colorsRaw = colorDd
    ? colorDd
        .find('img')
        .toArray()
        .map((i) => ($(i).attr('alt') ?? '').trim())
        .filter(Boolean)
    : [];
  if (colorDd && colorsRaw.length === 0 && colorDd.text().trim()) colorsRaw.push(...colorDd.text().trim().split(/[・/、\s]+/));
  const illustrator = box.find('.illustrator .ill-name span').first().text().trim();

  return {
    name: box.find('h1.name').first().text().trim(),
    number,
    rarity,
    typeRaw: fields.get('カードタイプ')?.text().trim() ?? '',
    tags: fields.get('タグ')
      ? fields
          .get('タグ')!
          .find('a')
          .toArray()
          .map((a) => $(a).text().trim())
          .filter(Boolean)
      : [],
    products,
    text,
    mentions: extractMentions(text),
    colorsRaw,
    ...(Number.isFinite(hp) ? { hp } : {}),
    ...(fields.get('Bloomレベル') ? { bloom: fields.get('Bloomレベル')!.text().trim() } : {}),
    ...(illustrator ? { illustrator } : {}),
    ...(imageFile ? { imageFile: decodeURIComponent(imageFile) } : {}),
    ...(imageUrl ? { imageUrl } : {})
  };
}

// ---- 種類、顏色、Bloom 的正規化（對不上時回傳 null，由呼叫端警告並保留原文）----

export type MainType = 'holomem' | 'buzz' | 'oshi' | 'support' | 'cheer';
export type SupportSubtype = 'staff' | 'item' | 'tool' | 'event' | 'fan';
export interface NormalizedType {
  type: MainType;
  subtype?: SupportSubtype;
  limited: boolean;
}

const MAIN: Record<string, MainType> = {
  ホロメン: 'holomem',
  Buzzホロメン: 'buzz',
  推しホロメン: 'oshi',
  サポート: 'support',
  エール: 'cheer'
};
const SUB: Record<string, SupportSubtype> = { スタッフ: 'staff', アイテム: 'item', ツール: 'tool', イベント: 'event', ファン: 'fan' };

/** 「サポート・イベント・LIMITED」→ { type:'support', subtype:'event', limited:true } */
export function normalizeType(typeRaw: string): NormalizedType | null {
  const parts = typeRaw
    .split(/[・･]/)
    .map((p) => p.trim())
    .filter(Boolean);
  const limited = parts.includes('LIMITED');
  const rest = parts.filter((p) => p !== 'LIMITED');
  const type = MAIN[rest[0] ?? ''];
  if (!type) return null;
  if (type !== 'support') return rest.length === 1 ? { type, limited } : null;
  if (rest.length === 1) return { type, limited };
  const subtype = SUB[rest[1]];
  return subtype && rest.length === 2 ? { type, subtype, limited } : null;
}

export type ColorCode = 'white' | 'green' | 'red' | 'blue' | 'purple' | 'yellow' | 'none';
const COLORS: Record<string, ColorCode> = { 白: 'white', 緑: 'green', 赤: 'red', 青: 'blue', 紫: 'purple', 黄: 'yellow', 無: 'none', 無色: 'none' };
export function normalizeColor(raw: string): ColorCode | null {
  return COLORS[raw.trim()] ?? null;
}

export type BloomLevel = 'Debut' | '1st' | '2nd' | 'Spot';
export function normalizeBloom(raw: string): BloomLevel | null {
  const v = raw.trim().toLowerCase();
  return v === 'debut' ? 'Debut' : v === '1st' ? '1st' : v === '2nd' ? '2nd' : v === 'spot' ? 'Spot' : null;
}

export { parseImageName };
