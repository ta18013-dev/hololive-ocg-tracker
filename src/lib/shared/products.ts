// 收錄商品名稱的顯示用簡稱（規劃 10.6，v3.12）。純函式：瀏覽器與測試共用。
import type { Product } from '../types';

/** 頭尾的空白、連字號、中點、底線 */
const trimMarks = (s: string) =>
  s
    .replace(/\s+[–—-]\s+/g, ' ') // 移除文字後留下的「 – 」
    .replace(/^[\s\-–—・_:：]+|[\s\-–—・_:：]+$/g, '')
    .replace(/\s{2,}/g, ' ');

/** 其他商品要移除的文字 */
const OTHER_REMOVE = [/【[^】]*】/g, /hololive OFFICIAL CARD GAME/gi, /オフィシャルホロカコレクション/g, /Official holoca Collection/gi];

/** 日文名稱簡稱 */
export function shortNameJa(p: Pick<Product, 'name' | 'category'>): string {
  let s = p.name;
  if (p.category === 'booster') {
    // 有「」取括號內；否則去掉開頭的ブースターパック／エクストラブースター
    const q = /「([^」]+)」/.exec(s);
    s = q ? q[1] : s.replace(/^(ブースターパック|エクストラブースター)/, '');
  } else if (p.category === 'deck') {
    s = s.replace(/【[^】]*】/g, '').replace(/スタートデッキ/g, '');
    // 去掉スタートデッキ後只剩「…」時，取括號內
    const q = /^\s*「([^」]+)」\s*$/.exec(s);
    if (q) s = q[1];
    // ライブスタートデッキ：ライブ 白上フブキ → ライブ-白上フブキ
    s = trimMarks(s).replace(/^ライブ\s+/, 'ライブ-');
  } else {
    for (const r of OTHER_REMOVE) s = s.replace(r, ' ');
  }
  return trimMarks(s) || p.name;
}

/** 英文名稱簡稱（官方英文版名稱，例：Booster Pack – Blooming Radiance → Blooming Radiance） */
export function shortNameEn(p: Pick<Product, 'nameEn' | 'category'>): string | undefined {
  if (!p.nameEn) return undefined;
  let s = p.nameEn;
  if (p.category === 'booster') s = s.replace(/^(Booster Pack|Extra Booster)/i, '');
  else if (p.category === 'deck') s = trimMarks(s.replace(/Start Deck/gi, '')).replace(/^Live\s+/, 'Live-');
  else for (const r of OTHER_REMOVE) s = s.replace(r, ' ');
  return trimMarks(s) || p.nameEn;
}

/** 顯示用第一行：系列編號/發售日期（沒有發售日只顯示編號） */
export const productHeadline = (code: string, p: Product | undefined) => (p?.releaseDate ? `${code}/${p.releaseDate}` : code);

/** 最新的ブースターパック（依發售日；只看 used 中有出現的商品）。開啟網頁時預設顯示這個系列 */
export function latestBooster(products: Record<string, Product>, used: Set<string>): string | undefined {
  return [...used]
    .filter((c) => products[c]?.category === 'booster' && products[c].releaseDate)
    .sort((a, b) => products[b].releaseDate!.localeCompare(products[a].releaseDate!) || b.localeCompare(a))[0];
}
