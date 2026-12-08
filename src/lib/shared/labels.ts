// 顯示文字規則（規劃 10.1.2）：日文 (英文)；只有英文或兩者相同 → 英文；只有日文 → 日文
import type { Label } from '../types';

export function dual(l: Label | undefined, fallback = ''): string {
  if (!l) return fallback;
  const ja = l.ja?.trim();
  const en = l.en?.trim();
  if (ja && en && ja !== en) return `${ja} (${en})`;
  return en || ja || fallback;
}
