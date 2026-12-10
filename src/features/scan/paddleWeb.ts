// 在瀏覽器載入 PaddleOCR（ONNX Runtime Web，wasm）。第一次使用時下載模型（約 27 MB），之後由 Service Worker 快取。
import { paddleRead, type PaddleModels, type PaddleResult, type Raw } from './paddle';

// 絕對網址：BASE_URL 可能是相對路徑（./），wasm 載入器會以 assets/ 為基準解析
const base = new URL(`${import.meta.env.BASE_URL}paddle/`, window.location.href).href;
let loading: Promise<PaddleModels> | null = null;

/** 下載並回報進度（0–1，各檔案依大小加權） */
async function fetchAll(urls: string[], onProgress?: (p: number) => void): Promise<ArrayBuffer[]> {
  const sizes = urls.map(() => 0);
  const done = urls.map(() => 0);
  const report = () => {
    const total = sizes.reduce((a, b) => a + b, 0);
    if (total) onProgress?.(done.reduce((a, b) => a + b, 0) / total);
  };
  return Promise.all(
    urls.map(async (u, i) => {
      const res = await fetch(u);
      if (!res.ok) throw new Error(`無法下載辨識模型（${res.status}）：${u}`);
      sizes[i] = Number(res.headers.get('content-length')) || 1;
      if (!res.body) {
        const b = await res.arrayBuffer();
        done[i] = sizes[i];
        report();
        return b;
      }
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let n = 0;
      for (;;) {
        const { done: end, value } = await reader.read();
        if (end) break;
        chunks.push(value);
        n += value.length;
        done[i] = Math.min(n, sizes[i]);
        report();
      }
      const all = new Uint8Array(n);
      let o = 0;
      for (const c of chunks) {
        all.set(c, o);
        o += c.length;
      }
      done[i] = sizes[i];
      report();
      return all.buffer;
    })
  );
}

export function getPaddle(onProgress?: (p: number) => void): Promise<PaddleModels> {
  loading ??= (async () => {
    const ort = await import('onnxruntime-web/wasm');
    ort.env.wasm.wasmPaths = base;
    ort.env.wasm.numThreads = 1; // GitHub Pages 無法設定跨來源隔離標頭，不能用多執行緒
    ort.env.wasm.proxy = true; // 在背景執行緒推論，避免畫面卡住
    const [det, rec, keys] = await fetchAll([`${base}det.onnx`, `${base}rec.onnx`, `${base}keys.txt`], onProgress);
    const opts = { executionProviders: ['wasm'] };
    return {
      det: (await ort.InferenceSession.create(new Uint8Array(det), opts)) as never,
      rec: (await ort.InferenceSession.create(new Uint8Array(rec), opts)) as never,
      dict: [...new TextDecoder().decode(keys).split('\n'), ' '],
      Tensor: ort.Tensor as never
    };
  })().catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}

/** 讀取畫布上的文字 */
export async function readCanvas(c: HTMLCanvasElement): Promise<PaddleResult> {
  const m = await getPaddle();
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const raw: Raw = { data: img.data, width: c.width, height: c.height };
  return paddleRead(raw, m);
}
