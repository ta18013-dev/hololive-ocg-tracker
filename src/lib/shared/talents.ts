// 純函式：瀏覽器與 scripts 共用
import type { Member, TalentGroup, Talents } from '../types';

/** tag 比對用：去掉開頭 #、全形轉半形（NFKC）、去頭尾空白 */
export const normTag = (t: string) => t.normalize('NFKC').replace(/^#/, '').trim();

export interface GroupNode extends TalentGroup {
  /** 所屬分部 id；topGroups 為 undefined */
  branch?: string;
}

/** 所有團體（分部下的團體＋頂層團體） */
export function allGroups(t: Talents): GroupNode[] {
  return [...t.branches.flatMap((b) => b.groups.map((g) => ({ ...g, branch: b.id }))), ...t.topGroups];
}

/** 由卡片 tag 判斷分部與團體 */
export function classifyTags(t: Talents, tags: string[]): { branches: string[]; groups: string[] } {
  const set = new Set(tags.map(normTag));
  const branches = t.branches.filter((b) => set.has(normTag(b.tag))).map((b) => b.id);
  const groups = allGroups(t)
    .filter((g) => g.tags.some((x) => set.has(normTag(x))))
    .map((g) => g.id);
  return { branches, groups: [...new Set(groups)] };
}

/** 所有成員（同名去重，例：白上フブキ同屬 1期生與ゲーマーズ） */
export function allMembers(t: Talents): Member[] {
  const map = new Map<string, Member>();
  for (const g of allGroups(t)) for (const m of g.members) if (!map.has(m.ja)) map.set(m.ja, m);
  return [...map.values()];
}

/** 看起來像團體、但不在清單中的 tag（建置時提示補登） */
export function looksLikeUnknownGroup(t: Talents, tag: string): boolean {
  const n = normTag(tag);
  if (/^(JP|EN|ID)$/.test(n)) return false;
  if (allGroups(t).some((g) => g.tags.some((x) => normTag(x) === n))) return false;
  return /期生$/.test(n);
}

/** 分部與團體以外的 tag（例：#歌、#シューター）；分部／團體 tag 已在「所屬團體」選單中 */
export function otherTags(t: Talents, tags: string[]): string[] {
  const talentTags = new Set([...t.branches.map((b) => normTag(b.tag)), ...allGroups(t).flatMap((g) => g.tags.map(normTag))]);
  return tags.filter((x) => !talentTags.has(normTag(x)));
}
