// 與 src/lib/types.ts 的價格型別一致（腳本獨立執行，不從 src 匯入以免依賴瀏覽器環境）
export type SourceStatus = 'ok' | 'partial' | 'failed' | 'manual';
export interface PriceEntry {
  shop: string;
  currency: 'JPY' | 'TWD';
  price: number | null;
  inStock: boolean;
  fetchedAt: string;
  checkedAt?: string;
  url?: string;
}
export interface PriceFile {
  generatedAt: string;
  _sample?: boolean;
  fx: { JPYTWD: number; source: string; fetchedAt: string };
  sources: Record<string, { lastSuccessAt: string | null; lastAttemptAt: string; status: SourceStatus }>;
  prices: Record<string, PriceEntry[]>;
}
/** 單一來源這次的抓取結果 */
export interface ScrapeResult {
  shop: string;
  ok: boolean;
  /** 'manual' 代表人工維護（CSV），狀態顯示為手動 */
  manual?: boolean;
  error?: string;
  items: { variantId: string; currency: 'JPY' | 'TWD'; price: number | null; inStock: boolean; url?: string; fetchedAt?: string }[];
}
