/**
 * 驗證 public/data：
 *  ✗ 錯誤（中止部署）：版本 ID 重複或格式錯、索引指向不存在的檔案、價格鍵對不到版本、參考資料格式錯
 *  ! 警告：稀有度不在階級表、商品代碼不在 products.json、目標數量設定缺項、labels 缺項
 */
import { existsSync, readFileSync } from 'node:fs';
import type { Labels, Products, RarityOrder, TargetDefaults, Talents } from '../src/lib/types.js';
import { isKnownRarity } from '../src/lib/shared/rarity.js';
import { allGroups } from '../src/lib/shared/talents.js';

const read = <T = any>(p: string): T => JSON.parse(readFileSync(p, 'utf8')) as T;
const errors: string[] = [];
const warnings: string[] = [];

// ---- 參考資料 ----
const order = read<RarityOrder>('public/data/rarity-order.json');
if (!order.tables?.default) errors.push('rarity-order.json：缺少 tables.default');
const targets = read<TargetDefaults>('public/data/target-defaults.json');
if (!Number.isInteger(targets.default) || targets.default < 0) errors.push('target-defaults.json：default 必須是 0 以上整數');
for (const [r, n] of Object.entries(targets.byRarity)) if (!Number.isInteger(n) || n < 0) errors.push(`target-defaults.json：${r} 必須是 0 以上整數`);
const talents = read<Talents>('public/data/talents.json');
const groupIds = new Set<string>();
for (const g of allGroups(talents)) {
  if (groupIds.has(g.id)) errors.push(`talents.json：團體 id 重複 ${g.id}`);
  groupIds.add(g.id);
  if (!g.tags.length) errors.push(`talents.json：${g.id} 沒有 tags`);
  for (const m of g.members) if (!m.ja || !m.en) errors.push(`talents.json：${g.id} 有成員缺日文或英文名`);
}
const labels = read<Labels>('public/data/labels.json');
for (const k of ['all', 'holomem', 'buzz', 'oshi', 'support', 'staff', 'item', 'tool', 'event', 'fan', 'limited', 'cheer'])
  if (!labels.cardType[k]) warnings.push(`labels.json：cardType 缺少 ${k}`);
for (const k of ['white', 'green', 'red', 'blue', 'purple', 'yellow', 'none']) if (!labels.color[k]) warnings.push(`labels.json：color 缺少 ${k}`);
const products: Products = existsSync('public/data/products.json') ? read<Products>('public/data/products.json') : {};
if (!existsSync('public/data/products.json')) warnings.push('找不到 products.json（請執行 npm run fetch-products）');
for (const [code, p] of Object.entries(products)) {
  if (!['booster', 'deck', 'other'].includes(p.category)) errors.push(`products.json：${code} 的 category 不正確（${p.category}）`);
}

// ---- 卡表 ----
const index = read('public/data/index.json');
const ids = new Set<string>();
for (const game of index.games) {
  for (const s of game.sets) {
    const path = `public/data/${s.file}`;
    if (!existsSync(path)) { errors.push(`索引指向不存在的檔案：${path}`); continue; }
    const set = read(path);
    if (set.game !== game.id || set.set !== s.id) errors.push(`${path}: game/set 與索引不一致`);
    for (const card of set.cards ?? []) {
      if (!card.number) errors.push(`${path}: 有卡片缺少 number`);
      if (!card.variants?.length) errors.push(`${path}: ${card.number} 沒有任何版本`);
      for (const g of card.groups ?? []) if (!groupIds.has(g)) errors.push(`${card.number}: groups 含未知團體 ${g}`);
      for (const v of card.variants ?? []) {
        if (!v.id.startsWith(`${card.number}:${v.rarity}`)) errors.push(`${v.id}: 格式應為 <卡號>:<稀有度>[:<尾碼>]`);
        if (v.suffix && !v.id.endsWith(`:${v.suffix}`)) errors.push(`${v.id}: id 結尾應與 suffix（${v.suffix}）一致`);
        if (ids.has(v.id)) errors.push(`${v.id}: 版本 ID 重複`);
        ids.add(v.id);
        if (!Array.isArray(v.products)) errors.push(`${v.id}: 缺少 products 陣列`);
        if (!set._sample && card.type && !isKnownRarity(order, card.type, v.rarity))
          warnings.push(`${v.id}: 稀有度 ${v.rarity} 不在 ${card.type} 的階級表中（會被視為最高階）`);
        if (!set._sample && Object.keys(products).length) for (const p of v.products ?? []) if (!products[p]) warnings.push(`${v.id}: 商品代碼 ${p} 不在 products.json`);
      }
    }
  }
  const pricePath = `public/data/prices/${game.id}.json`;
  if (existsSync(pricePath)) {
    const pf = read(pricePath);
    if (!pf._sample) for (const key of Object.keys(pf.prices)) if (!ids.has(key)) errors.push(`${pricePath}: 價格鍵 ${key} 對不到任何版本`);
  }
}

if (warnings.length) {
  const shown = warnings.slice(0, 30);
  console.warn(shown.map((w) => '! ' + w).join('\n') + (warnings.length > 30 ? `\n! …另有 ${warnings.length - 30} 筆警告` : ''));
}
if (errors.length) {
  console.error(errors.map((e) => '✗ ' + e).join('\n'));
  process.exit(1);
}
console.log(`資料驗證通過：${ids.size} 個版本、${Object.keys(products).length} 個商品、${groupIds.size} 個團體`);
