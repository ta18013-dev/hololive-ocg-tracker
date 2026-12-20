// 「更新價格與匯率」按鈕的匯率部分（v0.8.0）：在瀏覽器直接向 ExchangeRate-API 的免金鑰開放端點取得（允許跨網域），立即生效。
// 遊々亭價格改由 Google Sheet 讀回（src/features/sync/yuyuSheet.ts）；不再觸發 GitHub 工作流程、不需要 GitHub 權杖。
import type { PriceFile } from './types';

export const FX_URL = 'https://open.er-api.com/v6/latest/JPY';

export async function fetchLiveFx(): Promise<PriceFile['fx']> {
  const res = await fetch(FX_URL);
  if (!res.ok) throw new Error(`匯率服務回應 ${res.status}`);
  const j = (await res.json()) as { result?: string; rates?: Record<string, number>; time_last_update_utc?: string };
  const r = j.rates?.TWD;
  if (j.result !== 'success' || !r || !(r > 0)) throw new Error('匯率服務沒有提供 TWD');
  return { JPYTWD: Math.round(r * 10000) / 10000, source: 'open.er-api.com', fetchedAt: new Date().toISOString() };
}
