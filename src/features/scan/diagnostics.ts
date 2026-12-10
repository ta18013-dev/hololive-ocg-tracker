// 掃描診斷資訊（掃描規劃 4.6）：只記數值與文字，不含影像
export interface Diagnostics {
  device: string;
  camera: string;
  zoom: string;
  mode: 'preview' | 'photo';
  estTextPx: number;
  sharpness: number;
  /** 畫面差異（穩定判斷用） */
  diff: number;
  /** 自動辨識執行次數 */
  autoTries: number;
  lastText: string;
  lastResult: string;
  lastMs: number;
  success: number;
  fail: number;
}
export const emptyDiag = (): Diagnostics => ({
  device: typeof navigator !== 'undefined' ? navigator.userAgent : '',
  camera: '',
  zoom: '',
  mode: 'preview',
  estTextPx: 0,
  sharpness: 0,
  diff: 0,
  autoTries: 0,
  lastText: '',
  lastResult: '',
  lastMs: 0,
  success: 0,
  fail: 0
});
export function diagText(d: Diagnostics): string {
  return [
    `裝置：${d.device}`,
    `相機：${d.camera}　變焦：${d.zoom || '不支援'}`,
    `取像方式：${d.mode === 'photo' ? '全解析度照片' : '預覽畫面'}　估算字高：${d.estTextPx.toFixed(1)} px　清晰度：${d.sharpness.toFixed(1)}　畫面差異：${d.diff.toFixed(1)}`,
    `最近 OCR 文字：${d.lastText || '（無）'}`,
    `最近結果：${d.lastResult || '（無）'}　耗時：${d.lastMs} ms`,
    `成功 ${d.success}／失敗 ${d.fail}　自動辨識 ${d.autoTries} 次`
  ].join('\n');
}
