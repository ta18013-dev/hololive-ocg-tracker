import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseListing } from './scrapers/yuyutei.js';
import { parseImageName, parseOfficialList } from './official/parse.js';
import { resolveYuyuVariant, type KnownVariant } from './lib/resolve-variant.js';

const yuyu = parseListing(readFileSync('scripts/fixtures/yuyutei-list-hbp09.html', 'utf8'));
const find = (n: string, r: string, mark?: string) => yuyu.find((i) => i.number === n && i.rarity === r && (mark === undefined || i.marks[0] === mark));

test('遊々亭：解析卡號、稀有度、標記、價格、庫存', () => {
  assert.equal(yuyu.length, 14);
  const sec = find('hBP09-002', 'SEC')!;
  assert.equal(sec.name, '轟はじめ');
  assert.deepEqual(sec.marks, ['パラレル/サイン']);
  assert.equal(sec.priceJpy, 49800);
  assert.equal(sec.inStock, true);
  assert.equal(sec.stock, 2);
  assert.equal(sec.cardId, '10005');
});
test('遊々亭：缺貨（在庫 ×）仍保留標示價格並標為缺貨', () => {
  const so = find('hBP09-006', 'SEC')!;
  assert.equal(so.inStock, false);
  assert.equal(so.priceJpy, 69800);
});
test('遊々亭：多重括號與無標記', () => {
  assert.deepEqual(find('hBP09-093', 'S')!.marks, ['パラレル', 'エラッタ前']);
  assert.deepEqual(find('hBP09-093', 'C')!.marks, ['エラッタ前']);
  assert.deepEqual(find('hBP04-039', 'C')!.marks, ['パラレル/hBP09', 'エラッタ前']);
});

test('官方：圖檔名解析', () => {
  assert.deepEqual(parseImageName('hBP03-051_C_02.png'), { number: 'hBP03-051', rarity: 'C', suffix: '02' });
  assert.deepEqual(parseImageName('hBP09-001_OSR.png'), { number: 'hBP09-001', rarity: 'OSR', suffix: '' });
  assert.equal(parseImageName('foo.png'), null);
  // 沒有稀有度的平行卡圖檔：稀有度留空，由 build-cards 依原版補上
  assert.deepEqual(parseImageName('hBP01-024_02.png'), { number: 'hBP01-024', rarity: '', suffix: '02' });
  assert.equal(parseImageName('hBP01-024.png'), null);
});
test('官方：解析卡表頁（筆數、總數、頁數、名稱）', () => {
  const page = parseOfficialList(readFileSync('scripts/fixtures/official-list-hbp09-page1.html', 'utf8'));
  assert.equal(page.items.length, 15);
  assert.equal(page.total, 255);
  assert.equal(page.maxPage, 17);
  assert.equal(page.title, 'ブースターパック「ボリュームヴォルテックス」');
  const first = page.items[0];
  assert.deepEqual([first.number, first.rarity, first.suffix], ['hBP01-072', 'C', '02']);
  assert.match(first.id, /^\d+$/);
  assert.equal(first.name, 'ハコス・ベールズ');
});

// ---- 對應：以官方資料（假設已含原版與 hBP09 再收錄）----
const known: KnownVariant[] = [
  { id: 'hBP01-072:C', number: 'hBP01-072', rarity: 'C', products: ['hBP01'] },
  { id: 'hBP01-072:C:02', number: 'hBP01-072', rarity: 'C', suffix: '02', products: ['hBP09'] },
  { id: 'hBP04-039:C', number: 'hBP04-039', rarity: 'C', products: ['hBP04'] },
  { id: 'hBP04-039:C:02', number: 'hBP04-039', rarity: 'C', suffix: '02', products: ['hBP09'] },
  { id: 'hBP09-002:SEC', number: 'hBP09-002', rarity: 'SEC', products: ['hBP09'] },
  { id: 'hBP09-093:C', number: 'hBP09-093', rarity: 'C', products: ['hBP09'] }
];
test('對應：パラレル/hBP09 → 有尾碼且收錄於 hBP09 的版本', () => {
  assert.deepEqual(resolveYuyuVariant(find('hBP01-072', 'C')!, 'hBP09', known), { variantId: 'hBP01-072:C:02' });
});
test('對應：稀有度已能唯一確定時（SEC 簽名）直接對應', () => {
  assert.deepEqual(resolveYuyuVariant(find('hBP09-002', 'SEC')!, 'hBP09', known), { variantId: 'hBP09-002:SEC' });
});
test('對應：エラッタ前 一律略過，不混入正常版本價格', () => {
  assert.ok('skip' in resolveYuyuVariant(find('hBP04-039', 'C')!, 'hBP09', known));
  assert.ok('skip' in resolveYuyuVariant(find('hBP09-093', 'C')!, 'hBP09', known));
});
test('對應：再收錄版尚未載入官方資料時不退回原版（避免價格錯置）', () => {
  const onlyOriginal = known.filter((v) => !v.suffix);
  assert.ok('skip' in resolveYuyuVariant(find('hBP01-072', 'C')!, 'hBP09', onlyOriginal));
});
test('對應：官方找不到的卡號回報略過', () => {
  assert.ok('skip' in resolveYuyuVariant(find('hSD05-002', 'HR')!, 'hBP09', known));
});

// ---- 官方單張卡片頁 ----
import { extractMentions, normalizeBloom, normalizeColor, normalizeType, parseDetail, parseJpDate } from './official/parse-detail.js';
import { categorize, parseProducts, type CategoryRule } from './official/parse-products.js';
const detail = (f: string) => parseDetail(readFileSync(`scripts/fixtures/official-detail-${f}.html`, 'utf8'))!;

test('官方單張卡片頁（ホロメン）：種類、tag、稀有度、顏色、敘述、收錄商品', () => {
  const d = detail('hbp03-051');
  assert.equal(d.name, '常闇トワ');
  assert.equal(d.number, 'hBP03-051');
  assert.equal(d.rarity, 'C');
  assert.equal(d.typeRaw, 'ホロメン');
  assert.deepEqual(d.tags, ['#JP', '#4期生', '#歌', '#シューター']);
  assert.deepEqual(d.products, [{ code: 'hBP09', name: 'ブースターパック「ボリュームヴォルテックス」', officialCategory: 'Boosters', releaseDate: '2026-09-19' }]);
  assert.equal(d.hp, 110);
  assert.equal(d.bloom, 'Debut');
  assert.deepEqual(d.colorsRaw, ['紫']);
  assert.equal(d.text, 'アーツ：◇こんやっぴー\u300030\nエクストラ：このホロメンはデッキに何枚でも入れられる');
  assert.equal(d.imageFile, 'hBP03-051_C_02.png');
});
test('官方單張卡片頁（アイテム）：能力テキスト、繪師、無 tag／顏色', () => {
  const d = detail('hbp09-090-item');
  assert.equal(d.typeRaw, 'サポート・アイテム');
  assert.deepEqual(normalizeType(d.typeRaw), { type: 'support', subtype: 'item', limited: false });
  assert.deepEqual(d.tags, []);
  assert.deepEqual(d.colorsRaw, []);
  assert.equal(d.bloom, undefined);
  assert.equal(d.illustrator, 'kaerunrun');
  assert.match(d.text, /^このカードは、自分のホロパワー1枚をアーカイブしなければ使えない。\n\n自分のデッキから/);
  assert.equal(d.imageUrl, undefined, '存檔頁面的相對路徑無法還原成官方網址');
});
test('官方單張卡片頁（ファン）：同卡面收錄於兩個商品、〈〉提及', () => {
  const d = detail('hbp04-106-fan');
  assert.deepEqual(normalizeType(d.typeRaw), { type: 'support', subtype: 'fan', limited: false });
  assert.deepEqual(d.products.map((p) => [p.code, p.releaseDate]), [['hBP04', '2025-06-20'], ['hBP09', '2026-09-19']]);
  assert.deepEqual(d.mentions, ['雪花ラミィ']);
  assert.equal(d.illustrator, 'JinArt こばやかわやまと');
});
test('官方單張卡片頁（ツール）：◆條件段保留換行', () => {
  const d = detail('hbp09-108-tool');
  assert.deepEqual(normalizeType(d.typeRaw), { type: 'support', subtype: 'tool', limited: false });
  assert.ok(d.text.includes('\n◆2nd〈常闇トワ〉に付いていたら能力追加\n'));
  assert.deepEqual(d.mentions, ['常闇トワ']);
});
test('官方單張卡片頁（イベント・LIMITED）', () => {
  const d = detail('hbp09-092-event-limited');
  assert.equal(d.typeRaw, 'サポート・イベント・LIMITED');
  assert.deepEqual(normalizeType(d.typeRaw), { type: 'support', subtype: 'event', limited: true });
  assert.deepEqual(d.mentions, ['綺々羅々ヴィヴィ']);
});
test('カードタイプ對照：官方 7 種與未知種類', () => {
  assert.deepEqual(normalizeType('ホロメン'), { type: 'holomem', limited: false });
  assert.deepEqual(normalizeType('Buzzホロメン'), { type: 'buzz', limited: false });
  assert.deepEqual(normalizeType('推しホロメン'), { type: 'oshi', limited: false });
  assert.deepEqual(normalizeType('エール'), { type: 'cheer', limited: false });
  assert.deepEqual(normalizeType('サポート・スタッフ・LIMITED'), { type: 'support', subtype: 'staff', limited: true });
  assert.equal(normalizeType('サポート・マスコット'), null);
  assert.equal(normalizeType('???'), null);
});
test('顏色、Bloom、日期、提及', () => {
  assert.equal(normalizeColor('緑'), 'green');
  assert.equal(normalizeColor('無'), 'none');
  assert.equal(normalizeColor('金'), null);
  assert.equal(normalizeBloom('2nd'), '2nd');
  assert.equal(normalizeBloom('Spot'), 'Spot');
  assert.equal(normalizeBloom('3rd'), null);
  assert.equal(parseJpDate('2025年06月20日(金)'), '2025-06-20');
  assert.deepEqual(extractMentions('〈A〉と〈B〉、また〈A〉'), ['A', 'B']);
});

// ---- 官方卡表首頁：商品清單 ----
test('官方卡表首頁：41 個商品、分類與發售日', () => {
  const list = parseProducts(readFileSync('scripts/fixtures/official-cardlist-top.html', 'utf8'));
  assert.equal(list.length, 41);
  const by = Object.fromEntries(list.map((p) => [p.code, p]));
  assert.deepEqual(by.hBP09, { code: 'hBP09', name: 'ブースターパック「ボリュームヴォルテックス」', officialCategory: 'BOOSTERS', releaseDate: '2026-09-19' });
  assert.equal(by.hPR.releaseDate, undefined);
  assert.equal(by.hYS01.officialCategory, 'Accessory');
  const rules = JSON.parse(readFileSync('public/data/product-categories.json', 'utf8')).rules as CategoryRule[];
  assert.deepEqual(categorize('hBP09', rules), { category: 'booster', subcategory: 'regular', unmatched: false });
  assert.deepEqual(categorize('hEB01', rules), { category: 'booster', subcategory: 'extra', unmatched: false });
  assert.deepEqual(categorize('hSD2025summer', rules), { category: 'deck', unmatched: false });
  assert.deepEqual(categorize('hYS01', rules), { category: 'other', unmatched: false });
  assert.deepEqual(categorize('hXX01', rules), { category: 'other', unmatched: true });
  for (const p of list) assert.equal(categorize(p.code, rules).unmatched, false, `${p.code} 應符合分類規則`);
});
