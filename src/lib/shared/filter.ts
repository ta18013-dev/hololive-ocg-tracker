// 純函式：篩選邏輯（規劃 10.1、10.1.1）。瀏覽器與測試共用。
import type { Card, Talents } from '../types';
import { allGroups, normTag } from './talents';

export interface FilterState {
  keyword: string;
  /** 同時搜尋卡片敘述 */
  searchText: boolean;
  /** 所屬團體：三層各自獨立，選單內為 OR */
  branches: string[];
  groups: string[];
  /** 成員日文名 */
  members: string[];
  /** 卡片種類：holomem / buzz / oshi / support（父項＝全部支援卡）/ staff / item / tool / event / fan / cheer */
  types: string[];
  /** LIMITED：縮小範圍（與其他種類 AND） */
  limited: boolean;
  bloom: string[];
  /** 顏色：正向列舉、AND；勾選任何顏色時支援卡不列入 */
  colors: string[];
  rarities: string[];
  products: string[];
  tags: string[];
  onlyMissing: boolean;
  /** 只看想要（與只看缺卡為 AND，規劃 14.2） */
  onlyWish: boolean;
}

export const emptyFilter = (searchText = false): FilterState => ({
  keyword: '',
  searchText,
  branches: [],
  groups: [],
  members: [],
  types: [],
  limited: false,
  bloom: [],
  colors: [],
  rarities: [],
  products: [],
  tags: [],
  onlyMissing: false,
  onlyWish: false
});

/** 目前有幾個篩選條件被設定（顯示在「清除」按鈕旁） */
export function activeCount(f: FilterState): number {
  return (
    (f.keyword.trim() ? 1 : 0) +
    f.branches.length +
    f.groups.length +
    f.members.length +
    f.types.length +
    (f.limited ? 1 : 0) +
    f.bloom.length +
    f.colors.length +
    f.rarities.length +
    f.products.length +
    f.tags.length +
    (f.onlyMissing ? 1 : 0) +
    (f.onlyWish ? 1 : 0)
  );
}

const SUBTYPES = ['staff', 'item', 'tool', 'event', 'fan'];

export function matchType(card: Card, f: FilterState): boolean {
  const main = f.types.filter((t) => !SUBTYPES.includes(t));
  const subs = f.types.filter((t) => SUBTYPES.includes(t));
  if (main.length || subs.length) {
    const ok =
      (card.type !== undefined && main.includes(card.type)) ||
      (card.type === 'support' && card.subtype !== undefined && subs.includes(card.subtype));
    if (!ok) return false;
  }
  if (f.limited && !card.limited) return false;
  return true;
}

export function matchColors(card: Card, colors: string[]): boolean {
  if (colors.length === 0) return true;
  if (card.type === 'support') return false;
  const have = card.colors ?? [];
  return colors.every((c) => have.includes(c as never));
}

/** 名稱比對用：全形轉半形、去掉所有空白 */
export const normName = (s: string) => s.normalize('NFKC').replace(/\s+/g, '');

/**
 * 所屬團體選單：分部／團體 tag、成員卡名（＋同時搜尋卡片敘述時的提及）。
 * 尚未抓到詳細資料的卡沒有 artist / mentions，改以卡名比對，避免漏卡。
 */
export function matchTalent(card: Card, f: FilterState, talents: Talents): boolean {
  if (!f.branches.length && !f.groups.length && !f.members.length) return true;
  if (f.branches.some((b) => card.branches?.includes(b))) return true;
  if (f.groups.some((g) => card.groups?.includes(g))) return true;
  const cardName = normName(card.name.ja);
  const artist = card.artist ? normName(card.artist) : '';
  if (f.members.some((m) => normName(m) === artist || normName(m) === cardName)) return true;
  if (f.searchText) {
    // 勾選的成員＋勾選的團體／分部底下的所有成員
    const names = new Set(f.members.map(normName));
    for (const g of allGroups(talents)) {
      if (f.groups.includes(g.id) || (g.branch && f.branches.includes(g.branch))) for (const m of g.members) names.add(normName(m.ja));
    }
    const mentions = (card.mentions ?? []).map(normName);
    const text = normName(card.text ?? '');
    for (const n of names) {
      if (!n) continue;
      // 敘述中〈〉提及、敘述文字含名字、卡名含名字（例：常闇トワのブレイクマイク）
      if (mentions.includes(n) || text.includes(n) || cardName.includes(n)) return true;
    }
  }
  return false;
}

export function matchKeyword(card: Card, f: FilterState): boolean {
  const k = f.keyword.trim().toLowerCase();
  if (!k) return true;
  const hay = [card.number, card.name.ja, card.name.en ?? '', card.artist ?? '', ...(f.searchText ? [card.text ?? ''] : [])].join('\n').toLowerCase();
  return k.split(/\s+/).every((w) => hay.includes(w));
}

/** 卡片是否符合篩選（不含「只看缺卡」，那需要收藏資料，由呼叫端判斷） */
export function matchCard(card: Card, f: FilterState, talents: Talents): boolean {
  if (!matchKeyword(card, f)) return false;
  if (!matchTalent(card, f, talents)) return false;
  if (!matchType(card, f)) return false;
  if (f.bloom.length && !(card.bloomLevel && f.bloom.includes(card.bloomLevel))) return false;
  if (!matchColors(card, f.colors)) return false;
  if (f.rarities.length && !card.variants.some((v) => f.rarities.includes(v.rarity))) return false;
  if (f.products.length && !card.variants.some((v) => v.products.some((p) => f.products.includes(p)))) return false;
  if (f.tags.length) {
    const have = new Set((card.tags ?? []).map(normTag));
    if (!f.tags.some((t) => have.has(normTag(t)))) return false;
  }
  return true;
}
