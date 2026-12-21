import test from 'node:test';
import assert from 'node:assert/strict';
import { PAIRS, CATEGORIES } from '../src/pairs.js';
import { analyzeCandles, ema, rsi } from '../src/analyzer.js';

test('pairs list contains all categories and key Quotex pairs', () => {
  assert.deepEqual(CATEGORIES, ['CURRENCIES', 'CRYPTO', 'COMMODITIES', 'STOCKS']);
  const names = new Set(PAIRS.map((p) => p.name));
  for (const required of [
    'USD/EGP (OTC)',
    'USD/BRL (OTC)',
    'USD/PKR (OTC)',
    'EUR/USD',
    'GBP/USD',
    'NZD/USD (OTC)',
    'Cosmos (OTC)',
    'Gold (OTC)',
    'Apple (OTC)',
  ]) {
    assert.ok(names.has(required), `Missing pair: ${required}`);
  }
});

test('analyzer returns BUY on clear bullish uptrend', () => {
  const candles = Array.from({ length: 40 }, (_, i) => {
    const base = 1.1 + i * 0.002;
    return {
      time: 1700000000 + i * 60,
      open: base - 0.0005,
      high: base + 0.001,
      low: base - 0.001,
      close: base + 0.0008,
    };
  });
  const res = analyzeCandles(candles, { durationSec: 'auto', now: new Date(1700000000000) });
  assert.equal(res.direction, 'BUY');
  assert.equal(res.actionLabel, 'GO FOR UP');
  assert.ok(res.confidence >= 56 && res.confidence <= 93);
  assert.ok(['1 min', '2 min', '3 min', '5 min'].includes(res.durationLabel));
});

test('analyzer returns SELL on clear bearish downtrend', () => {
  const candles = Array.from({ length: 40 }, (_, i) => {
    const base = 1.5 - i * 0.002;
    return {
      time: 1700000000 + i * 60,
      open: base + 0.0005,
      high: base + 0.001,
      low: base - 0.001,
      close: base - 0.0008,
    };
  });
  const res = analyzeCandles(candles, { durationSec: 60, now: new Date(1700000000000) });
  assert.equal(res.direction, 'SELL');
  assert.equal(res.actionLabel, 'GO FOR DOWN');
  assert.equal(res.durationLabel, '1 min');
});

test('ema and rsi stay in valid ranges', () => {
  const values = Array.from({ length: 30 }, (_, i) => 100 + Math.sin(i / 3) * 2);
  const e = ema(values, 9);
  assert.equal(e.length, values.length);
  const r = rsi(values, 14);
  assert.ok(r >= 0 && r <= 100);
});
