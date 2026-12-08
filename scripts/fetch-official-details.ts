/**
 * 抓取官方單張卡片頁，補齊種類、tag、顏色、Bloom、敘述、收錄商品、繪師
 *   → public/data/official-details/<卡號前綴>.json（以卡號為鍵）
 * 用法：npm run fetch-details               （處理 official-raw 內所有尚未抓過的卡號）
 *       npm run fetch-details -- --limit 20  （最多抓 20 張，先試跑用）
 * 增量更新：已抓過的卡號不重抓。卡面內容（種類、敘述…）同卡號各版本相同，每個卡號只抓一次（優先第一版）。
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { normalizeType, parseDetail, type OfficialDetail } from './official/parse-detail.js';
import type { OfficialItem } from './official/parse.js';

const ORIGIN = 'https://hololive-official-cardgame.com';
const UA = 'hololive-ocg-tracker/0.2 (personal collection tool)';
const DELAY_MS = 2000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const li = process.argv.indexOf('--limit');
const limit = li >= 0 ? Number(process.argv[li + 1]) : Infinity;

const rawDir = 'public/data/official-raw';
const outDir = 'public/data/official-details';
mkdirSync(outDir, { recursive: true });
if (!existsSync(rawDir)) {
  console.error(`${rawDir} 不存在，請先執行 npm run fetch-official`);
  process.exit(1);
}

// 每個卡號挑一個官方 id（優先第一版，也就是沒有圖檔尾碼者）
const pick = new Map<string, OfficialItem>();
for (const f of readdirSync(rawDir).filter((x) => x.endsWith('.json'))) {
  for (const it of JSON.parse(readFileSync(`${rawDir}/${f}`, 'utf8')).items as OfficialItem[]) {
    const cur = pick.get(it.number);
    if (!cur || (cur.suffix && !it.suffix)) pick.set(it.number, it);
  }
}

export type StoredDetail = Omit<OfficialDetail, 'imageFile' | 'imageUrl'> & { officialId: string; fetchedAt: string };
const load = (prefix: string): Record<string, StoredDetail> => {
  const p = `${outDir}/${prefix}.json`;
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : {};
};
const prefixOf = (n: string) => n.split('-')[0];
const cache = new Map<string, Record<string, StoredDetail>>();
const bucket = (prefix: string) => cache.get(prefix) ?? (cache.set(prefix, load(prefix)), cache.get(prefix)!);
const flush = () => {
  for (const [p, v] of cache) writeFileSync(`${outDir}/${p}.json`, JSON.stringify(v, null, 2) + '\n');
};

let done = 0;
for (const [number, item] of pick) {
  const b = bucket(prefixOf(number));
  if (b[number]) continue;
  if (done >= limit) break;
  const res = await fetch(`${ORIGIN}/cardlist/?id=${item.id}`, { headers: { 'User-Agent': UA } });
  if (!res.ok) {
    console.warn(`${number}: HTTP ${res.status}，略過`);
    await sleep(DELAY_MS);
    continue;
  }
  const d = parseDetail(await res.text());
  if (!d) {
    console.warn(`${number}: 解析失敗（頁面格式可能改版）`);
    await sleep(DELAY_MS);
    continue;
  }
  if (!normalizeType(d.typeRaw)) console.warn(`${number}: 未對照的カードタイプ「${d.typeRaw}」（已保留原文）`);
  const { imageFile: _f, imageUrl: _u, ...rest } = d;
  b[number] = { ...rest, officialId: item.id, fetchedAt: new Date().toISOString() };
  done++;
  if (done % 10 === 0) flush();
  await sleep(DELAY_MS);
}
flush();
console.log(`本次新增 ${done} 張；待抓剩餘 ${[...pick.keys()].filter((n) => !bucket(prefixOf(n))[n]).length} 張`);
