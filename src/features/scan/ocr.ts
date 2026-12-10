// OCR：tesseract.js（自行存放於 /ocr/，不依賴外部網站），只辨識卡片最下緣那一行（掃描規劃 4.3）
import type { Worker } from 'tesseract.js';
import { normalizeForOcr, toGray, type Rect } from './frame';

let workerPromise: Promise<Worker> | null = null;

/** 第一次使用時才載入 OCR 引擎（約 7 MB，之後由 Service Worker 快取） */
export function getOcr(onProgress?: (p: number) => void): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker, OEM, PSM } = await import('tesseract.js');
      const base = new URL(import.meta.env.BASE_URL + 'ocr/', location.href).href;
      const worker = await createWorker('eng', OEM.LSTM_ONLY, {
        workerPath: base + 'worker.min.js',
        corePath: base,
        langPath: base + 'lang',
        gzip: true,
        cacheMethod: 'none',
        logger: (m: { status: string; progress: number }) => {
          if (m.status.includes('loading')) onProgress?.(m.progress);
        }
      });
      await worker.setParameters({
        // 稀疏文字模式（v0.6.5）：框內除了卡號那一行還有卡圖與邊框，單行模式會整行讀不到
        tessedit_pageseg_mode: PSM.SPARSE_TEXT,
        tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-:. ',
        preserve_interword_spaces: '1'
      });
      return worker;
    })().catch((e) => {
      workerPromise = null;
      throw e;
    });
  }
  return workerPromise;
}

/**
 * 從來源影像裁出矩形、放大到 OCR 適合的文字高度、灰階＋對比正規化，回傳畫布。
 * textPx：估算的原始文字高度，用來決定放大倍率。
 */
export function prepareStrip(src: CanvasImageSource, r: Rect, textPx: number, targetTextPx: number): HTMLCanvasElement {
  // 可放大也可縮小：字太大時縮小反而較準（實機 69 px → 約 48 px）
  const scale = Math.min(4, Math.max(0.3, targetTextPx / Math.max(1, textPx)));
  const w = Math.max(1, Math.round(r.w * scale));
  const h = Math.max(1, Math.round(r.h * scale));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, w, h);
  const img = ctx.getImageData(0, 0, w, h);
  const g = normalizeForOcr(toGray(img.data, w, h));
  for (let i = 0, j = 0; j < g.length; i += 4, j++) img.data[i] = img.data[i + 1] = img.data[i + 2] = g[j];
  ctx.putImageData(img, 0, 0);
  return c;
}

export async function recognizeLine(canvas: HTMLCanvasElement): Promise<string> {
  const worker = await getOcr();
  const { data } = await worker.recognize(canvas);
  return data.text.replace(/\s+/g, ' ').trim();
}
