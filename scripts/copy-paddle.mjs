// 把 PaddleOCR 模型（PP-OCRv4 行動版，Apache-2.0）與 ONNX Runtime Web 的 wasm 從 node_modules 複製到 public/paddle/。
// 不放進 repository（約 27 MB），建置與開發前自動執行；部署時 GitHub Actions 的 npm ci 會先安裝套件。
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
const out = 'public/paddle';
mkdirSync(out, { recursive: true });
// 兩個套件的 exports 都沒有開放 package.json，直接用 node_modules 路徑
const ort = join('node_modules', 'onnxruntime-web', 'dist');
const models = join('node_modules', '@gutenye', 'ocr-models', 'assets');
const files = [
  [join(ort, 'ort-wasm-simd-threaded.wasm'), 'ort-wasm-simd-threaded.wasm'],
  [join(ort, 'ort-wasm-simd-threaded.mjs'), 'ort-wasm-simd-threaded.mjs'],
  [join(models, 'ch_PP-OCRv4_det_infer.onnx'), 'det.onnx'],
  [join(models, 'ch_PP-OCRv4_rec_infer.onnx'), 'rec.onnx'],
  [join(models, 'ppocr_keys_v1.txt'), 'keys.txt']
];
for (const [src, name] of files) {
  if (!existsSync(src)) throw new Error(`找不到 ${src}，請先執行 npm install`);
  copyFileSync(src, join(out, name));
}
console.log(`PaddleOCR 檔案已複製到 ${out}/（${files.length} 個）`);
