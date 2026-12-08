import type { PriceEntry, Settings } from './types';

export const yen = (n: number) => '¥' + n.toLocaleString('ja-JP');
export const ntd = (n: number) => 'NT$' + n.toLocaleString('zh-TW');

/** 日幣 ÷ N 的快速概算（N 通常 4～7），四捨五入為整數 */
export const jpyDivided = (jpy: number, n: number) => Math.round(jpy / n);
/** 日幣 × 匯率 → 台幣，四捨五入為整數 */
export const jpyToTwd = (jpy: number, rate: number) => Math.round(jpy * rate);

export function effectiveRate(s: Settings, snapshotRate: number | undefined): number | null {
  if (s.fxMode === 'manual') return s.manualRate > 0 ? s.manualRate : null;
  return snapshotRate && snapshotRate > 0 ? snapshotRate : null;
}

export function daysSince(iso: string, now = Date.now()): number {
  return Math.floor((now - new Date(iso).getTime()) / 86_400_000);
}
export const fmtDate = (iso: string) => iso.slice(0, 10);
export const isStale = (iso: string, staleDays: number) => daysSince(iso) > staleDays;

/** 依「價格顯示方式」把日幣價格轉成畫面文字（規劃 10.2：三種擇一） */
export function formatJpy(jpy: number, s: Settings, rate: number | null): string {
  if (s.priceMode === 'divided') return `≈ ${ntd(jpyDivided(jpy, s.divisor))}`;
  if (s.priceMode === 'twd') return rate ? `≈ ${ntd(jpyToTwd(jpy, rate))}` : `${yen(jpy)}（缺匯率）`;
  return yen(jpy);
}
export const priceModeLabel = (s: Settings) => (s.priceMode === 'jpy' ? '日幣' : s.priceMode === 'divided' ? `日幣 ÷ ${s.divisor}` : '台幣（匯率）');

/** 估值用：把一筆價格換成台幣（無價格回傳 null） */
export function entryToTwd(e: PriceEntry, rate: number | null): number | null {
  if (e.price == null) return null;
  if (e.currency === 'TWD') return e.price;
  return rate ? jpyToTwd(e.price, rate) : null;
}

// 搜尋連結範本：格式尚未逐一實測，若失效請修改這裡
export const searchLinks = (number: string) => ({
  yuyutei: `https://yuyu-tei.jp/sell/hocg/s/search?search_word=${encodeURIComponent(number)}`,
  ruten: `https://www.ruten.com.tw/find/?q=${encodeURIComponent(number)}`
});

export const shopLabel: Record<string, string> = {
  'yuyu-tei': '遊々亭',
  'ruten-yinanliao': '牌塔'
};
