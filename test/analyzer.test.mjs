import test from 'node:test';
import assert from 'node:assert/strict';
import { PAIRS, CATEGORIES } from '../src/pairs.js';
import { aggregateCandles, analyzeCandles, backtestStrategy, ema, rsi } from '../src/analyzer.js';

function makeTrendCandles(count, start, step) {
  return Array.from({ length: count }, (_, i) => {
    const base = start + i * step;
    const dir = step >= 0 ? 1 : -1;
    return {
      time: 1700000000 + i * 60,
      open: base - dir * 0.0004,
      high: base + 0.001,
      low: base - 0.001,
      close: base + dir * 0.0007,
    };
  });
}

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
    'Bitcoin (BTC/USD)',
    'Gold (OTC)',
    'Apple (OTC)',
  ]) {
    assert.ok(names.has(required), `Missing pair: ${required}`);
  }
});

test('aggregateCandles builds M5 bars from M1 bars', () => {
  const m1 = makeTrendCandles(60, 1.1, 0.001);
  const m5 = aggregateCandles(m1, 5);
  assert.equal(m5.length, 12);
  assert.equal(m5[0].open, m1[0].open);
  assert.equal(m5[0].close, m1[4].close);
});

test('analyzer returns BUY on clear M1+M5 bullish uptrend', () => {
  const candles = makeTrendCandles(90, 1.1, 0.0015);
  const res = analyzeCandles(candles, { durationSec: 'auto', strictFilter: true, now: new Date(1700000000000) });
  assert.equal(res.direction, 'BUY');
  assert.equal(res.actionLabel, 'GO FOR UP');
  assert.equal(res.m5Bias, 'BUY');
  assert.ok(res.confidence >= 54 && res.confidence <= 91);
});

test('analyzer returns SELL on clear M1+M5 bearish downtrend', () => {
  const candles = makeTrendCandles(90, 1.5, -0.0015);
  const res = analyzeCandles(candles, { durationSec: 60, strictFilter: true, now: new Date(1700000000000) });
  assert.equal(res.direction, 'SELL');
  assert.equal(res.actionLabel, 'GO FOR DOWN');
  assert.equal(res.m5Bias, 'SELL');
  assert.equal(res.durationLabel, '1 min');
});

test('strict filter emits WAIT when M1 reverses against M5 trend', () => {
  const m5Up = makeTrendCandles(80, 1.1, 0.0015);
  const lastPrice = m5Up[m5Up.length - 1].close;
  const m1Pullback = makeTrendCandles(5, lastPrice, -0.003);
  const combined = [...m5Up, ...m1Pullback];
  const res = analyzeCandles(combined, { strictFilter: true, now: new Date(1700000000000) });
  assert.equal(res.direction, 'WAIT');
});

test('backtestStrategy computes win/loss metrics on historical candles', () => {
  const candles = makeTrendCandles(90, 1.1, 0.0015);
  const bt = backtestStrategy(candles, { strictFilter: true, expiryBars: 1 });
  assert.ok(bt.totalTrades > 10);
  assert.ok(bt.winRatePct !== null && bt.winRatePct > 50);
});

test('ema and rsi stay in valid ranges', () => {
  const values = Array.from({ length: 30 }, (_, i) => 100 + Math.sin(i / 3) * 2);
  const e = ema(values, 9);
  assert.equal(e.length, values.length);
  const r = rsi(values, 14);
  assert.ok(r >= 0 && r <= 100);
});
