// 鏡頭讀卡的可調參數（掃描規劃 4.1、4.6）。依實際使用的診斷資料調整這裡即可，不需改流程。
export const scanConfig = {
  /** 偵測間隔（毫秒） */
  intervalMs: 300,
  /** 對位框：寬度占畫面寬度比例、高寬比（高 / 寬）。框內放卡片最下緣那一行 */
  stripWidthRatio: 0.9,
  stripAspect: 0.16,
  /** 框內文字高度約占框高的比例（用於估算文字像素大小） */
  stripTextRatio: 0.3,
  /** 估算文字高度低於此值（像素）時改用全解析度拍照（支援時） */
  minTextPx: 20,
  /** 自動擷取輪流使用的組合（字高 px＋前處理）；依實機失敗影像離線測試，4 種合計讀得到的卡最多 */
  autoPasses: [
    { px: 44, prep: 'gray' },
    { px: 44, prep: 'max' },
    { px: 38, prep: 'gray' },
    { px: 44, prep: 'sharp' }
  ] as { px: number; prep: 'gray' | 'max' | 'sharp' }[],
  /** 支援變焦時的預設倍率 */
  defaultZoom: 2,
  /** 畫面穩定判斷：縮圖平均差異低於此值視為不動（0–255） */
  stableDiff: 10,
  /** 穩定判斷用的縮圖寬度（像素）：越小越能容忍手持的輕微晃動 */
  stableThumbW: 64,
  /** 畫面一直判定為不穩定時，最多隔這麼久（毫秒）仍強制辨識一次（清晰度夠時） */
  forceAfterMs: 1200,
  /** 連續幾次穩定才辨識 */
  stableFrames: 2,
  /** 清晰度門檻（平均梯度，0–255）；低於此值視為模糊 */
  minSharpness: 6,
  /** 自動擷取：連續幾次辨識結果相同才算成功（降低卡套反光誤讀） */
  agreeCount: 2,
  /** 卡號完全相符且稀有度屬於該卡時，一次就跳出浮窗（仍需按確認才寫入） */
  acceptConfidentAtOnce: true,
  /** 確認後判斷「卡片已移開」：連續幾次讀不到卡號（讀到別的卡號則立即接受） */
  releaseAfterNoRead: 2,
  /** 連續幾次穩定但讀不到卡號後，自動升級為全解析度拍照 */
  escalateAfterFailures: 3,
  /** 預覽畫面估算字高低於此值（像素）才會升級為拍照；字夠大時讀不到通常不是解析度問題 */
  escalateBelowTextPx: 30,
  /** 讀不到卡號多久後顯示提示（毫秒） */
  hintAfterMs: 5000,
  /** 卡號比對容許的編輯距離 */
  maxEditDistance: 1
};
export type ScanConfig = typeof scanConfig;
