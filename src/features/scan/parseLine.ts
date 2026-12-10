// 從 OCR 文字找出卡號與稀有度（掃描規劃 4.3）。純函式，可測試。
import type { Card, Variant } from '../../lib/types';

export const RARITIES = ['C', 'U', 'R', 'RR', 'S', 'SR', 'UR', 'SEC', 'OC', 'OSR', 'OUR', 'SY', 'HR', 'P'];

/** 數字位置常見誤認：字母 → 數字 */
const TO_DIGIT: Record<string, string> = { O: '0', D: '0', Q: '0', I: '1', L: '1', '|': '1', T: '7', S: '5', B: '8', Z: '2', G: '6' };
/** 稀有度位置常見誤認：數字 → 字母 */
const TO_LETTER: Record<string, string> = { '0': 'O', '1': 'I', '5': 'S', '8': 'B', '2': 'Z', '6': 'G' };

/** 卡號正規化成比對用的大寫形式 */
export const normNumber = (n: string) => n.toUpperCase().replace(/\s+/g, '');

/** Levenshtein 編輯距離 */
export function editDistance(a: string, b: string): number {
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > 3) return 99;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

export interface NumberIndex {
  /** 大寫卡號 → 卡片 */
  byNumber: Map<string, Card>;
  /** 依前綴分組加速比對 */
  numbers: string[];
}
export function buildNumberIndex(cards: Card[]): NumberIndex {
  const byNumber = new Map(cards.map((c) => [normNumber(c.number), c]));
  return { byNumber, numbers: [...byNumber.keys()] };
}

export interface ParsedLine {
  /** 對到的卡號（原始大小寫，例：hBP09-002）；對不到為 undefined */
  number?: string;
  /** 讀到且屬於該卡號的稀有度 */
  rarity?: string;
  /** 卡號比對的編輯距離 */
  distance?: number;
}

/**
 * 解析一行 OCR 文字：
 *  1. 找出「前綴 - 三位數」形式的候選（容許 -、–、_、= 等誤認與空白）
 *  2. 數字位置做誤認校正，與已知卡號比對，取編輯距離最小且唯一者（≤ maxDistance）
 *  3. 在卡號附近找稀有度（必須是該卡號存在的稀有度）
 */
export function parseLine(text: string, index: NumberIndex, maxDistance = 1): ParsedLine {
  const up = text.toUpperCase().replace(/[–—−ー_=~]/g, '-');
  // 卡號與流水號之間的「-」常被讀成「.」「,」「:」、空白或漏讀（例：hBP0B.059、hBP08 059）
  const re = /([A-Z0-9|]{2,7})\s?[-.,:;·・]?\s?([A-Z0-9|]{3})(?![A-Z0-9|])/g;
  /** 候選卡號 → 最小編輯距離與在文字中的位置 */
  const found = new Map<string, { d: number; at: number; end: number }>();
  const spans: [number, number][] = [];
  const add = (num: string, d: number, at: number, end: number) => {
    const cur = found.get(num);
    if (!cur || d < cur.d) found.set(num, { d, at, end });
  };
  for (const m of up.matchAll(re)) {
    const prefix = m[1];
    const tail = [...m[2]].map((ch) => TO_DIGIT[ch] ?? ch).join('');
    if (!/^\d{3}$/.test(tail)) continue;
    const at = m.index ?? 0;
    const end = at + m[0].length;
    // 前綴：開頭的 H 可能讀錯或漏讀，兩種都試
    const tries = new Set([`${prefix}-${tail}`, prefix.startsWith('H') ? '' : `H${prefix}-${tail}`, `H${prefix.slice(1)}-${tail}`].filter(Boolean));
    let hit = false;
    for (const cand of tries) {
      // 前綴的數字部分（例：BP0B 的 0B → 08）也做誤認校正
      const fixed = cand.replace(/^([A-Z]+)([A-Z0-9|]*)-/, (_, a: string, b: string) => a + [...b].map((ch) => TO_DIGIT[ch] ?? ch).join('') + '-');
      for (const c of new Set([cand, fixed])) {
        // 完全相符時也列出相差 1 字的卡號，讓稀有度有機會更正（例：059 讀成 053）
        for (const k of index.numbers) {
          const d = editDistance(c, k);
          if (d <= maxDistance) {
            add(k, d, at, end);
            hit = true;
          }
        }
      }
    }
    if (hit) spans.push([at, end]);
  }
  if (!found.size) return {};

  // 文字中卡號以外、校正後屬於已知稀有度的片段
  const tokens: { tok: string; at: number; len: number }[] = [];
  for (const m of up.matchAll(/(?<![A-Z0-9])[A-Z0-9]{1,3}(?![A-Z0-9])/g)) {
    const at = m.index ?? 0;
    if (spans.some(([s, e]) => at >= s && at < e)) continue;
    const tok = [...m[0]].map((ch) => TO_LETTER[ch] ?? ch).join('');
    if (RARITIES.includes(tok)) tokens.push({ tok, at, len: m[0].length });
  }
  const rarityFor = (num: string, pos: { at: number; end: number }) => {
    const have = new Set(index.byNumber.get(num)!.variants.map((v) => v.rarity));
    let r: string | undefined;
    let gap = Infinity;
    for (const t of tokens) {
      if (!have.has(t.tok)) continue;
      const g = t.at < pos.at ? pos.at - (t.at + t.len) : t.at - pos.end;
      if (g < gap) {
        gap = g;
        r = t.tok;
      }
    }
    return r;
  };

  // 選擇：讀到的稀有度屬於該卡者可抵 1 個字的差異（例：讀成 hBP08-053 但稀有度 RR 只屬於 hBP08-059 → 選 059）
  const scored = [...found].map(([num, pos]) => {
    const rarity = rarityFor(num, pos);
    return { num, d: pos.d, rarity, score: pos.d - (rarity ? 1 : 0) };
  });
  // 同分時：有稀有度佐證者優先，其次字差較少者
  const key = (x: (typeof scored)[number]) => [x.score, x.rarity ? 0 : 1, x.d];
  scored.sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    return ka[0] - kb[0] || ka[1] - kb[1] || ka[2] - kb[2];
  });
  const best = scored[0];
  const second = scored[1];
  if (second && key(second).every((v, i) => v === key(best)[i])) return {}; // 無法區分
  const card = index.byNumber.get(best.num)!;
  return { number: card.number, distance: best.d, ...(best.rarity ? { rarity: best.rarity } : {}) };
}

/**
 * 候選版本（掃描規劃 4.0 下緣模式）：稀有度相符的版本；讀不到稀有度時為全部版本。
 * 排序：無尾碼（第一版）優先，再依官方 ID。
 */
export function candidates(card: Card, rarity?: string): Variant[] {
  const pool = rarity ? card.variants.filter((v) => v.rarity === rarity) : card.variants;
  return [...(pool.length ? pool : card.variants)].sort(
    (a, b) => (a.suffix ? 1 : 0) - (b.suffix ? 1 : 0) || Number(a.officialId ?? 1e9) - Number(b.officialId ?? 1e9) || a.id.localeCompare(b.id)
  );
}
