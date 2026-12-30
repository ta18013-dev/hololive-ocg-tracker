// 共用邏輯（src/lib/shared）的測試：稀有度階級、顯示版本、預設目標、團體分類、篩選
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Card, RarityOrder, TargetDefaults, Talents } from '../src/lib/types.js';
import { defaultTarget, displayVariant, missingCount, rarityRank } from '../src/lib/shared/rarity.js';
import { allMembers, classifyTags, looksLikeUnknownGroup } from '../src/lib/shared/talents.js';
import { emptyFilter, matchCard, type FilterState } from '../src/lib/shared/filter.js';
import { dual } from '../src/lib/shared/labels.js';

const read = <T>(p: string) => JSON.parse(readFileSync(p, 'utf8')) as T;
const order = read<RarityOrder>('public/data/rarity-order.json');
const targets = read<TargetDefaults>('public/data/target-defaults.json');
const talents = read<Talents>('public/data/talents.json');
const sample = read<{ cards: Card[] }>('public/data/cards/hololive-ocg/sample01.json').cards;
const card = (n: string) => sample.find((c) => c.number === `SAMPLE-${n}`)!;

test('稀有度階級：一般、推し（OC＝OSR）、エール、P 無階級', () => {
  assert.ok(rarityRank(order, 'holomem', 'C') < rarityRank(order, 'holomem', 'U'));
  assert.ok(rarityRank(order, 'holomem', 'RR') < rarityRank(order, 'holomem', 'S'));
  assert.ok(rarityRank(order, 'holomem', 'UR') < rarityRank(order, 'holomem', 'SEC'));
  assert.equal(rarityRank(order, 'oshi', 'OC'), rarityRank(order, 'oshi', 'OSR'));
  assert.ok(rarityRank(order, 'oshi', 'OSR') < rarityRank(order, 'oshi', 'OUR'));
  assert.ok(rarityRank(order, 'oshi', 'OUR') < rarityRank(order, 'oshi', 'SEC'));
  assert.ok(rarityRank(order, 'cheer', 'SY') < rarityRank(order, 'cheer', 'HR'));
  assert.equal(rarityRank(order, 'holomem', 'P'), Infinity);
});

test('顯示版本：最低階級、無尾碼優先、P 只在沒有其他版本時顯示', () => {
  assert.equal(displayVariant(card('001'), order)!.id, 'SAMPLE-001:OSR');
  assert.equal(displayVariant(card('002'), order)!.id, 'SAMPLE-002:C');
  assert.equal(displayVariant(card('003'), order, (v) => ['SR', 'UR'].includes(v.rarity))!.id, 'SAMPLE-003:SR');
  assert.equal(displayVariant(card('008'), order)!.id, 'SAMPLE-008:C');
  assert.equal(displayVariant(card('008'), order, (v) => v.rarity === 'P')!.id, 'SAMPLE-008:P');
  assert.equal(displayVariant(card('016'), order)!.id, 'SAMPLE-016:OC', 'OC 與 OSR 同級時取官方 ID 較小者');
  assert.equal(displayVariant(card('003'), order, () => false), undefined);
});

test('預設目標：C/U/R/RR 為 5，其餘（含推し、SY、HR、P）為 1；使用者覆寫優先', () => {
  for (const r of ['C', 'U', 'R', 'RR']) assert.equal(defaultTarget(targets, r), 5);
  for (const r of ['S', 'SR', 'UR', 'SEC', 'OC', 'OSR', 'OUR', 'SY', 'HR', 'P']) assert.equal(defaultTarget(targets, r), 1);
  assert.equal(defaultTarget(targets, 'C', { C: 4 }), 4);
  assert.equal(missingCount(5, 3), 2);
  assert.equal(missingCount(1, 3), 0);
});

test('團體分類：分部、團體、跨團體、頂層團體、未知團體 tag', () => {
  assert.deepEqual(classifyTags(talents, ['#JP', '#4期生', '#歌']), { branches: ['jp'], groups: ['gen-4'] });
  assert.deepEqual(classifyTags(talents, ['#JP', '#1期生', '#ゲーマーズ']).groups, ['gen-1', 'gamers']);
  assert.deepEqual(classifyTags(talents, ['#ID', '#ID3期生']), { branches: ['id'], groups: ['id-gen-3'] });
  assert.deepEqual(classifyTags(talents, ['#FLOW GLOW']), { branches: [], groups: ['flow-glow'] });
  assert.deepEqual(classifyTags(talents, ['＃ReGLOSS']).groups, ['regloss'], '全形 ＃ 也能比對');
  assert.equal(looksLikeUnknownGroup(talents, '#6期生'), true);
  assert.equal(looksLikeUnknownGroup(talents, '#4期生'), false);
  assert.equal(looksLikeUnknownGroup(talents, '#歌'), false);
  const names = allMembers(talents).map((m) => m.ja);
  assert.equal(names.filter((n) => n === '白上フブキ').length, 1, '跨團體成員只算一次');
  assert.ok(!names.includes('湊あくあ'), '未保留的畢業成員不在名單');
  assert.ok(names.includes('火威青'));
});

const run = (patch: Partial<FilterState>) => sample.filter((c) => matchCard(c, { ...emptyFilter(), ...patch }, talents)).map((c) => c.number.slice(7));

test('篩選：所屬團體三層各自獨立（OR）', () => {
  assert.deepEqual(run({ branches: ['en'] }), ['006']);
  assert.deepEqual(run({ groups: ['gen-4'] }), ['001', '002', '003']);
  assert.deepEqual(run({ members: ['雪花ラミィ'] }), ['004']);
  assert.deepEqual(run({ members: ['雪花ラミィ'], searchText: true }), ['004', '010'], '敘述中〈〉提及');
  assert.deepEqual(run({ groups: ['regloss'], members: ['森カリオペ'] }), ['006', '008']);
});

test('篩選：種類（サポート父項、子種類、LIMITED 縮小範圍）', () => {
  assert.deepEqual(run({ types: ['support'] }), ['010', '011', '012', '013', '014']);
  assert.deepEqual(run({ types: ['tool', 'fan'] }), ['010', '011']);
  assert.deepEqual(run({ limited: true }), ['012', '014']);
  assert.deepEqual(run({ types: ['event'], limited: true }), ['012']);
  assert.deepEqual(run({ types: ['buzz'] }), ['005']);
});

test('篩選：顏色正向列舉＋AND，勾選顏色時不含支援卡', () => {
  assert.deepEqual(run({ colors: ['white'] }), ['005', '008', '015']);
  assert.deepEqual(run({ colors: ['white', 'green'] }), ['005']);
  assert.deepEqual(run({ colors: ['none'] }), ['009']);
});

test('篩選：Bloom、稀有度、收錄商品（含再收錄）、tag、關鍵字', () => {
  assert.deepEqual(run({ bloom: ['Spot'] }), ['007']);
  assert.deepEqual(run({ rarities: ['OC'] }), ['016']);
  assert.deepEqual(run({ products: ['hBP04'] }), ['010']);
  assert.deepEqual(run({ products: ['hBP09'], types: ['support'] }), ['010', '011', '012', '013']);
  assert.deepEqual(run({ tags: ['#歌'] }), ['002']);
  assert.deepEqual(run({ keyword: 'sample-007' }), ['007']);
  assert.deepEqual(run({ keyword: 'ターンに1枚' }), []);
  assert.deepEqual(run({ keyword: 'ターンに1枚', searchText: true }), ['012', '014']);
});

test('顯示文字：日文 (英文)、只有英文、只有日文、兩者相同', () => {
  assert.equal(dual({ ja: 'ホロメン', en: 'holomem' }), 'ホロメン (holomem)');
  assert.equal(dual({ en: 'LIMITED' }), 'LIMITED');
  assert.equal(dual({ ja: '其他' }), '其他');
  assert.equal(dual({ ja: 'AZKi', en: 'AZKi' }), 'AZKi');
});

import { imageVariant } from '../src/lib/shared/rarity.js';
import { otherTags } from '../src/lib/shared/talents.js';

test('成員篩選：尚未抓到詳細資料（無 artist／type）的卡也以卡名比對', () => {
  const noDetail: Card = { number: 'hBP09-050', name: { ja: '常闇トワ' }, variants: [{ id: 'hBP09-050:C', label: 'C', rarity: 'C', products: ['hBP09'] }] };
  const spaced: Card = { number: 'hBP09-051', name: { ja: '常闇 トワ' }, variants: [{ id: 'hBP09-051:C', label: 'C', rarity: 'C', products: ['hBP09'] }] };
  const f = { ...emptyFilter(), members: ['常闇トワ'] };
  assert.equal(matchCard(noDetail, f, talents), true);
  assert.equal(matchCard(spaced, f, talents), true, '空白差異不影響');
});

test('同時搜尋卡片敘述＋成員：提及該成員的支援卡（〈〉、敘述文字、卡名含名字）都會列出', () => {
  const byName: Card = { number: 'hBP09-108', name: { ja: '常闇トワのブレイクマイク' }, variants: [{ id: 'hBP09-108:C', label: 'C', rarity: 'C', products: ['hBP09'] }] };
  const f = { ...emptyFilter(), members: ['常闇トワ'], searchText: true };
  assert.equal(matchCard(byName, f, talents), true);
  assert.equal(matchCard(byName, { ...f, searchText: false }, talents), false, '未勾選同時搜尋卡片敘述時不列出');
  assert.deepEqual(run({ members: ['常闇トワ'], searchText: true }), ['001', '002', '003', '011']);
  assert.deepEqual(run({ groups: ['gen-5'], searchText: true }), ['004', '010'], '勾選團體時，提及該團體成員的支援卡也列出');
});

test('詳細面板 tag：去掉分部與團體 tag', () => {
  assert.deepEqual(otherTags(talents, ['#JP', '#4期生', '#歌', '#シューター']), ['#歌', '#シューター']);
  assert.deepEqual(otherTags(talents, ['#FLOW GLOW', '#ID3期生']), []);
});

test('S 共用 C／U／R 的卡圖（同尾碼優先），沒有時用自己的', () => {
  const v = (rarity: string, suffix?: string, imageUrl?: string) => ({ id: `X:${rarity}${suffix ? ':' + suffix : ''}`, label: rarity, rarity, ...(suffix ? { suffix } : {}), ...(imageUrl ? { imageUrl } : {}), products: [] });
  const c: Card = { number: 'X', name: { ja: 'x' }, type: 'holomem', variants: [v('U', undefined, 'u.png'), v('U', '02', 'u2.png'), v('S'), v('S', '02')] };
  assert.equal(imageVariant(c, c.variants[2], order).imageUrl, 'u.png');
  assert.equal(imageVariant(c, c.variants[3], order).imageUrl, 'u2.png');
  const lone: Card = { ...c, variants: [v('S', undefined, 's.png')] };
  assert.equal(imageVariant(lone, lone.variants[0], order).imageUrl, 's.png');
  assert.equal(imageVariant(c, c.variants[0], order).id, 'X:U', '其他稀有度不受影響');
});

import { productHeadline, shortNameEn, shortNameJa } from '../src/lib/shared/products.js';
import type { Products } from '../src/lib/types.js';

test('收錄商品簡稱：ブースターパック取「」內、スタートデッキ去前綴、其他去【】等字樣', () => {
  const ps = read<Products>('public/data/products.json');
  const ja = (c: string) => shortNameJa(ps[c]);
  const en = (c: string) => shortNameEn(ps[c]);
  assert.equal(ja('hBP09'), 'ボリュームヴォルテックス');
  assert.equal(ja('hBP08'), 'バウンサーバウンド', '沒有「」時去掉ブースターパック');
  assert.equal(ja('hEB01'), 'サマー・ホログラム');
  assert.equal(en('hBP01'), 'Blooming Radiance');
  assert.equal(en('hBP07'), 'Diva Fever');
  assert.equal(ja('hSD01'), 'ときのそら＆AZKi');
  assert.equal(ja('hSD02'), '赤 百鬼あやめ');
  assert.equal(ja('hSD14'), 'ライブ-白上フブキ');
  assert.equal(en('hSD14'), 'Live-Shirakami Fubuki');
  assert.equal(ja('hSD21'), 'アソビ★まわり隊！推し 熱千めら');
  assert.equal(ja('hCS01'), '1st Anniversary Celebration Set');
  assert.equal(ja('hPC01'), 'PCセット');
  assert.equal(ja('hWF01'), 'ツインウエハース');
  assert.equal(ja('hCO02'), 'エクストリーマーカップ25-26 Final A');
  assert.equal(ja('hCO01'), '2025ライブセット');
  assert.equal(ja('hPR'), 'PRカード');
  for (const [c, p] of Object.entries(ps)) {
    assert.ok(shortNameJa(p).length > 0, `${c} 簡稱不可為空`);
    assert.ok(!/【|】|オフィシャルホロカコレクション|hololive OFFICIAL CARD GAME/.test(shortNameJa(p)), `${c}：${shortNameJa(p)}`);
  }
  assert.equal(productHeadline('hBP09', ps.hBP09), 'hBP09/2026-09-19');
  assert.equal(productHeadline('hPR', ps.hPR), 'hPR');
});

import { orderCards, seriesOf } from '../src/lib/shared/order.js';
import { latestBooster } from '../src/lib/shared/products.js';

test('排序：系列新到舊、系列內依卡號；勾選多系列時每張卡只歸到最新的勾選系列', () => {
  const ps = read<Products>('public/data/products.json');
  const mk = (number: string, products: string[]) => {
    const v = { id: number + ':C', label: 'C', rarity: 'C', products };
    return { card: { number, name: { ja: number }, variants: [v] } as Card, variant: v };
  };
  const list = [mk('hBP01-010', ['hBP01']), mk('hBP09-002', ['hBP09']), mk('hBP01-002', ['hBP01', 'hBP09']), mk('hBP09-010', ['hBP09']), mk('hSD01-001', ['hSD01'])];
  const ids = (xs: typeof list) => xs.map((x) => x.card.number);
  // 沒勾選：依卡號前綴的系列，新到舊
  assert.deepEqual(ids(orderCards(list, ps, [])), ['hBP09-002', 'hBP09-010', 'hBP01-002', 'hBP01-010', 'hSD01-001']);
  // 勾選 hBP09、hBP01：hBP01-002 在 hBP09 再收錄 → 歸 hBP09，並依卡號排在 hBP09 群組最前
  assert.deepEqual(ids(orderCards(list, ps, ['hBP01', 'hBP09'])), ['hBP01-002', 'hBP09-002', 'hBP09-010', 'hBP01-010', 'hSD01-001']);
  assert.equal(seriesOf(list[2].card, list[2].variant, ps, ['hBP01']), 'hBP01');
  // 卡號數字自然排序
  assert.deepEqual(ids(orderCards([mk('hBP09-100', ['hBP09']), mk('hBP09-009', ['hBP09'])], ps, [])), ['hBP09-009', 'hBP09-100']);
});

test('預設系列：最新的ブースターパック', () => {
  const ps = read<Products>('public/data/products.json');
  assert.equal(latestBooster(ps, new Set(['hBP01', 'hBP09', 'hEB01', 'hSD21'])), 'hBP09');
  assert.equal(latestBooster(ps, new Set(['hBP01', 'hEB01'])), 'hEB01');
  assert.equal(latestBooster(ps, new Set(['hSD21'])), undefined);
});


test('收卡圖分頁：每張圖最多 9 列', async () => {
  const { pages, COLS, MAX_ROWS } = await import('../src/components/WantedImage.js');
  assert.equal(COLS, 6);
  assert.equal(MAX_ROWS, 9);
  assert.deepEqual(pages(Array.from({ length: 20 }, () => [1])).map((p) => p.length), [9, 9, 2]);
  assert.deepEqual(pages([]), [[]]);
});

test('收卡圖排序與系列：系列編號／稀有度順序與倒序、再收錄異圖的系列、色條', async () => {
  const { sortItems, seriesOf, seriesColors } = await import('../src/components/WantedImage.js');
  const order = { tables: { default: ['C', 'U', 'R', 'RR', 'S', 'SR', 'UR', 'SEC'] }, untiered: ['P'], typeToTable: { '*': 'default' } };
  const it = (number: string, rarity: string, products: string[]) => {
    const card = { number, type: 'holomem', variants: [] } as never;
    const variant = { id: `${number}:${rarity}:${products.join('')}`, rarity, label: rarity, products } as never;
    return { card, variant, imageV: variant, series: seriesOf(card, variant) };
  };
  const a = it('hBP09-002', 'SEC', ['hBP09']);
  const b = it('hBP01-010', 'C', ['hBP01']);
  const c = it('hBP04-106', 'U', ['hBP09']); // hBP09 再收錄的異圖 → 系列 hBP09
  const d = it('hSD01-005', 'RR', ['hSD01']);
  assert.equal(c.series, 'hBP09');
  assert.equal(seriesOf({ number: 'hBP04-106' } as never, { products: ['hBP04', 'hBP09'] } as never), 'hBP04');
  const ids = (xs: { variant: { id: string } }[]) => xs.map((x) => x.variant.id.split(':')[0]);
  assert.deepEqual(ids(sortItems([a, b, c, d], 'series-asc', order as never)), ['hBP01-010', 'hBP04-106', 'hBP09-002', 'hSD01-005']);
  assert.deepEqual(ids(sortItems([a, b, c, d], 'series-desc', order as never)), ['hSD01-005', 'hBP04-106', 'hBP09-002', 'hBP01-010']);
  assert.deepEqual(ids(sortItems([a, b, c, d], 'rarity-asc', order as never)), ['hBP01-010', 'hBP04-106', 'hSD01-005', 'hBP09-002']);
  assert.deepEqual(ids(sortItems([a, b, c, d], 'rarity-desc', order as never)), ['hBP09-002', 'hSD01-005', 'hBP04-106', 'hBP01-010']);
  const col = seriesColors(sortItems([a, b, c, d], 'series-asc', order as never));
  assert.equal(col.get('hBP09'), col.get(seriesOf(c.card, c.variant)));
  assert.notEqual(col.get('hBP01'), col.get('hBP09'));
});

test('收卡圖色條：同一列相鄰同系列連成一條、換列斷開', async () => {
  const { barRuns } = await import('../src/components/WantedImage.js');
  const s = ['A', 'B', 'B', 'B', 'B', 'B'];
  assert.deepEqual(barRuns(s).map((r) => [r.start, r.end, r.series]), [[0, 0, 'A'], [1, 5, 'B']]);
});

test('收卡圖稀有度排序與換列：主推卡 OC<OSR<OUR<SEC／一般 C<U<S<R<RR<SR<HR<UR<SEC／應援 SY／P，各組換列', async () => {
  const { sortItems, toRows } = await import('../src/components/WantedImage.js');
  let n = 0;
  const it = (rarity: string, type = 'holomem') => {
    const number = `hBP01-${String(++n).padStart(3, '0')}`;
    const card = { number, type, variants: [] } as never;
    const variant = { id: `${number}:${rarity}`, rarity, label: rarity, products: [] } as never;
    return { card, variant, imageV: variant, series: 'hBP01' };
  };
  const xs = [
    it('P'), it('SEC'), it('HR'), it('C'), it('UR'), it('SY', 'cheer'), it('SR', 'support'),
    it('RR'), it('R'), it('S'), it('U', 'support'),
    it('SEC', 'oshi'), it('OUR', 'oshi'), it('OSR', 'oshi'), it('OC', 'oshi'), it('P', 'oshi'),
  ];
  const tag = (x: { card: unknown; variant: { rarity: string } }) =>
    ({ oshi: 'o', cheer: 'y' }[(x.card as { type: string }).type] ?? '') + x.variant.rarity;
  const rows = (k: 'rarity-asc' | 'rarity-desc') => toRows(sortItems(xs, k), k).map((r) => r.map(tag));
  assert.deepEqual(rows('rarity-asc'), [
    ['oOC', 'oOSR', 'oOUR', 'oSEC'],
    ['C', 'U', 'S', 'R', 'RR', 'SR'],
    ['HR', 'UR', 'SEC'],
    ['ySY'],
    ['oP', 'P'],
  ]);
  assert.deepEqual(rows('rarity-desc'), [
    ['oSEC', 'oOUR', 'oOSR', 'oOC'],
    ['SEC', 'UR', 'HR', 'SR', 'RR', 'R'],
    ['S', 'U', 'C'],
    ['ySY'],
    ['oP', 'P'],
  ]);
  // 依系列編號排序：同系列內依主推卡／一般卡／應援卡／P卡換列
  assert.deepEqual(toRows(sortItems(xs, 'series-asc'), 'series-asc').map((r) => r.length), [4, 6, 3, 1, 2]); // 依系列排序也分主推卡／一般卡／應援卡／P卡
});

test('收卡圖選卡範圍：缺卡／無缺卡／總覽', async () => {
  const { inScope } = await import('../src/components/WantedImage.js');
  assert.equal(inScope('missing', 3, 1), true);
  assert.equal(inScope('missing', 3, 3), false);
  assert.equal(inScope('complete', 3, 3), true);
  assert.equal(inScope('complete', 3, 4), true);
  assert.equal(inScope('complete', 3, 0), false);
  assert.equal(inScope('all', 3, 0), true);
  assert.equal(inScope('all', 3, 5), true);
});

test('收卡圖分組標示：依稀有度時各組第一列前顯示主推卡／一般卡／應援／P卡；依系列時同樣分組、組內依系列', async () => {
  const { sortItems, toRows, rowLabels } = await import('../src/components/WantedImage.js');
  let n = 0;
  const it = (rarity: string, type = 'holomem') => {
    const number = `hBP01-${String(++n).padStart(3, '0')}`;
    const card = { number, type, variants: [] } as never;
    const variant = { id: `${number}:${rarity}`, rarity, label: rarity, products: [] } as never;
    return { card, variant, imageV: variant, series: 'hBP01' };
  };
  const xs = [it('OSR', 'oshi'), ...Array.from({ length: 8 }, () => it('C')), it('SY', 'cheer'), it('P')];
  const rows = toRows(sortItems(xs, 'rarity-asc'), 'rarity-asc');
  assert.deepEqual(rowLabels(rows, 'rarity-asc'), [{ group: '主推卡' }, { group: '一般卡' }, null, { group: '應援卡' }, { group: 'P卡' }]);
  // 依系列編號排序：每個系列換列，標題為系列編號
  // 依系列排序：先分主推卡／一般卡／應援卡／P卡，組內依系列編號，不顯示系列標題
  const ys = [it('C'), it('P'), it('OSR', 'oshi'), it('C'), { ...it('U'), series: 'hSD01' }, { ...it('R'), series: 'hBP02' }];
  const srows = toRows(sortItems(ys, 'series-asc'), 'series-asc');
  assert.deepEqual(srows.map((r) => r.map((x) => `${x.series}:${x.variant.rarity}`)), [
    ['hBP01:OSR'], ['hBP01:C', 'hBP01:C', 'hBP02:R', 'hSD01:U'], ['hBP01:P'],
  ]);
  assert.deepEqual(rowLabels(srows, 'series-asc'), [{ group: '主推卡' }, { group: '一般卡' }, { group: 'P卡' }]);
  // 系列倒序：組的順序不變，組內系列反過來
  const drows = toRows(sortItems(ys, 'series-desc'), 'series-desc');
  assert.deepEqual(drows[1].map((x) => x.series), ['hSD01', 'hBP02', 'hBP01', 'hBP01']);
});

test('收卡圖色條：依稀有度時以稀有度分段（主推卡 SEC 與一般卡 SEC 不同），依系列時以系列分段', async () => {
  const { barKey, barColors, barRuns } = await import('../src/components/WantedImage.js');
  const it = (rarity: string, type: string, series: string) =>
    ({ card: { number: `${series}-001`, type }, variant: { id: rarity + type, rarity }, series }) as never;
  const xs = [it('C', 'holomem', 'hBP01'), it('C', 'holomem', 'hBP02'), it('R', 'holomem', 'hBP01'), it('SEC', 'oshi', 'hBP01'), it('SEC', 'holomem', 'hBP01')];
  assert.deepEqual(barRuns(xs.map((x) => barKey(x, 'rarity-asc'))).map((r) => [r.start, r.end]), [[0, 1], [2, 2], [3, 3], [4, 4]]);
  assert.deepEqual(barRuns(xs.map((x) => barKey(x, 'series-asc'))).map((r) => [r.start, r.end]), [[0, 0], [1, 1], [2, 4]]);
  assert.equal(barColors(xs, 'rarity-asc').size, 4);
});
