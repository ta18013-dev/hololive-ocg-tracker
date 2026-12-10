// 從 OCR 文字找出卡號與稀有度（掃描規劃 4.3）。純函式，可測試。
import type { Card, Variant } from '../../lib/types';

export const RARITIES = ['C', 'U', 'R', 'RR', 'S', 'SR', 'UR', 'SEC', 'OC', 'OSR', 'OUR', 'SY', 'HR', 'P'];

/** 數字位置常見誤認：字母 → 數字 */
// Z（2 或 7）、T（1 或 7）不直接換成數字，交給 editDistance 的相近字元處理，避免偏向其中一個
// S 也可能是 5 或 8（實機：hBP08 讀成 hBPOS）
const TO_DIGIT: Record<string, string> = { O: '0', D: '0', Q: '0', I: '1', L: '1', '|': '1', B: '8', G: '6' };
/** 稀有度位置常見誤認：數字 → 字母 */
const TO_LETTER: Record<string, string> = { '0': 'O', '1': 'I', '5': 'S', '8': 'B', '2': 'Z', '6': 'G' };

/** 卡號正規化成比對用的大寫形式 */
export const normNumber = (n: string) => n.toUpperCase().replace(/\s+/g, '');

/** Levenshtein 編輯距離 */
/** 外形相近、OCR 常互相誤認的字元：互換只算半個字的差異（v0.6.3） */
const CONFUSABLE = ['0ODQU', '1ILJ|T', '2Z7', '8BS3', '5S', '6G', 'PR', 'EF', 'CG', 'MN', 'HN'];
const confusable = (x: string, y: string) => CONFUSABLE.some((g) => g.includes(x) && g.includes(y));
const subCost = (x: string, y: string) => (x === y ? 0 : confusable(x, y) ? 0.5 : 1);

export function editDistance(a: string, b: string): number {
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > 3) return 99;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    // 讀值 a 多出的字元若與相鄰字元相同或外形相近（OCR 重複讀到同一個字，例：hBP0O4），只算半個字
    const stutter = (i > 1 && (a[i - 1] === a[i - 2] || confusable(a[i - 1], a[i - 2]))) || (i < m && (a[i - 1] === a[i] || confusable(a[i - 1], a[i])));
    const del = stutter ? 0.5 : 1;
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + del, cur[j - 1] + 1, prev[j - 1] + subCost(a[i - 1], b[j - 1]));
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
  /** 無法唯一決定時的候選卡號（例：Z 可能是 2 或 7），供手動擷取的浮窗選擇 */
  alternates?: string[];
  /** 已決定卡號時，其他相差不到 1 字的卡號（浮窗中可一鍵改選；實機曾把 090 讀成 080） */
  nearby?: string[];
}

/**
 * 解析一行 OCR 文字：
 *  1. 找出「前綴 - 三位數」形式的候選（容許 -、–、_、= 等誤認與空白）
 *  2. 數字位置做誤認校正，與已知卡號比對，取編輯距離最小且唯一者（≤ maxDistance）
 *  3. 在卡號附近找稀有度（必須是該卡號存在的稀有度）
 */
/**
 * 解析 OCR 文字。先照原文解析；讀不到時把英數字之間的空白去掉再試一次
 * （實機：hEBO 1-024、hBP 04-072、hBRO7:0 90、h BR0O4-072）。
 */
export function parseLine(text: string, index: NumberIndex, maxDistance = 1): ParsedLine {
  const first = parseOnce(text, index, maxDistance);
  if (first.number || first.alternates) return first;
  const squashed = text.replace(/(?<=[A-Za-z0-9|])\s+(?=[A-Za-z0-9|])/g, '');
  return squashed === text ? first : parseOnce(squashed, index, maxDistance);
}

function parseOnce(text: string, index: NumberIndex, maxDistance: number): ParsedLine {
  const up = text.toUpperCase().replace(/[–—−ー_=~]/g, '-');
  // 卡號與流水號之間的「-」常被讀成「.」「,」「:」、空白或漏讀（例：hBP0B.059、hBP08 059）
  // 流水號後面可能多黏一個雜訊字元（實機：hEBO1:0247），不要求流水號後面斷開；分隔符可能連續兩個（:-）
  const re = /([A-Z0-9|]{2,7})\s?[-.,:;·・IL|]{0,2}\s?([A-Z0-9|]{3})/g;
  /** 候選卡號 → 最小編輯距離與在文字中的位置 */
  const found = new Map<string, { d: number; at: number; end: number }>();
  const spans: [number, number][] = [];
  const add = (num: string, d: number, at: number, end: number) => {
    const cur = found.get(num);
    if (!cur || d < cur.d) found.set(num, { d, at, end });
  };
  // 允許重疊比對：每個起點都試一次（例：「RR HBP09-036」中「RR HBP」不成立時，仍要從 HBP09 開始再試）
  const matches: RegExpExecArray[] = [];
  for (let i = 0; i < up.length; ) {
    re.lastIndex = i;
    const m = re.exec(up);
    if (!m) break;
    matches.push(m);
    i = m.index + 1;
  }
  for (const m of matches) {
    const prefix = m[1];
    const tail = [...m[2]].map((ch) => TO_DIGIT[ch] ?? ch).join('');
    // 流水號：數字，或外形像數字但無法確定的 S、Z、T（交給 editDistance 判斷）
    if (!/^[0-9SZT]{3}$/.test(tail)) continue;
    const at = m.index ?? 0;
    const end = at + m[0].length;
    // 前綴：開頭的 H 可能讀錯或漏讀，兩種都試
    // 系列代碼最後 2 碼是數字（hBP08、hEB01、hY02）：這 2 碼也做誤認校正（例：HEBO1 → HEB01）
    const p2 = prefix.length >= 4 ? prefix.slice(0, -2) + [...prefix.slice(-2)].map((ch) => TO_DIGIT[ch] ?? ch).join('') : prefix;
    // 前綴前面可能黏著稀有度或雜訊（實機：RRHBR07）：也從最後一個 H 開始試
    const fromH = (px: string) => (px.lastIndexOf('H') > 0 ? px.slice(px.lastIndexOf('H')) : '');
    const tries = new Set(
      [p2, prefix, fromH(p2), fromH(prefix)]
        .filter((px) => px.length >= 2)
        .flatMap((px) => [`${px}-${tail}`, px.startsWith('H') ? '' : `H${px}-${tail}`, `H${px.slice(1)}-${tail}`])
        .filter(Boolean)
    );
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

  // 選擇順序（v0.6.2）：
  //  1. 完全相符且有稀有度佐證
  //  2. 相差 1 字、有稀有度佐證，且只有 1 張（例：讀成 053 但 RR 只屬於 059 → 059）
  //  3. 完全相符（沒有稀有度佐證）
  //  4. 相差 1 字且只有 1 張
  // 同一組有多張而無法區分時，往下一組找；都不行則視為讀不到
  const scored = [...found].map(([num, pos]) => ({ num, d: pos.d, rarity: rarityFor(num, pos) }));
  // 相差的字數（可為 0.5）取最小者；同組多張時無法區分
  const nearest = (xs: typeof scored) => {
    const min = Math.min(...xs.map((x) => x.d));
    return xs.filter((x) => x.d === min);
  };
  const groups = [
    scored.filter((x) => x.d === 0 && x.rarity),
    nearest(scored.filter((x) => x.d > 0 && x.rarity)),
    scored.filter((x) => x.d === 0),
    nearest(scored.filter((x) => x.d > 0))
  ];
  const best = groups.find((g) => g.length === 1)?.[0];
  if (!best) {
    const amb = groups.find((g) => g.length > 1);
    return amb ? { alternates: amb.map((x) => index.byNumber.get(x.num)!.number).sort().slice(0, 6) } : {};
  }
  const card = index.byNumber.get(best.num)!;
  const nearby = scored
    // 只列只差外形相近字元（半個字）者，避免列出一大串只差 1 個數字的卡號
    .filter((x) => x.num !== best.num && x.d < 1)
    .sort((a, b) => (a.rarity ? 0 : 1) - (b.rarity ? 0 : 1) || a.d - b.d || a.num.localeCompare(b.num))
    .slice(0, 4)
    .map((x) => index.byNumber.get(x.num)!.number);
  return { number: card.number, distance: best.d, ...(best.rarity ? { rarity: best.rarity } : {}), ...(nearby.length ? { nearby } : {}) };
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
