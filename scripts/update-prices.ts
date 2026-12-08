/**
 * 更新價格檔：public/data/prices/<game>.json
 * 用法：npm run prices            （實際寫檔）
 *       npm run prices -- --dry   （只印出摘要，不寫檔）
 * 前置：卡表（public/data/cards）要先由官方卡表建立，遊々亭商品才對得到版本。
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { mergePrices } from './lib/merge-prices.js';
import { resolveYuyuVariant, type KnownVariant } from './lib/resolve-variant.js';
import { readManualCsv } from './scrapers/manual-csv.js';
import { scrapeYuyuTei } from './scrapers/yuyutei.js';
import type { PriceFile } from './lib/types.js';

const GAME = 'hololive-ocg';
const PRICE_PATH = `public/data/prices/${GAME}.json`;
const RUTEN_CSV = 'public/data/prices/ruten-manual.csv';
const dry = process.argv.includes('--dry');
const now = new Date().toISOString();

const prev: PriceFile | null = existsSync(PRICE_PATH) ? JSON.parse(readFileSync(PRICE_PATH, 'utf8')) : null;

// --- 已知版本（來自卡表）---
const index = JSON.parse(readFileSync('public/data/index.json', 'utf8'));
const known: KnownVariant[] = [];
for (const s of index.games.find((g: { id: string }) => g.id === GAME)?.sets ?? []) {
  const set = JSON.parse(readFileSync(`public/data/${s.file}`, 'utf8'));
  for (const c of set.cards) for (const v of c.variants) known.push({ id: v.id, number: c.number, rarity: v.rarity, suffix: v.suffix, products: v.products ?? v.printedIn ?? [] });
}

const skipped = new Map<string, string[]>();
const toVariantId = (it: Parameters<typeof resolveYuyuVariant>[0], expansion: string): string | null => {
  const r = resolveYuyuVariant(it, expansion, known);
  if ('variantId' in r) return r.variantId;
  skipped.set(r.skip, [...(skipped.get(r.skip) ?? []), `${it.number} ${it.rarity} ${it.name}${it.marks.map((m) => `(${m})`).join('')}`]);
  return null;
};

// --- 匯率：先用環境變數，其次沿用上一份；尚未串接匯率 API ---
function resolveFx(): PriceFile['fx'] {
  const env = Number(process.env.FX_JPYTWD);
  if (env > 0) return { JPYTWD: env, source: 'env', fetchedAt: now };
  if (prev?.fx) return prev.fx;
  return { JPYTWD: 0.21, source: 'default', fetchedAt: now };
}

const results = [await scrapeYuyuTei(toVariantId), readManualCsv(RUTEN_CSV, 'ruten-yinanliao')];
const out = mergePrices(prev, results, resolveFx(), now);
// 清掉卡表裡已不存在的版本（例如示範資料）的價格
if (known.length > 0) {
  const ids = new Set(known.map((v) => v.id));
  for (const key of Object.keys(out.prices)) if (!ids.has(key)) delete out.prices[key];
}

for (const r of results) console.log(`${r.shop}: ${r.ok ? `ok（${r.items.length} 筆）` : `failed — ${r.error}`}`);
for (const [reason, list] of skipped) {
  console.warn(`略過 ${list.length} 筆：${reason}`);
  for (const l of list.slice(0, 5)) console.warn('   ' + l);
  if (list.length > 5) console.warn(`   …另有 ${list.length - 5} 筆`);
}

if (dry) console.log('--dry：不寫檔');
else {
  writeFileSync(PRICE_PATH, JSON.stringify(out, null, 2) + '\n');
  console.log(`已寫入 ${PRICE_PATH}`);
}
