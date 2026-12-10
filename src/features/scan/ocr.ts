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
 * 前處理方式（v0.6.7，以實機失敗影像離線測試選出；各自讀得到不同的卡，自動擷取輪流使用）：
 * - gray：灰階＋對比拉伸（不反白：卡號一律是黑字）
 * - max：取 RGB 最大值（藍、紅等彩色背景變亮，黑字更突出）＋對比拉伸
 * - sharp：gray 縮放後再銳化
 */
export type Prep = 'gray' | 'max' | 'sharp';

/**
 * 從來源影像裁出矩形、縮放到 OCR 適合的文字高度、前處理，回傳畫布。
 * textPx：估算的原始文字高度，用來決定縮放倍率。
 */
export function prepareStrip(src: CanvasImageSource, r: Rect, textPx: number, targetTextPx: number, prep: Prep = 'gray'): HTMLCanvasElement {
  // 可放大也可縮小：字太大時縮小反而較準（實機 69 px → 約 44 px）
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
  let g: Uint8Array = prep === 'max' ? maxChannel(img.data, w, h) : toGray(img.data, w, h);
  g = normalizeForOcr(g, false);
  if (prep === 'sharp') g = sharpen(g, w, h);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) img.data[i] = img.data[i + 1] = img.data[i + 2] = g[j];
  ctx.putImageData(img, 0, 0);
  return c;
}

function maxChannel(d: Uint8ClampedArray, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let i = 0, j = 0; j < out.length; i += 4, j++) out[j] = Math.max(d[i], d[i + 1], d[i + 2]);
  return out;
}

/** 反銳化遮罩：原圖 + 1.2 ×（原圖 − 5×5 平均） */
function sharpen(g: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(g.length);
  const R = 2;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0, n = 0;
      for (let dy = -R; dy <= R; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -R; dx <= R; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          s += g[yy * w + xx];
          n++;
        }
      }
      const v = g[y * w + x];
      out[y * w + x] = Math.max(0, Math.min(255, Math.round(v + 1.2 * (v - s / n))));
    }
  return out;
}

export async function recognizeLine(canvas: HTMLCanvasElement): Promise<string> {
  const worker = await getOcr();
  const { data } = await worker.recognize(canvas);
  return data.text.replace(/\s+/g, ' ').trim();
}
