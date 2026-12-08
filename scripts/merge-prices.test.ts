import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergePrices } from './lib/merge-prices.js';
import type { PriceFile } from './lib/types.js';

const fx = { JPYTWD: 0.21, source: 'test', fetchedAt: '2026-12-14T00:00:00Z' };
const prev: PriceFile = {
  generatedAt: '2026-12-07T00:00:00Z',
  fx,
  sources: { 'yuyu-tei': { lastSuccessAt: '2026-12-07T00:00:00Z', lastAttemptAt: '2026-12-07T00:00:00Z', status: 'ok' } },
  prices: {
    A: [{ shop: 'yuyu-tei', currency: 'JPY', price: 100, inStock: true, fetchedAt: '2026-12-07T00:00:00Z' }],
    B: [{ shop: 'yuyu-tei', currency: 'JPY', price: 200, inStock: true, fetchedAt: '2026-12-07T00:00:00Z' }]
  }
};
const now = '2026-12-14T00:00:00Z';

test('抓取失敗：保留舊價格與日期，狀態為 failed', () => {
  const out = mergePrices(prev, [{ shop: 'yuyu-tei', ok: false, error: 'x', items: [] }], fx, now);
  assert.equal(out.prices.A[0].price, 100);
  assert.equal(out.prices.A[0].fetchedAt, '2026-12-07T00:00:00Z');
  assert.equal(out.sources['yuyu-tei'].status, 'failed');
  assert.equal(out.sources['yuyu-tei'].lastSuccessAt, '2026-12-07T00:00:00Z');
  assert.equal(out.sources['yuyu-tei'].lastAttemptAt, now);
});

test('看到新價格：更新價格與擷取日期', () => {
  const out = mergePrices(prev, [{ shop: 'yuyu-tei', ok: true, items: [
    { variantId: 'A', currency: 'JPY', price: 150, inStock: true },
    { variantId: 'B', currency: 'JPY', price: 200, inStock: true }
  ] }], fx, now);
  assert.equal(out.prices.A[0].price, 150);
  assert.equal(out.prices.A[0].fetchedAt, now);
  assert.equal(out.sources['yuyu-tei'].status, 'ok');
});

test('缺貨沒有價格：保留最後價格與其日期，只標示缺貨', () => {
  const out = mergePrices(prev, [{ shop: 'yuyu-tei', ok: true, items: [
    { variantId: 'A', currency: 'JPY', price: null, inStock: false },
    { variantId: 'B', currency: 'JPY', price: 200, inStock: true }
  ] }], fx, now);
  assert.equal(out.prices.A[0].price, 100);
  assert.equal(out.prices.A[0].fetchedAt, '2026-12-07T00:00:00Z');
  assert.equal(out.prices.A[0].inStock, false);
  assert.equal(out.prices.A[0].checkedAt, now);
});

test('部分商品這次沒出現：保留舊價格，狀態 partial', () => {
  const out = mergePrices(prev, [{ shop: 'yuyu-tei', ok: true, items: [
    { variantId: 'A', currency: 'JPY', price: 100, inStock: true }
  ] }], fx, now);
  assert.equal(out.prices.B[0].price, 200);
  assert.equal(out.sources['yuyu-tei'].status, 'partial');
});

test('人工來源（CSV）：狀態為 manual，使用 CSV 內的日期', () => {
  const out = mergePrices(null, [{ shop: 'ruten-yinanliao', ok: true, manual: true, items: [
    { variantId: 'A', currency: 'TWD', price: 120, inStock: true, fetchedAt: '2026-11-10T00:00:00Z' }
  ] }], fx, now);
  assert.equal(out.prices.A[0].fetchedAt, '2026-11-10T00:00:00Z');
  assert.equal(out.sources['ruten-yinanliao'].status, 'manual');
});
