/**
 * 產生商品主檔 public/data/products.json（10.6）
 *   npm run fetch-products                       （連線抓官方卡表首頁 /cardlist/）
 *   npm run fetch-products -- --file <存檔.html>  （改讀已存檔的官方卡表首頁）
 * 內容：商品代碼、名稱、官方分類、發售日、本工具分類（product-categories.json）、英文名稱（products-en.json）。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { categorize, parseProducts, type CategoryRule } from './official/parse-products.js';

const ORIGIN = 'https://hololive-official-cardgame.com';
const UA = 'hololive-ocg-tracker/0.2 (personal collection tool)';

const fi = process.argv.indexOf('--file');
const html =
  fi >= 0
    ? readFileSync(process.argv[fi + 1], 'utf8')
    : await (async () => {
        const res = await fetch(`${ORIGIN}/cardlist/`, { headers: { 'User-Agent': UA } });
        if (!res.ok) throw new Error(`/cardlist/: HTTP ${res.status}`);
        return res.text();
      })();

const rules = (JSON.parse(readFileSync('public/data/product-categories.json', 'utf8')) as { rules: CategoryRule[] }).rules;
const en = JSON.parse(readFileSync('public/data/products-en.json', 'utf8')) as Record<string, string>;
const list = parseProducts(html);
if (list.length === 0) {
  console.error('找不到任何商品，頁面格式可能改版');
  process.exit(1);
}

const out: Record<string, unknown> = {};
const unmatched: string[] = [];
for (const p of list.sort((a, b) => (b.releaseDate ?? '').localeCompare(a.releaseDate ?? '') || a.code.localeCompare(b.code))) {
  const c = categorize(p.code, rules);
  if (c.unmatched) unmatched.push(p.code);
  out[p.code] = {
    name: p.name,
    ...(en[p.code] ? { nameEn: en[p.code] } : {}),
    category: c.category,
    ...(c.subcategory ? { subcategory: c.subcategory } : {}),
    officialCategory: p.officialCategory,
    releaseDate: p.releaseDate ?? null
  };
}
writeFileSync('public/data/products.json', JSON.stringify(out, null, 2) + '\n');
console.log(`products.json：${list.length} 個商品`);
if (unmatched.length) console.warn(`! 不符合任何分類規則（暫歸「其他」），請確認後補規則：${unmatched.join('、')}`);
const missingEn = list.filter((p) => !en[p.code]).map((p) => p.code);
if (missingEn.length) console.log(`尚無官方英文名稱（只顯示日文）：${missingEn.join('、')}`);
