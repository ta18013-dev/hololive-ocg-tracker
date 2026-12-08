/**
 * 把 official-raw（各商品卡表）與 official-details（單張卡片頁）彙整成卡表：
 *   public/data/cards/hololive-ocg/<卡號前綴>.json + 更新 public/data/index.json
 * 規則：
 *  - 一張卡（卡號）只出現在「卡號前綴」對應的系列檔，例如 hBP01-072 在 hBP01，
 *    即使它在 hBP09 以異圖再收錄，也是 hBP01-072 底下的另一個版本。
 *  - 版本 ID：<卡號>:<稀有度>[:<圖檔尾碼>]，例如 hBP01-072:C:02（建立後不可更改）
 *  - 同卡面在不同商品再收錄（官方同一個 ID）＝同一個版本，只在 products 多記一筆（規劃 10.6）
 *  - 種類、顏色、Bloom、tag、敘述來自 official-details；缺少時不影響建置
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { OfficialItem } from './official/parse.js';
import { normalizeBloom, normalizeColor, normalizeType } from './official/parse-detail.js';
import type { StoredDetail } from './fetch-official-details.js';
import type { Card, Talents, Variant } from '../src/lib/types.js';
import { allMembers, classifyTags, looksLikeUnknownGroup } from '../src/lib/shared/talents.js';
import { normName } from '../src/lib/shared/filter.js';

interface Raw { expansion: string; name: string; items: OfficialItem[] }

const GAME = 'hololive-ocg';
const dir = 'public/data/official-raw';
if (!existsSync(dir)) { console.error(`${dir} 沒有資料，請先執行 npm run fetch-official`); process.exit(1); }
const raws: Raw[] = readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((f) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')));
if (raws.length === 0) { console.error(`${dir} 沒有資料，請先執行 npm run fetch-official`); process.exit(1); }

const talents = JSON.parse(readFileSync('public/data/talents.json', 'utf8')) as Talents;
const products = existsSync('public/data/products.json') ? (JSON.parse(readFileSync('public/data/products.json', 'utf8')) as Record<string, { name: string }>) : {};
const memberNames = new Set(allMembers(talents).map((m) => normName(m.ja)));

// ---- 卡片詳細資料 ----
const details = new Map<string, StoredDetail>();
const detailDir = 'public/data/official-details';
if (existsSync(detailDir)) {
  for (const f of readdirSync(detailDir).filter((x) => x.endsWith('.json'))) {
    for (const [number, d] of Object.entries(JSON.parse(readFileSync(`${detailDir}/${f}`, 'utf8')) as Record<string, StoredDetail>)) details.set(number, d);
  }
}

const prefixOf = (number: string) => number.split('-')[0];

// 圖檔名沒有稀有度的平行卡（例：hBP01-024_02.png）：採用同卡號原版（無尾碼）的稀有度；
// 沒有原版時用已抓到的單張頁稀有度；都沒有則記為 ? 並警告
const baseRarity = new Map<string, string>();
for (const raw of raws) for (const it of raw.items) if (it.rarity && !it.suffix && !baseRarity.has(it.number)) baseRarity.set(it.number, it.rarity);
const unresolved = new Set<string>();
const rarityOf = (it: OfficialItem) => {
  if (it.rarity) return it.rarity;
  const r = baseRarity.get(it.number) ?? details.get(it.number)?.rarity;
  if (!r) unresolved.add(`${it.number}_${it.suffix}`);
  return r ?? '?';
};
const sets = new Map<string, Map<string, Card>>();
for (const raw of raws) {
  for (const it of raw.items) {
    const set = prefixOf(it.number);
    const cards = sets.get(set) ?? new Map<string, Card>();
    sets.set(set, cards);
    const card = cards.get(it.number) ?? { number: it.number, name: { ja: it.name }, variants: [] };
    cards.set(it.number, card);
    const rarity = rarityOf(it);
    const id = `${it.number}:${rarity}${it.suffix ? ':' + it.suffix : ''}`;
    let v: Variant | undefined = card.variants.find((x) => x.id === id);
    if (!v) {
      v = {
        id,
        label: it.suffix ? `${rarity} パラレル${it.suffix}` : rarity,
        rarity,
        ...(it.suffix ? { suffix: it.suffix } : {}),
        officialId: it.id,
        ...(it.imageUrl ? { imageUrl: it.imageUrl } : {}),
        products: []
      };
      card.variants.push(v);
    }
    if (!v.imageUrl && it.imageUrl) v.imageUrl = it.imageUrl;
    if (!v.products.includes(raw.expansion)) v.products.push(raw.expansion);
  }
}

const warn = new Map<string, Set<string>>();
const addWarn = (k: string, v: string) => warn.set(k, (warn.get(k) ?? new Set()).add(v));
for (const u of unresolved) addWarn('平行卡找不到原版稀有度（暫記為 ?）', u);
let withDetail = 0, missingDetail = 0;
for (const cards of sets.values()) {
  for (const c of cards.values()) {
    const d = details.get(c.number);
    if (!d) { missingDetail++; continue; }
    withDetail++;
    const t = normalizeType(d.typeRaw);
    if (t) {
      c.type = t.type;
      if (t.subtype) c.subtype = t.subtype;
      c.limited = t.limited;
    } else {
      c.typeRaw = d.typeRaw;
      addWarn('未對照的カードタイプ（已保留原文）', `${c.number}「${d.typeRaw}」`);
    }
    const colors = d.colorsRaw.map((x) => normalizeColor(x));
    if (colors.some((x) => x === null)) addWarn('未對照的顏色', `${c.number}「${d.colorsRaw.join('・')}」`);
    c.colors = [...new Set(colors.filter((x): x is NonNullable<typeof x> => x !== null))];
    if (d.bloom) {
      const b = normalizeBloom(d.bloom);
      if (b) c.bloomLevel = b;
      else addWarn('未對照的 Bloom 等級', `${c.number}「${d.bloom}」`);
    }
    if (d.hp !== undefined) c.hp = d.hp;
    c.tags = d.tags;
    const cls = classifyTags(talents, d.tags);
    c.branches = cls.branches;
    c.groups = cls.groups;
    for (const tag of d.tags) if (looksLikeUnknownGroup(talents, tag)) addWarn('像團體但不在 talents.json 的 tag（請補登）', tag);
    c.text = d.text;
    c.mentions = d.mentions;
    if (d.name) c.name.ja = d.name;
    if (c.type === 'holomem' || c.type === 'buzz' || c.type === 'oshi') {
      c.artist = c.name.ja;
      if (!memberNames.has(normName(c.artist))) addWarn('不在 talents.json 的藝人（不會出現在所屬團體選單）', c.artist);
    }
    // 單張頁的收錄商品可能比已抓的商品清單完整：補進抓取時用的那個版本
    const v = c.variants.find((x) => x.officialId === d.officialId) ?? c.variants[0];
    if (d.illustrator) v.illustrator = d.illustrator;
    for (const p of d.products) if (!v.products.includes(p.code)) v.products.push(p.code);
  }
}
// 尚未抓到詳細資料的卡：卡名與成員名相同時先記為該成員，讓「所屬團體」選單不漏卡
for (const cards of sets.values()) for (const c of cards.values()) if (!c.artist && !c.type && memberNames.has(normName(c.name.ja))) c.artist = c.name.ja;
console.log(`卡片詳細資料：${withDetail} 張已有，${missingDetail} 張尚缺（執行 npm run fetch-details 補齊）`);

const allProducts = new Set([...sets.values()].flatMap((cs) => [...cs.values()].flatMap((c) => c.variants.flatMap((v) => v.products))));
const unknownProducts = [...allProducts].filter((p) => !products[p]);
if (unknownProducts.length) addWarn('products.json 沒有的商品代碼（請執行 npm run fetch-products）', unknownProducts.join('、'));

const today = new Date().toISOString().slice(0, 10);
mkdirSync(`public/data/cards/${GAME}`, { recursive: true });
const indexSets: { id: string; name: string; file: string }[] = [];
for (const [set, cards] of [...sets].sort(([a], [b]) => a.localeCompare(b))) {
  const name = products[set]?.name ?? raws.find((r) => r.expansion === set)?.name ?? set;
  const list = [...cards.values()].sort((a, b) => a.number.localeCompare(b.number));
  for (const c of list) {
    c.variants.sort((a, b) => a.id.localeCompare(b.id));
    for (const v of c.variants) v.products.sort();
  }
  const file = `cards/${GAME}/${set}.json`;
  writeFileSync(`public/data/${file}`, JSON.stringify({ game: GAME, set, setName: name, cards: list }, null, 2) + '\n');
  indexSets.push({ id: set, name, file });
  console.log(`${set}: ${list.length} 張卡，${list.reduce((n, c) => n + c.variants.length, 0)} 個版本`);
}
writeFileSync('public/data/index.json', JSON.stringify({ dataVersion: today, games: [{ id: GAME, name: 'hololive OFFICIAL CARD GAME', sets: indexSets }] }, null, 2) + '\n');
console.log('已更新 public/data/index.json');
for (const [k, vs] of warn) {
  const list = [...vs];
  console.warn(`! ${k}：${list.slice(0, 10).join('、')}${list.length > 10 ? ` …共 ${list.length} 筆` : ''}`);
}
