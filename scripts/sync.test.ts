// Google Sheet 同步純函式測試（規劃 13.2、13.4）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countChanges, defaultChoice, resolve, threeWayMerge, type Pair } from '../src/features/sync/merge3.js';
import { colLetter, parseSheet, planWrite, remotePairs, sheetIdFrom, stampNow } from '../src/features/sync/sheetFormat.js';

const P = (owned: number, target: number | null = null, wish = false): Pair => ({ owned, target, wish });
const M = (o: Record<string, Pair>) => new Map(Object.entries(o));

test('三方比對：只有一邊改過時採用該邊', () => {
  const base = M({ a: P(1), b: P(2), c: P(3, 4) });
  const local = M({ a: P(5), b: P(2), c: P(3, 4) });
  const remote = M({ a: P(1), b: P(7), c: P(3, 1) });
  const r = threeWayMerge(base, local, remote);
  assert.equal(r.conflicts.length, 0);
  assert.deepEqual(r.merged.get('a'), P(5));
  assert.deepEqual(r.merged.get('b'), P(7));
  assert.deepEqual(r.merged.get('c'), P(3, 1));
});

test('三方比對：持有與目標分開比對，不算衝突', () => {
  const r = threeWayMerge(M({ a: P(1, 5) }), M({ a: P(2, 5) }), M({ a: P(1, 3) }));
  assert.equal(r.conflicts.length, 0);
  assert.deepEqual(r.merged.get('a'), P(2, 3));
});

test('三方比對：兩邊改成不同值為衝突，依選擇決定；相同則不衝突', () => {
  const r = threeWayMerge(M({ a: P(1), b: P(1) }), M({ a: P(2), b: P(4) }), M({ a: P(3), b: P(4) }));
  assert.equal(r.conflicts.length, 1);
  assert.deepEqual(r.conflicts[0].fields, ['owned']);
  assert.equal(defaultChoice(r.conflicts[0]), 'remote');
  assert.deepEqual(resolve(r, () => 'local').get('a'), P(2));
  assert.deepEqual(resolve(r, () => 'remote').get('a'), P(3));
  assert.deepEqual(r.merged.get('b'), P(4));
});

test('第一次同步（無基準）：只有一邊有資料直接採用；空 Sheet 時全部採用裝置', () => {
  const r = threeWayMerge(new Map(), M({ a: P(2), b: P(1) }), M({ c: P(3), b: P(5) }));
  assert.deepEqual(r.merged.get('a'), P(2));
  assert.deepEqual(r.merged.get('c'), P(3));
  assert.deepEqual(r.conflicts.map((c) => c.id), ['b']);
});

test('Sheet 刪除列＝歸零；裝置歸零也會傳到 Sheet', () => {
  const r = threeWayMerge(M({ a: P(2), b: P(3) }), M({ a: P(2) }), M({ b: P(3) }));
  assert.deepEqual(r.merged.get('a'), P(0));
  assert.deepEqual(r.merged.get('b'), P(0));
  const c = countChanges(M({ a: P(2), x: P(1) }), M({ a: P(0), x: P(2), n: P(1) }));
  assert.deepEqual(c, { added: 1, modified: 1, cleared: 1 });
});

const known = (id: string) => id.startsWith('hBP');
const values = [
  ['variantId', '卡號', '卡名', '稀有度', '出處', '持有', '目標', '更新時間', '我的備註'],
  ['hBP01-001:C', 'hBP01-001', 'A', 'C', 'hBP01', 2, '', 'x', 'memo1'],
  ['hBP01-002:R', 'hBP01-002', 'B', 'R', 'hBP01', '3', 4, 'x', 'memo2'],
  ['ZZZ-1:C', '', '', '', '', 1, '', '', 'unknown'],
  ['hBP01-001:C', '', '', '', '', 9, '', '', 'dup'],
  ['hBP01-003:U', '', '', '', '', 1.5, '', '', 'bad'],
  ['', '', '', '', '', '', '', '', 'blank id']
];

test('解析 Sheet：依標題找欄位、空白目標＝預設、略過未知／重複／錯誤值', () => {
  const p = parseSheet(values, known);
  assert.deepEqual(p.rows.get('hBP01-001:C')?.pair, P(2));
  assert.deepEqual(p.rows.get('hBP01-002:R')?.pair, P(3, 4));
  assert.deepEqual(p.duplicates, [4]);
  assert.ok(p.invalid.has('hBP01-003:U'));
  assert.deepEqual(p.skipped.map((s) => s.row), [4, 5, 6]);
  const remote = remotePairs(p, M({ 'hBP01-003:U': P(1) }), new Map());
  assert.deepEqual(remote.get('hBP01-003:U'), P(1));
});

test('寫入規劃：更新既有列、刪除歸零與重複列、保留未知列、新增列加在最後、不動使用者自加欄位', () => {
  const p = parseSheet(values, known);
  const merged = M({ 'hBP01-001:C': P(0), 'hBP01-002:R': P(5, 4), 'hBP01-003:U': P(2), 'hBP02-001:C': P(1) });
  const info = (id: string) => ({ number: id.split(':')[0], name: 'N', label: id.split(':')[1], products: ['hBP02', 'hBP09'] });
  const plan = planWrite(p, merged, info, 'NOW');
  assert.deepEqual(plan.deleteRows, [4, 1]);
  assert.equal(plan.header.length, 10); // 既有 Sheet 沒有「想要」欄：補在最右側
  assert.equal(plan.header[9], '想要');
  assert.deepEqual(plan.rows.map((r) => r.variantId), ['hBP01-002:R', 'ZZZ-1:C', 'hBP01-003:U', '', 'hBP02-001:C']);
  assert.equal(plan.rows[0].owned, 5);
  assert.equal(plan.rows[0].updatedAt, 'NOW');
  assert.equal(plan.rows[1].owned, 1); // 未知列原樣保留
  assert.equal(plan.rows[4].products, 'hBP02、hBP09');
  assert.equal(plan.rows[4].target, '');
  assert.equal(plan.totalRows, 6);
});

test('寫入規劃：空白 Sheet 建立標題；未改變的列保留原更新時間', () => {
  const plan = planWrite(parseSheet([], known), M({ 'hBP01-001:C': P(1) }), () => undefined, 'NOW');
  assert.deepEqual(plan.header, ['variantId', '卡號', '卡名', '稀有度', '出處', '持有', '目標', '想要', '更新時間']);
  assert.equal(plan.rows.length, 1);
  const p = parseSheet(values.slice(0, 2), known);
  assert.equal(planWrite(p, M({ 'hBP01-001:C': P(2) }), () => undefined, 'NOW').rows[0].updatedAt, 'x');
});

test('工具函式：欄號、網址取 ID、台北時間', () => {
  assert.equal(colLetter(0), 'A');
  assert.equal(colLetter(25), 'Z');
  assert.equal(colLetter(26), 'AA');
  assert.equal(sheetIdFrom('https://docs.google.com/spreadsheets/d/1AbcDEFghijKLmnopQRstuVWxyz0123456789/edit#gid=0'), '1AbcDEFghijKLmnopQRstuVWxyz0123456789');
  assert.equal(sheetIdFrom('not a url'), null);
  assert.equal(stampNow(new Date('2026-12-09T03:20:00Z')), '2026-12-09 11:20');
});

test('想要標記：三方比對、只有想要的版本不算空白、Sheet 讀寫 ♥', () => {
  const r = threeWayMerge(M({ a: P(1) }), M({ a: P(1, null, true), b: P(0, null, true) }), M({ a: P(2) }));
  assert.equal(r.conflicts.length, 0);
  assert.deepEqual(r.merged.get('a'), P(2, null, true));
  assert.deepEqual(r.merged.get('b'), P(0, null, true));
  const c = threeWayMerge(M({ a: P(1, null, true) }), M({ a: P(1, null, false) }), M({ a: P(1, 3, true) }));
  assert.deepEqual(c.merged.get('a'), P(1, 3, false)); // 裝置取消想要、Sheet 改目標：兩者都保留
  const v = [
    ['variantId', '持有', '目標', '想要'],
    ['hBP01-001:C', 0, '', '♥'],
    ['hBP01-002:C', 1, '', 'TRUE'],
    ['hBP01-003:C', 1, '', ''],
    ['hBP01-004:C', 1, '', '好想要']
  ];
  const p = parseSheet(v, known);
  assert.deepEqual(p.rows.get('hBP01-001:C')?.pair, P(0, null, true));
  assert.equal(p.rows.get('hBP01-002:C')?.pair.wish, true);
  assert.equal(p.rows.get('hBP01-003:C')?.pair.wish, false);
  assert.ok(p.invalid.has('hBP01-004:C'));
  const plan = planWrite(p, M({ 'hBP01-001:C': P(0, null, true), 'hBP01-002:C': P(1), 'hBP01-003:C': P(1), 'hBP01-004:C': P(1, null, true) }), () => undefined, 'NOW');
  assert.deepEqual(plan.deleteRows, []);
  assert.deepEqual(plan.rows.map((r) => r.wish), ['♥', '', '', '♥']);
});

test('遊々亭價格（Google Sheet IMPORTXML，v0.8.0）：網址、公式、解析、版本對應', async () => {
  const { yuyuPath, formulaFor, parseColumn, buildPrices, defaultCodes } = await import('../src/features/sync/yuyuSheet.js');
  assert.equal(yuyuPath('hBP09'), 'hbp09');
  assert.equal(yuyuPath('hEB01'), 'heb01');
  assert.equal(yuyuPath('hSD01'), 'search?vers[]=hsd01');
  assert.equal(yuyuPath('hPR'), null);
  assert.deepEqual(defaultCodes(['hPR', 'hBP01', 'hSD02', 'hBP10', 'hBP09']), ['hSD02', 'hBP10', 'hBP09', 'hBP01']);
  assert.match(formulaFor('C'), /^=IMPORTXML\("https:\/\/yuyu-tei\.jp\/sell\/hocg\/s\/"&C2, "\/\/\*\[contains\(@class,'card-product'\)\]/);

  const rows = parseColumn(['hBP09-002 SEC 轟はじめ(パラレル/サイン)', '49,800 円', 'hBP09-090 C コラボパソコン', 'hBP04-106 U 雪民(パラレル/hBP09)', '30 円']);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], { number: 'hBP09-002', rarity: 'SEC', name: '轟はじめ', marks: ['パラレル/サイン'], price: 49800 });
  assert.equal(rows[1].price, null); // 價格缺漏不會錯位
  assert.equal(rows[2].price, 30);

  const v = (id: string, rarity: string, products: string[], suffix?: string) => ({ id, rarity, label: rarity, products, ...(suffix ? { suffix } : {}) });
  const cards = [
    { number: 'hBP09-002', variants: [v('hBP09-002:SEC', 'SEC', ['hBP09'])] },
    { number: 'hBP09-090', variants: [v('hBP09-090:C', 'C', ['hBP09'])] },
    { number: 'hBP04-106', variants: [v('hBP04-106:U', 'U', ['hBP04']), v('hBP04-106:U:02', 'U', ['hBP09'], '02')] }
  ];
  const cols = [
    ['hBP09', 'hbp09', 'hBP09-002 SEC 轟はじめ(パラレル/サイン)', '49,800 円', 'hBP09-090 C コラボパソコン', '120 円', 'hBP04-106 U 雪民(パラレル/hBP09)', '30 円', 'hBP04-106 U 雪民', '20 円'],
    ['hSD01', 'search?vers[]=hsd01', '#N/A'],
    // 其他頁面的「注目の商品」也列出 hBP09-002：以本系列那一欄的價格為準
    ['hBP04', 'hbp04', 'hBP09-002 SEC 轟はじめ(パラレル/サイン)', '99,999 円', 'hBP04-106 U 雪民', '25 円']
  ];
  const r = buildPrices(cols as never, cards as never, 'NOW');
  assert.equal(r.prices['hBP09-002:SEC'][0].price, 49800);
  assert.equal(r.prices['hBP09-090:C'][0].price, 120);
  assert.equal(r.prices['hBP04-106:U:02'][0].price, 30);
  assert.equal(r.prices['hBP04-106:U'][0].price, 25); // hBP04 欄（本系列）優先於 hBP09 欄的 20 円
  assert.deepEqual(r.series.map((s) => [s.code, s.ok]), [['hBP09', true], ['hSD01', false], ['hBP04', true]]);
});
