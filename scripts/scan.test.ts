// 鏡頭讀卡純函式測試（掃描規劃 4.1～4.4）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Card } from '../src/lib/types.js';
import { buildNumberIndex, candidates, editDistance, parseLine, type ParsedLine } from '../src/features/scan/parseLine.js';

/** 比較解析結果時不含 nearby（相近卡號清單另外測試） */
const core = ({ nearby: _n, ...rest }: ParsedLine) => rest;
import { meanDiff, normalizeForOcr, sharpness, videoRectToPhoto, viewRectToImage } from '../src/features/scan/frame.js';

const v = (number: string, rarity: string, suffix?: string, officialId = '1') => ({
  id: `${number}:${rarity}${suffix ? ':' + suffix : ''}`,
  label: suffix ? `${rarity} パラレル${suffix}` : rarity,
  rarity,
  ...(suffix ? { suffix } : {}),
  officialId,
  products: []
});
const cards: Card[] = [
  { number: 'hBP09-002', name: { ja: '轟はじめ' }, variants: [v('hBP09-002', 'OSR', undefined, '10'), v('hBP09-002', 'OUR', undefined, '11'), v('hBP09-002', 'SEC', undefined, '12')] },
  { number: 'hBP09-036', name: { ja: '大神ミオ' }, variants: [v('hBP09-036', 'RR'), v('hBP09-036', 'SR')] },
  { number: 'hY02-013', name: { ja: '緑エール' }, variants: [v('hY02-013', 'SY')] },
  { number: 'hBP03-051', name: { ja: '常闇トワ' }, variants: [v('hBP03-051', 'C', '02', '30'), v('hBP03-051', 'C', undefined, '20')] },
  { number: 'hBP09-030', name: { ja: 'x' }, variants: [v('hBP09-030', 'C')] },
  { number: 'hBP09-038', name: { ja: 'y' }, variants: [v('hBP09-038', 'C')] }
];
const idx = buildNumberIndex(cards);

test('卡號＋稀有度：卡號在右側（Illust … 稀有度 卡號）', () => {
  assert.deepEqual(core(parseLine('Illust: gaha  RR  hBP09-036', idx)), { number: 'hBP09-036', distance: 0, rarity: 'RR' });
  assert.deepEqual(core(parseLine('illust : kurumitsu SY hY02-013', idx)), { number: 'hY02-013', distance: 0, rarity: 'SY' });
});

test('卡號＋稀有度：卡號在左側（推し OSR：卡號 – 稀有度 – Illust）', () => {
  assert.deepEqual(core(parseLine('hBP09-002 – OSR – Illust: pofuyami', idx)), { number: 'hBP09-002', distance: 0, rarity: 'OSR' });
});

test('常見誤認校正：O/0、I/1、S/5、漏讀 h、橫線誤認', () => {
  assert.equal(parseLine('Illust OUR hBPO9-OO2', idx).number, 'hBP09-002');
  assert.equal(parseLine('Illust 0UR hBP09-002', idx).rarity, 'OUR', '稀有度中的 0 → O');
  assert.equal(parseLine('5EC BP09-002', idx).number, 'hBP09-002', '漏讀開頭的 h');
  assert.equal(parseLine('5EC BP09-002', idx).rarity, 'SEC');
  assert.equal(parseLine('RR hBP09_036', idx).number, 'hBP09-036');
  assert.equal(parseLine('RR hBP09 - 036', idx).number, 'hBP09-036');
});

test('稀有度必須屬於該卡號；讀不到稀有度時只回傳卡號', () => {
  assert.deepEqual(core(parseLine('Illust gaha UR hBP09-036', idx)), { number: 'hBP09-036', distance: 0 });
  assert.deepEqual(core(parseLine('hBP09-036', idx)), { number: 'hBP09-036', distance: 0 });
});

test('對不到或有歧義時不猜', () => {
  assert.deepEqual(core(parseLine('Illust: someone', idx)), {});
  assert.deepEqual(core(parseLine('hBP09-03X', idx)), {}, '030 與 038 距離相同 → 不猜');
  assert.deepEqual(core(parseLine('hBP07-999', idx)), {});
});

test('候選版本：依稀有度篩選、第一版優先；讀不到稀有度時全部列出', () => {
  const c = cards[3];
  assert.deepEqual(candidates(c, 'C').map((x) => x.id), ['hBP03-051:C', 'hBP03-051:C:02']);
  assert.deepEqual(candidates(cards[0], 'OUR').map((x) => x.id), ['hBP09-002:OUR']);
  assert.deepEqual(candidates(cards[0]).map((x) => x.rarity), ['OSR', 'OUR', 'SEC']);
});

test('編輯距離', () => {
  assert.equal(editDistance('HBP09-002', 'HBP09-002'), 0);
  assert.equal(editDistance('HBP09-003', 'HBP09-002'), 1);
  assert.equal(editDistance('BP09-002', 'HBP09-002'), 1);
});

test('畫面分析：差異、清晰度、對比正規化（暗底反相）', () => {
  const flat = new Uint8Array(100).fill(120);
  const stripes = new Uint8Array(100).map((_, i) => (i % 2 ? 0 : 255));
  assert.equal(meanDiff(flat, flat), 0);
  assert.ok(meanDiff(flat, stripes) > 100);
  assert.equal(sharpness(flat, 10, 10), 0);
  assert.ok(sharpness(stripes, 10, 10) > 100);
  const dark = new Uint8Array([10, 10, 10, 10, 200]);
  const out = normalizeForOcr(dark);
  assert.ok(out[0] > out[4], '暗底亮字 → 反相成亮底暗字');
});

test('對位框座標換算：object-fit cover 與照片置中裁切', () => {
  // 1080x1920 影片顯示在 360x640 預覽（同比例）
  assert.deepEqual(viewRectToImage({ x: 0.05, y: 0.5, w: 0.9, h: 0.1 }, 360, 640, 1080, 1920), { x: 54, y: 960, w: 972, h: 192 });
  // 1920x1080 橫向影片放在 360x640 直向預覽：高度填滿、左右裁切
  const r = viewRectToImage({ x: 0, y: 0, w: 1, h: 1 }, 360, 640, 1920, 1080);
  assert.equal(Math.round(r.h), 1080);
  assert.equal(Math.round(r.w), 608);
  // 1080x1920 影片 → 3000x4000 照片（3:4）：影片為照片的置中裁切
  const p = videoRectToPhoto({ x: 0, y: 0, w: 1080, h: 1920 }, 1080, 1920, 3000, 4000);
  assert.equal(Math.round(p.h), 4000);
  assert.equal(Math.round(p.w), 2250);
  assert.equal(Math.round(p.x), 375);
});

test('稀有度只比對完整單字（繪師名結尾不會被誤認）', () => {
  assert.deepEqual(core(parseLine('Illust: ARTHUR hBP09-036', idx)), { number: 'hBP09-036', distance: 0 });
  assert.equal(parseLine('Illust: ARTHUR SR hBP09-036', idx).rarity, 'SR');
});

test('卡號分隔符讀成「.」、空白或漏讀；8 讀成 B；稀有度協助選出正確卡號', async () => {
  const { parseLine, buildNumberIndex } = await import('../src/features/scan/parseLine.js');
  const mk = (n: string, r: string[]) => ({ number: n, type: 'holomem', variants: r.map((x) => ({ id: `${n}:${x}`, rarity: x, label: x, products: [] })) });
  const index = buildNumberIndex([mk('hBP08-053', ['C']), mk('hBP08-059', ['RR', 'SR']), mk('hBP08-058', ['U'])] as never);
  for (const t of ['RR hBP0B.059', 'hBP08.059', 'RR hBP08 059', 'RR hBP08059', 'Illust: gaha RR hBP0B.O59', 'Illust：gaha RR hBP08-059'])
    assert.equal(parseLine(t, index, 1).number, 'hBP08-059', t);
  assert.equal(parseLine('RR hBP0B.059', index, 1).rarity, 'RR');
  // 9 讀成 3：讀到的 RR 只屬於 059 → 選 059
  assert.deepEqual(core(parseLine('RR hBP08-053', index, 1)), { number: 'hBP08-059', distance: 1, rarity: 'RR' });
  // 沒有稀有度可參考時，照讀到的卡號
  assert.equal(parseLine('hBP08-053', index, 1).number, 'hBP08-053');
  assert.equal(parseLine('C hBP08-053', index, 1).number, 'hBP08-053');
});

test('hEB01 的 1 漏讀；相鄰卡號很多時不會把正確讀到的卡號改錯', async () => {
  const { parseLine, buildNumberIndex } = await import('../src/features/scan/parseLine.js');
  const mk = (n: string, r: string[]) => ({ number: n, type: 'holomem', variants: r.map((x) => ({ id: `${n}:${x}`, rarity: x, label: x, products: [] })) });
  const cards = [];
  for (const s of ['hBP08', 'hEB01'])
    for (let i = 1; i <= 80; i++) {
      const n = `${s}-${String(i).padStart(3, '0')}`;
      cards.push(mk(n, n === 'hEB01-024' || n === 'hBP08-059' || i % 7 === 0 ? ['RR', 'SR'] : ['C', 'U']));
    }
  const index = buildNumberIndex(cards as never);
  assert.deepEqual(core(parseLine('RR hEB0 -024', index, 1)), { number: 'hEB01-024', distance: 1, rarity: 'RR' });
  assert.deepEqual(core(parseLine('Illust: x RR hEB01-024', index, 1)), { number: 'hEB01-024', distance: 0, rarity: 'RR' });
  assert.equal(parseLine('RR hBP0B.059', index, 1).number, 'hBP08-059');
  // 讀到 hBP08-053（C／U），RR 屬於 056 與 059 兩張 → 無法唯一更正，照讀到的 053
  assert.equal(parseLine('RR hBP08-053', index, 1).number, 'hBP08-053');
  // 稀有度讀錯成 R（不屬於任何候選）→ 照讀到的卡號
  assert.equal(parseLine('R hBP08-059', index, 1).number, 'hBP08-059');
});

test('實機讀值（v0.6.3）：多讀一個 O、P/R 與 7/Z 誤認', async () => {
  const { parseLine, buildNumberIndex } = await import('../src/features/scan/parseLine.js');
  const mk = (n: string, r: string[]) => ({ number: n, type: 'holomem', variants: r.map((x) => ({ id: `${n}:${x}`, rarity: x, label: x, products: [] })) });
  const cards = [];
  for (const s of ['hBP02', 'hBP04', 'hBP07', 'hEB01', 'hSD17'])
    for (let i = 1; i <= 100; i++) cards.push(mk(`${s}-${String(i).padStart(3, '0')}`, i % 9 === 0 ? ['RR', 'SR'] : ['C', 'U']));
  const index = buildNumberIndex(cards as never);
  assert.equal(parseLine('hBP0O4-072', index, 1).number, 'hBP04-072');
  // Z 可能是 2 或 7：無法唯一決定 → 列出候選，由浮窗選擇
  const amb = parseLine('illust: hBR0Z 090 Lo', index, 1);
  assert.equal(amb.number, undefined);
  assert.deepEqual(amb.alternates, ['hBP02-090', 'hBP07-090']);
  assert.equal(parseLine('RRR IND 7009 oO ASA NA SA', index, 1).number, undefined);
});

test('實機影像的 OCR 結果（v0.6.5，稀疏文字模式）', async () => {
  const { parseLine, buildNumberIndex } = await import('../src/features/scan/parseLine.js');
  const mk = (n: string, r: string[]) => ({ number: n, type: 'holomem', variants: r.map((x) => ({ id: `${n}:${x}`, rarity: x, label: x, products: [] })) });
  const cards = [];
  for (const s of ['hBP03', 'hBP05', 'hBP08', 'hEB01'])
    for (let i = 1; i <= 110; i++) {
      const n = `${s}-${String(i).padStart(3, '0')}`;
      cards.push(mk(n, ['hBP08-059', 'hEB01-024'].includes(n) ? ['RR', 'SR'] : ['C', 'U', 'R']));
    }
  const index = buildNumberIndex(cards as never);
  assert.deepEqual(core(parseLine('illust Bx A: RR hEBO1-024 ROE ER Xe SERA OA Oe SPC IANA', index, 1)), { number: 'hEB01-024', distance: 0, rarity: 'RR' });
  assert.deepEqual(core(parseLine('EAN illust : HY EE RR hBPOB.059 oR CA', index, 1)), { number: 'hBP08-059', distance: 0, rarity: 'RR' });
  assert.equal(parseLine('ia a illust: pe: XT A1RR oes hEBO1-024 Ne oy PS', index, 1).number, 'hEB01-024');
  // S 可能是 3、5、8，稀有度讀成 AR（無效）→ 列出候選
  assert.deepEqual(core(parseLine('A 0 illust LEER AR hBPOS.059 do aS', index, 1)).alternates, ['hBP03-059', 'hBP05-059', 'hBP08-059']);
  // 有 RR 時，S 對到唯一有 RR 的 hBP08-059
  assert.equal(parseLine('RR hBPOS.059', index, 1).number, 'hBP08-059');
});

test('實機失敗紀錄（v0.6.7）：流水號後多一個字、前綴前黏著稀有度、相近卡號列出', async () => {
  const { parseLine, buildNumberIndex } = await import('../src/features/scan/parseLine.js');
  const mk = (n: string, r: string[]) => ({ number: n, type: 'holomem', variants: r.map((x) => ({ id: `${n}:${x}`, rarity: x, label: x, products: [] })) });
  const cards = [];
  for (const s of ['hBP07', 'hEB01', 'hSD17'])
    for (let i = 1; i <= 100; i++) {
      const n = `${s}-${String(i).padStart(3, '0')}`;
      cards.push(mk(n, ['hBP07-090', 'hEB01-024', 'hSD17-009'].includes(n) ? ['RR', 'SR'] : ['C', 'U']));
    }
  const index = buildNumberIndex(cards as never);
  assert.equal(parseLine('athens A A BC id Cia illust: RR hEBO1:0247- BETA Re', index, 1).number, 'hEB01-024');
  assert.equal(parseLine('ilusti pb RRR hB R07-090 ox oo', index, 1).number, 'hBP07-090'); // 前綴中間斷開：去掉空白再試
  // RR7 不是有效稀有度：照讀到的 080（浮窗可手動改卡號）
  assert.equal(parseLine('C5 5 illusts obj RR7 hBRO7:-080', index, 1).number, 'hBP07-080');
  const p = parseLine('ilustfereen302 JRANNSD17.009 GEA', index, 1);
  assert.equal(p.number, 'hSD17-009');
  const q = parseLine('RR hBP07-080', index, 1);
  assert.equal(q.number, 'hBP07-090');
  const r = parseLine('hBP07-080', index, 1);
  assert.equal(r.number, 'hBP07-080');
  assert.deepEqual(r.nearby, ['hBP07-030']); // 只列外形相近（8↔3）者，不列一大串相差 1 字的卡號
  // 讀到 S（可能是 5 或 8）：選定一張後，另一張列為相近卡號
  const n = parseLine('hBP07-0S0', index, 1);
  assert.ok(n.alternates?.includes('hBP07-050') && n.alternates?.includes('hBP07-080'));
});

test('流水號裡的 S（實機：hBPOB.0S9）', async () => {
  const { parseLine, buildNumberIndex } = await import('../src/features/scan/parseLine.js');
  const mk = (n: string, r: string[]) => ({ number: n, type: 'holomem', variants: r.map((x) => ({ id: `${n}:${x}`, rarity: x, label: x, products: [] })) });
  const cards = [];
  for (let i = 1; i <= 100; i++) {
    const n = `hBP08-${String(i).padStart(3, '0')}`;
    cards.push(mk(n, n === 'hBP08-059' ? ['RR'] : ['C']));
  }
  const index = buildNumberIndex(cards as never);
  assert.equal(parseLine('lust 552 RR hBPOB.0S9', index, 1).number, 'hBP08-059');
});

test('實機失敗紀錄 2（v0.6.8）：卡號中間的空白、重複讀到的字、- 讀成 I', async () => {
  const { parseLine, buildNumberIndex } = await import('../src/features/scan/parseLine.js');
  const mk = (n: string, r: string[]) => ({ number: n, type: 'holomem', variants: r.map((x) => ({ id: `${n}:${x}`, rarity: x, label: x, products: [] })) });
  const cards = [];
  for (const s of ['hBP04', 'hBP07', 'hBP08', 'hEB01'])
    for (let i = 1; i <= 100; i++) {
      const n = `${s}-${String(i).padStart(3, '0')}`;
      cards.push(mk(n, ['hBP04-072', 'hBP07-090', 'hBP08-059', 'hEB01-024'].includes(n) ? ['RR', 'SR'] : ['C', 'U']));
    }
  const index = buildNumberIndex(cards as never);
  assert.equal(parseLine('Lo ME illust: BARR hEBO 1-024', index, 1).number, 'hEB01-024');
  assert.equal(parseLine('TAR llust :s EN 2 RR hBPOBIO59 A a 5 Yo', index, 1).number, 'hBP08-059');
  assert.equal(parseLine('lust: pbj RR. hBRO7:0 90 Sie Re', index, 1).number, 'hBP07-090');
  assert.equal(parseLine('St 3 lust fies reen322 RR::hBP 04-072 or 3', index, 1).number, 'hBP04-072');
  assert.equal(parseLine('7 llust:green3222 2 RR hBR0O4-072 Zh 25', index, 1).number, 'hBP04-072');
  assert.equal(parseLine('tgreen322: R BPR0O4-072 A 5', index, 1).number, 'hBP04-072');
});

test('PaddleOCR 前後處理（v0.7.0）：連通區塊找方框、CTC 解碼、縮放', async () => {
  const { boxesFromProb, ctcDecode, resizeRaw } = await import('../src/features/scan/paddle.js');
  // 20×10 的機率圖，中間一塊文字
  const pw = 20, ph = 10;
  const prob = new Float32Array(pw * ph);
  for (let y = 3; y <= 6; y++) for (let x = 4; x <= 15; x++) prob[y * pw + x] = 0.9;
  const boxes = boxesFromProb(prob, pw, ph, 2, 2, 40, 20);
  assert.equal(boxes.length, 1);
  assert.ok(boxes[0].x < 8 && boxes[0].x + boxes[0].w > 32 && boxes[0].y < 6 && boxes[0].y + boxes[0].h > 14);
  // CTC：0＝空白；連續重複只算一次
  const dict = ['h', 'B', 'P'];
  const steps = [1, 1, 0, 2, 0, 0, 3, 3];
  const data = new Float32Array(steps.length * 4);
  steps.forEach((c, t) => (data[t * 4 + c] = 1));
  assert.equal(ctcDecode(data, steps.length, 4, dict).text, 'hBP');
  const img = resizeRaw({ data: new Uint8ClampedArray(4 * 4 * 4).fill(200), width: 4, height: 4 }, 2, 2);
  assert.equal(img.width, 2);
  assert.equal(img.data[0], 200);
});
