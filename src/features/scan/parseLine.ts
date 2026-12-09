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
  const re = /([A-Z0-9|]{2,7})\s?-\s?([A-Z0-9|]{3})/g;
  let best: { num: string; d: number; at: number; end: number; tie: boolean } | null = null;
  for (const m of up.matchAll(re)) {
    const prefix = m[1];
    const tail = [...m[2]].map((ch) => TO_DIGIT[ch] ?? ch).join('');
    if (!/^\d{3}$/.test(tail)) continue;
    // 前綴：開頭的 H 可能讀錯或漏讀，兩種都試
    const tries = new Set([`${prefix}-${tail}`, prefix.startsWith('H') ? '' : `H${prefix}-${tail}`, `H${prefix.slice(1)}-${tail}`].filter(Boolean));
    for (const cand of tries) {
      // 前綴的數字部分（例：BP09 的 09）也做誤認校正
      const fixed = cand.replace(/^([A-Z]+)([A-Z0-9|]*)-/, (_, a: string, b: string) => a + [...b].map((ch) => TO_DIGIT[ch] ?? ch).join('') + '-');
      for (const c of new Set([cand, fixed])) {
        if (index.byNumber.has(c)) {
          if (!best || best.d > 0) best = { num: c, d: 0, at: m.index ?? 0, end: (m.index ?? 0) + m[0].length, tie: false };
          continue;
        }
        for (const k of index.numbers) {
          const d = editDistance(c, k);
          if (d > maxDistance) continue;
          if (!best || d < best.d) best = { num: k, d, at: m.index ?? 0, end: (m.index ?? 0) + m[0].length, tie: false };
          else if (d === best.d && k !== best.num) best.tie = true;
        }
      }
    }
  }
  if (!best || best.tie) return {};
  const card = index.byNumber.get(best.num)!;
  const have = new Set(card.variants.map((v) => v.rarity));
  // 稀有度：卡號以外的英數字片段，校正後在已知清單且屬於該卡；取最靠近卡號者
  let rarity: string | undefined;
  let bestGap = Infinity;
  for (const m of up.matchAll(/(?<![A-Z0-9])[A-Z0-9]{1,3}(?![A-Z0-9])/g)) {
    const at = m.index ?? 0;
    if (at >= best.at && at < best.end) continue;
    const tok = [...m[0]].map((ch) => TO_LETTER[ch] ?? ch).join('');
    if (!RARITIES.includes(tok) || !have.has(tok)) continue;
    const gap = at < best.at ? best.at - (at + m[0].length) : at - best.end;
    if (gap < bestGap) {
      bestGap = gap;
      rarity = tok;
    }
  }
  return { number: card.number, distance: best.d, ...(rarity ? { rarity } : {}) };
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
