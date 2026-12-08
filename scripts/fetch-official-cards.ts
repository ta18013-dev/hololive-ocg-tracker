/**
 * 從官方卡表抓取指定商品的卡片清單 → public/data/official-raw/<商品代碼>.json
 * 用法：npm run fetch-official -- hBP09 hBP08 ...
 *
 * 流程依官方頁面的載入方式：第 1 頁在 /cardlist/cardsearch/，
 * 後續頁面由 /cardlist/cardsearch_ex 回傳 HTML 片段（官方頁面捲動時載入）。
 * 注意：此抓取流程只以已存檔的頁面測過解析器，實際連線未在開發環境測試，請先用單一商品試跑。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseOfficialList, type OfficialItem } from './official/parse.js';

const ORIGIN = 'https://hololive-official-cardgame.com';
const UA = 'hololive-ocg-tracker/0.1 (personal collection tool)';
const DELAY_MS = 2000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function get(url: string): Promise<string> {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
}

const codes = process.argv.slice(2).filter((a) => !a.startsWith('-'));
if (codes.length === 0) {
  console.error('用法：npm run fetch-official -- <商品代碼> [更多代碼]  例：hBP09');
  process.exit(1);
}
mkdirSync('public/data/official-raw', { recursive: true });

for (const code of codes) {
  const first = parseOfficialList(await get(`${ORIGIN}/cardlist/cardsearch/?expansion=${code}&view=image`));
  const items = new Map<string, OfficialItem>(first.items.map((i) => [i.id, i]));
  const maxPage = first.maxPage ?? 1;
  for (let page = 2; page <= maxPage; page++) {
    await sleep(DELAY_MS);
    const part = parseOfficialList(await get(`${ORIGIN}/cardlist/cardsearch_ex?expansion=${code}&view=image&page=${page}`));
    for (const i of part.items) items.set(i.id, i);
  }
  const list = [...items.values()];
  if (first.total != null && first.total !== list.length) {
    console.warn(`${code}: 官方標示 ${first.total} 筆，實際取得 ${list.length} 筆，請檢查`);
  }
  const out = { expansion: code, name: first.title, total: first.total, fetchedAt: new Date().toISOString(), items: list };
  writeFileSync(`public/data/official-raw/${code}.json`, JSON.stringify(out, null, 2) + '\n');
  console.log(`${code}: ${list.length} 筆（${first.title}）`);
  await sleep(DELAY_MS);
}
