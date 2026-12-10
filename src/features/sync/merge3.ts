// 三方比對（規劃 13.4）：以「上次同步內容」為基準，比較裝置與 Sheet。純函式，可測試。
export interface Pair {
  owned: number;
  /** null＝使用稀有度預設 */
  target: number | null;
  /** 想要標記（規劃 14.4） */
  wish: boolean;
}
export const EMPTY: Pair = { owned: 0, target: null, wish: false };
export const isEmpty = (p: Pair) => p.owned === 0 && p.target === null && !p.wish;
export const samePair = (a: Pair, b: Pair) => a.owned === b.owned && a.target === b.target && a.wish === b.wish;

export type Field = 'owned' | 'target' | 'wish';
const FIELDS: Field[] = ['owned', 'target', 'wish'];
export interface Conflict {
  id: string;
  fields: Field[];
  local: Pair;
  remote: Pair;
  /** 合併後（非衝突欄位已決定），衝突欄位暫用 local */
  partial: Pair;
}
export interface MergeResult {
  /** 沒有衝突的版本的合併結果 */
  merged: Map<string, Pair>;
  conflicts: Conflict[];
}

function pick<T>(b: T, l: T, r: T): { value: T; conflict: boolean } {
  if (l === r) return { value: l, conflict: false };
  if (l === b) return { value: r, conflict: false };
  if (r === b) return { value: l, conflict: false };
  return { value: l, conflict: true };
}

/** base 沒有的版本視為「持有 0、目標空白」：第一次同步時，只有一邊有資料的版本會直接採用該邊。 */
export function threeWayMerge(base: Map<string, Pair>, local: Map<string, Pair>, remote: Map<string, Pair>): MergeResult {
  const ids = new Set([...base.keys(), ...local.keys(), ...remote.keys()]);
  const merged = new Map<string, Pair>();
  const conflicts: Conflict[] = [];
  for (const id of ids) {
    const b = base.get(id) ?? EMPTY;
    const l = local.get(id) ?? EMPTY;
    const r = remote.get(id) ?? EMPTY;
    const partial = { ...EMPTY };
    const fields: Field[] = [];
    for (const f of FIELDS) {
      const x = pick<Pair[Field]>(b[f], l[f], r[f]);
      (partial as Record<Field, Pair[Field]>)[f] = x.value;
      if (x.conflict) fields.push(f);
    }
    if (fields.length) conflicts.push({ id, fields, local: l, remote: r, partial });
    else merged.set(id, partial);
  }
  conflicts.sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
  return { merged, conflicts };
}

/** 套用使用者對衝突的選擇（每個版本選裝置或 Sheet，只影響衝突欄位） */
export function resolve(result: MergeResult, choice: (c: Conflict) => 'local' | 'remote'): Map<string, Pair> {
  const out = new Map(result.merged);
  for (const c of result.conflicts) {
    const src = choice(c) === 'local' ? c.local : c.remote;
    const p = { ...c.partial };
    for (const f of c.fields) (p as Record<Field, Pair[Field]>)[f] = src[f];
    out.set(c.id, p);
  }
  return out;
}

/** 衝突的預設選擇：持有數較大的一邊；持有相同時，目標有設定（或較大）的一邊 */
export function defaultChoice(c: Conflict): 'local' | 'remote' {
  if (c.fields.includes('owned') && c.remote.owned > c.local.owned) return 'remote';
  if (!c.fields.includes('owned') && c.fields.includes('target') && (c.remote.target ?? -1) > (c.local.target ?? -1)) return 'remote';
  if (c.fields.length === 1 && c.fields[0] === 'wish' && c.remote.wish) return 'remote';
  return 'local';
}

export interface ChangeCount {
  added: number;
  modified: number;
  cleared: number;
}
/** before → after 的變更筆數（新增／修改／歸零） */
export function countChanges(before: Map<string, Pair>, after: Map<string, Pair>): ChangeCount {
  const c = { added: 0, modified: 0, cleared: 0 };
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const a = before.get(id) ?? EMPTY;
    const z = after.get(id) ?? EMPTY;
    if (samePair(a, z)) continue;
    if (isEmpty(a)) c.added++;
    else if (isEmpty(z)) c.cleared++;
    else c.modified++;
  }
  return c;
}
