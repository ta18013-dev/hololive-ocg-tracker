// 畫面分析的純函式：灰階、縮圖差異、清晰度、對位框座標換算（掃描規劃 4.1、4.2）
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** RGBA → 灰階（0–255） */
export function toGray(data: Uint8ClampedArray, w: number, h: number): Uint8Array {
  const g = new Uint8Array(w * h);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000;
  return g;
}

/** 兩張同尺寸灰階縮圖的平均絕對差異 */
/** 灰階影像縮小（區塊平均），用於穩定判斷：輕微晃動在縮圖上幾乎不造成差異 */
export function downsample(g: Uint8Array, w: number, h: number, tw: number): { g: Uint8Array; w: number; h: number } {
  const f = Math.max(1, Math.floor(w / tw));
  const ow = Math.max(1, Math.floor(w / f));
  const oh = Math.max(1, Math.floor(h / f));
  const out = new Uint8Array(ow * oh);
  for (let y = 0; y < oh; y++)
    for (let x = 0; x < ow; x++) {
      let s = 0;
      for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) s += g[(y * f + dy) * w + x * f + dx];
      out[y * ow + x] = Math.round(s / (f * f));
    }
  return { g: out, w: ow, h: oh };
}

export function meanDiff(a: Uint8Array, b: Uint8Array): number {
  if (a.length !== b.length || a.length === 0) return 255;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / a.length;
}

/** 清晰度：水平與垂直相鄰像素差的平均（文字越清楚越高） */
export function sharpness(g: Uint8Array, w: number, h: number): number {
  let s = 0, n = 0;
  for (let y = 0; y < h - 1; y++)
    for (let x = 0; x < w - 1; x++) {
      const i = y * w + x;
      s += Math.abs(g[i] - g[i + 1]) + Math.abs(g[i] - g[i + w]);
      n += 2;
    }
  return n ? s / n : 0;
}

/**
 * 畫面上的對位框（相對於預覽元素的比例座標）換算到影像像素座標。
 * 預覽使用 object-fit: cover：影像等比放大填滿預覽，超出部分裁掉。
 */
export function viewRectToImage(view: Rect, viewW: number, viewH: number, imgW: number, imgH: number): Rect {
  const scale = Math.max(viewW / imgW, viewH / imgH);
  const offX = (imgW * scale - viewW) / 2;
  const offY = (imgH * scale - viewH) / 2;
  return {
    x: (view.x * viewW + offX) / scale,
    y: (view.y * viewH + offY) / scale,
    w: (view.w * viewW) / scale,
    h: (view.h * viewH) / scale
  };
}

/**
 * 影片畫面的矩形換算到全解析度照片：照片視角通常與影片相同或更寬（例：照片 4:3、影片 16:9），
 * 假設影片為照片的置中裁切。
 */
export function videoRectToPhoto(r: Rect, vidW: number, vidH: number, phW: number, phH: number): Rect {
  // 影片長寬比對應到照片上的置中區域
  const vAspect = vidW / vidH;
  let cw = phW;
  let ch = phW / vAspect;
  if (ch > phH) {
    ch = phH;
    cw = phH * vAspect;
  }
  const s = cw / vidW;
  return { x: (phW - cw) / 2 + r.x * s, y: (phH - ch) / 2 + r.y * s, w: r.w * s, h: r.h * s };
}

/** 對比拉伸（2%–98% 分位）並在背景偏暗時反相，讓文字成為白底黑字 */
export function normalizeForOcr(g: Uint8Array, invertDark = true): Uint8Array {
  const hist = new Array(256).fill(0);
  for (const v of g) hist[v]++;
  const lo = percentile(hist, g.length, 0.02);
  const hi = percentile(hist, g.length, 0.98);
  const span = Math.max(1, hi - lo);
  const out = new Uint8Array(g.length);
  let sum = 0;
  for (let i = 0; i < g.length; i++) {
    const v = Math.max(0, Math.min(255, ((g[i] - lo) * 255) / span));
    out[i] = v;
    sum += v;
  }
  if (invertDark && sum / g.length < 128) for (let i = 0; i < out.length; i++) out[i] = 255 - out[i];
  return out;
}
function percentile(hist: number[], total: number, p: number): number {
  let acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= total * p) return v;
  }
  return 255;
}
