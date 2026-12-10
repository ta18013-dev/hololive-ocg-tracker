// PaddleOCR（PP-OCRv4 行動版：文字偵測＋文字辨識）在瀏覽器中執行（v0.7.0，取代 tesseract）。
// 前後處理以純 JavaScript 實作（不使用 OpenCV）：框內的卡號那一行接近水平，用軸對齊的方框即可。
// 純函式部分不依賴瀏覽器，可在 Node 以 onnxruntime-node 測試（scripts/paddle-bench.ts）。

/** RGBA 影像 */
export interface Raw {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

/** onnxruntime 的最小介面（web 與 node 共用） */
export interface OrtTensorCtor {
  new (type: 'float32', data: Float32Array, dims: number[]): unknown;
}
export interface OrtSession {
  inputNames: readonly string[];
  outputNames: readonly string[];
  run(feeds: Record<string, unknown>): Promise<Record<string, { data: ArrayLike<number>; dims: readonly number[] }>>;
}

export interface PaddleModels {
  det: OrtSession;
  rec: OrtSession;
  /** 字典（ppocr_keys_v1.txt 每行一字，最後補一個空白） */
  dict: string[];
  Tensor: OrtTensorCtor;
}

export const paddleConfig = {
  /** 偵測前把影像縮放到這個寬度上限（像素）：越小越快 */
  detMaxWidth: 960,
  /** 偵測機率門檻 */
  detThreshold: 0.3,
  /** 方框外擴比例（DB 演算法的 unclip ratio） */
  unclipRatio: 1.6,
  /** 方框最小邊長（偵測圖上的像素） */
  minBoxSide: 3,
  /** 辨識輸入高度 */
  recHeight: 48,
  /** 辨識平均信心低於此值的行捨棄 */
  minConfidence: 0.5
};

/** 雙線性縮放 */
export function resizeRaw(src: Raw, w: number, h: number): Raw {
  const out = new Uint8ClampedArray(w * h * 4);
  const sx = src.width / w;
  const sy = src.height / h;
  for (let y = 0; y < h; y++) {
    const fy = Math.max(0, (y + 0.5) * sy - 0.5);
    const y0 = Math.min(src.height - 1, Math.floor(fy));
    const y1 = Math.min(src.height - 1, y0 + 1);
    const wy = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.max(0, (x + 0.5) * sx - 0.5);
      const x0 = Math.min(src.width - 1, Math.floor(fx));
      const x1 = Math.min(src.width - 1, x0 + 1);
      const wx = fx - x0;
      const o = (y * w + x) * 4;
      for (let c = 0; c < 4; c++) {
        const a = src.data[(y0 * src.width + x0) * 4 + c];
        const b = src.data[(y0 * src.width + x1) * 4 + c];
        const d = src.data[(y1 * src.width + x0) * 4 + c];
        const e = src.data[(y1 * src.width + x1) * 4 + c];
        out[o + c] = (a * (1 - wx) + b * wx) * (1 - wy) + (d * (1 - wx) + e * wx) * wy;
      }
    }
  }
  return { data: out, width: w, height: h };
}

/** 裁切（軸對齊） */
export function cropRaw(src: Raw, x: number, y: number, w: number, h: number): Raw {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let r = 0; r < h; r++) {
    const s = ((y + r) * src.width + x) * 4;
    out.set(src.data.subarray(s, s + w * 4), r * w * 4);
  }
  return { data: out, width: w, height: h };
}

/** RGBA → 模型輸入（通道順序 B、G、R，值 0–1；與 PaddleOCR 的 ONNX 移植一致） */
function toTensorData(img: Raw): Float32Array {
  const n = img.width * img.height;
  const out = new Float32Array(3 * n);
  for (let i = 0, j = 0; j < n; i += 4, j++) {
    out[j] = img.data[i + 2] / 255;
    out[n + j] = img.data[i + 1] / 255;
    out[2 * n + j] = img.data[i] / 255;
  }
  return out;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 由偵測機率圖找出文字方框（連通區塊 → 外擴 → 換算回原圖座標） */
export function boxesFromProb(prob: ArrayLike<number>, pw: number, ph: number, scaleX: number, scaleY: number, srcW: number, srcH: number): Box[] {
  const cfg = paddleConfig;
  const mask = new Uint8Array(pw * ph);
  for (let i = 0; i < mask.length; i++) mask[i] = prob[i] > cfg.detThreshold ? 1 : 0;
  const seen = new Uint8Array(pw * ph);
  const boxes: Box[] = [];
  const stack: number[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue;
    let minX = pw, minY = ph, maxX = 0, maxY = 0, area = 0;
    stack.push(start);
    seen[start] = 1;
    while (stack.length) {
      const p = stack.pop()!;
      const x = p % pw;
      const y = (p - x) / pw;
      area++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      const nb = [x > 0 ? p - 1 : -1, x < pw - 1 ? p + 1 : -1, y > 0 ? p - pw : -1, y < ph - 1 ? p + pw : -1];
      for (const q of nb) if (q >= 0 && mask[q] && !seen[q]) {
        seen[q] = 1;
        stack.push(q);
      }
    }
    const w = maxX - minX + 1;
    const h = maxY - minY + 1;
    if (Math.min(w, h) < cfg.minBoxSide || area < 10) continue;
    // DB 的 unclip：外擴距離＝面積 × 比例 ÷ 周長
    const d = (w * h * cfg.unclipRatio) / (2 * (w + h));
    const x0 = Math.max(0, Math.floor((minX - d) * scaleX));
    const y0 = Math.max(0, Math.floor((minY - d) * scaleY));
    const x1 = Math.min(srcW, Math.ceil((maxX + 1 + d) * scaleX));
    const y1 = Math.min(srcH, Math.ceil((maxY + 1 + d) * scaleY));
    if (x1 - x0 > 3 && y1 - y0 > 3) boxes.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
  }
  // 由上到下、由左到右
  return boxes.sort((a, b) => Math.abs(a.y - b.y) > Math.min(a.h, b.h) / 2 ? a.y - b.y : a.x - b.x);
}

/** CTC 解碼（去掉空白與連續重複） */
export function ctcDecode(data: ArrayLike<number>, steps: number, classes: number, dict: string[]): { text: string; conf: number } {
  let text = '';
  let sum = 0;
  let n = 0;
  let prev = -1;
  for (let t = 0; t < steps; t++) {
    let best = 0;
    let bestP = -Infinity;
    const o = t * classes;
    for (let c = 0; c < classes; c++) {
      const v = data[o + c];
      if (v > bestP) {
        bestP = v;
        best = c;
      }
    }
    if (best !== 0 && best !== prev) {
      text += dict[best - 1] ?? '';
      sum += bestP;
      n++;
    }
    prev = best;
  }
  return { text, conf: n ? sum / n : 0 };
}

export interface PaddleResult {
  text: string;
  lines: { text: string; conf: number; box: Box }[];
  detMs: number;
  recMs: number;
}

/** 讀出影像中的文字（各行以空白連接） */
export async function paddleRead(img: Raw, m: PaddleModels): Promise<PaddleResult> {
  const cfg = paddleConfig;
  const t0 = Date.now();
  // 偵測：寬度上限、長寬為 32 的倍數
  const r = Math.min(1, cfg.detMaxWidth / img.width);
  const dw = Math.max(32, Math.ceil((img.width * r) / 32) * 32);
  const dh = Math.max(32, Math.ceil((img.height * r) / 32) * 32);
  const detIn = resizeRaw(img, dw, dh);
  const detOut = await m.det.run({ [m.det.inputNames[0]]: new m.Tensor('float32', toTensorData(detIn), [1, 3, dh, dw]) });
  const prob = detOut[m.det.outputNames[0]];
  const ph = prob.dims[2];
  const pw = prob.dims[3];
  const boxes = boxesFromProb(prob.data, pw, ph, img.width / pw, img.height / ph, img.width, img.height);
  const t1 = Date.now();
  const lines: PaddleResult['lines'] = [];
  for (const b of boxes) {
    const crop = cropRaw(img, b.x, b.y, b.w, b.h);
    const rw = Math.max(8, Math.round((b.w * cfg.recHeight) / b.h));
    const recIn = resizeRaw(crop, rw, cfg.recHeight);
    const out = await m.rec.run({ [m.rec.inputNames[0]]: new m.Tensor('float32', toTensorData(recIn), [1, 3, cfg.recHeight, rw]) });
    const o = out[m.rec.outputNames[0]];
    const { text, conf } = ctcDecode(o.data, o.dims[1], o.dims[2], m.dict);
    if (text && conf >= cfg.minConfidence) lines.push({ text, conf, box: b });
  }
  return { text: lines.map((l) => l.text).join(' '), lines, detMs: t1 - t0, recMs: Date.now() - t1 };
}
