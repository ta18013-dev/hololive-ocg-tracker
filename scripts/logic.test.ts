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
