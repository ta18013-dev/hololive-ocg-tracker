// 把 OCR 引擎（tesseract.js）的執行檔與英文字形資料從 node_modules 複製到 public/ocr/。
// 不放進 repository（約 15 MB），建置與開發前自動執行；部署時 GitHub Actions 的 npm ci 會先安裝套件。
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const out = 'public/ocr';
mkdirSync(join(out, 'lang'), { recursive: true });
const tjs = dirname(require.resolve('tesseract.js/package.json'));
const core = dirname(require.resolve('tesseract.js-core/package.json'));
const eng = dirname(require.resolve('@tesseract.js-data/eng/package.json'));
const files = [
  [join(tjs, 'dist/worker.min.js'), join(out, 'worker.min.js')],
  // 只用 LSTM 引擎：依瀏覽器支援度三擇一載入，實際只會下載其中一個
  ...['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js'].map((f) => [join(core, f), join(out, f)]),
  // 英文字形資料（整數化 best 版，約 3 MB）
  [join(eng, '4.0.0_best_int/eng.traineddata.gz'), join(out, 'lang/eng.traineddata.gz')]
];
for (const [src, dst] of files) {
  if (!existsSync(src)) throw new Error(`找不到 ${src}，請先執行 npm install`);
  copyFileSync(src, dst);
}
console.log(`OCR 檔案已複製到 ${out}/（${files.length} 個）`);
