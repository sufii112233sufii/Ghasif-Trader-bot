const candleCache = new Map();
let fxCache = { ts: 0, rates: null };

async function fetchJson(url, timeoutMs = 5000) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetch(url, controller ? { signal: controller.signal } : undefined);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeRng(seed) {
  let s = seed || 1;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function advanceTick(pair, candles) {
  if (!candles?.length) return candles;
  const nowSec = Math.floor(Date.now() / 1000);
  const currentMinute = Math.floor(nowSec / 60) * 60;
  const last = candles[candles.length - 1];
  const lastMinute = Math.floor(last.time / 60) * 60;
  const stepVol = Math.max(last.close * 0.0007, 10 ** -(pair.digits || 4));
  const delta = (Math.random() - 0.495) * stepVol * 1.4;
  const nextClose = Number(Math.max(last.close * 0.5, last.close + delta).toFixed(pair.digits));

  if (currentMinute > lastMinute) {
    candles.push({
      time: currentMinute,
      open: last.close,
      high: Math.max(last.close, nextClose),
      low: Math.min(last.close, nextClose),
      close: nextClose,
    });
    if (candles.length > 140) candles.shift();
  } else {
    last.close = nextClose;
    last.high = Number(Math.max(last.high, nextClose).toFixed(pair.digits));
    last.low = Number(Math.min(last.low, nextClose).toFixed(pair.digits));
  }
  return candles;
}

function buildSimulatedCandles(pair, count = 120, anchorPrice = null) {
  const existing = candleCache.get(pair.id);
  if (existing && existing.candles.length >= count) {
    return advanceTick(pair, existing.candles);
  }

  const startPrice = anchorPrice || pair.basePrice || 1.0;
  const bucket = Math.floor(Date.now() / 60_000);
  const rng = makeRng(hashSeed(pair.id) ^ bucket);
  const vol = startPrice * 0.0016;
  const candles = [];
  let price = startPrice * (0.994 + rng() * 0.012);
  const nowMinute = Math.floor(Date.now() / 60_000) * 60;

  for (let i = count - 1; i >= 0; i--) {
    const wave = Math.sin((bucket - i) * 0.28 + (hashSeed(pair.id) % 7)) * vol * 0.85;
    const drift = (rng() - 0.495) * vol * 1.7 + wave;
    const open = price;
    const close = Math.max(startPrice * 0.5, open + drift);
    const wickUp = rng() * vol * 0.85;
    const wickDown = rng() * vol * 0.85;
    const high = Math.max(open, close) + wickUp;
    const low = Math.min(open, close) - wickDown;
    candles.push({
      time: nowMinute - i * 60,
      open: Number(open.toFixed(pair.digits)),
      high: Number(high.toFixed(pair.digits)),
      low: Number(low.toFixed(pair.digits)),
      close: Number(close.toFixed(pair.digits)),
    });
    price = close;
  }

  candleCache.set(pair.id, { candles });
  return candles;
}

async function fetchBinanceKlines(symbol, interval = '1m', limit = 120) {
  const url = `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${limit}`;
  const rows = await fetchJson(url, 4500);
  if (!Array.isArray(rows) || !rows.length) throw new Error('Empty Binance klines');
  return rows.map((r) => ({
    time: Math.floor(r[0] / 1000),
    open: Number(r[1]),
    high: Number(r[2]),
    low: Number(r[3]),
    close: Number(r[4]),
  }));
}

async function fetchCoinbaseCandles(productId, limit = 120) {
  const url = `https://api.exchange.coinbase.com/products/${encodeURIComponent(productId)}/candles?granularity=60`;
  const rows = await fetchJson(url, 5000);
  if (!Array.isArray(rows) || !rows.length) throw new Error('Empty Coinbase candles');
  // Coinbase returns [time, low, high, open, close, volume] newest first
  return rows
    .slice(0, limit)
    .reverse()
    .map((r) => ({
      time: Number(r[0]),
      low: Number(r[1]),
      high: Number(r[2]),
      open: Number(r[3]),
      close: Number(r[4]),
    }));
}

async function fetchFxRate(base, quote) {
  const now = Date.now();
  if (!fxCache.rates || now - fxCache.ts > 45_000) {
    try {
      const data = await fetchJson('https://open.er-api.com/v6/latest/USD', 4500);
      if (data?.rates) fxCache = { ts: now, rates: data.rates };
    } catch {
      const data = await fetchJson('https://api.frankfurter.dev/v1/latest?base=USD', 4500);
      if (data?.rates) fxCache = { ts: now, rates: { USD: 1, ...data.rates } };
    }
  }
  const usdToBase = base === 'USD' ? 1 : fxCache.rates?.[base];
  const usdToQuote = quote === 'USD' ? 1 : fxCache.rates?.[quote];
  if (!usdToBase || !usdToQuote) throw new Error(`Missing rate for ${base}/${quote}`);
  return usdToQuote / usdToBase;
}

/**
 * Fetch 120 M1 candles for multi-timeframe (M1 + M5) analysis and backtesting.
 */
export async function getPairCandles(pair) {
  if (pair.binanceSymbol) {
    try {
      const candles = await fetchBinanceKlines(pair.binanceSymbol, '1m', 120);
      return {
        candles,
        feedMode: pair.otc ? 'LIVE BINANCE REF' : 'LIVE BINANCE',
        isLive: true,
      };
    } catch {
      // Fallback to Coinbase Exchange
    }
  }

  if (pair.coinbaseProduct) {
    try {
      const candles = await fetchCoinbaseCandles(pair.coinbaseProduct, 120);
      return {
        candles,
        feedMode: pair.otc ? 'LIVE COINBASE REF' : 'LIVE COINBASE',
        isLive: true,
      };
    } catch {
      // Fallback to simulated series if offline
    }
  }

  if (pair.fx && !pair.otc) {
    try {
      const spot = await fetchFxRate(pair.fx[0], pair.fx[1]);
      const candles = buildSimulatedCandles(pair, 120, spot);
      const last = candles[candles.length - 1];
      last.close = Number(spot.toFixed(pair.digits));
      last.high = Math.max(last.high, last.close);
      last.low = Math.min(last.low, last.close);
      return {
        candles,
        feedMode: 'LIVE FX SPOT',
        isLive: true,
      };
    } catch {
      // Fallback below
    }
  }

  return {
    candles: buildSimulatedCandles(pair, 120),
    feedMode: pair.otc ? 'SIMULATED OTC' : 'OFFLINE SIM',
    isLive: false,
  };
}

/**
 * Advance the active candle locally by one live micro-tick (for 1s ticker display).
 */
export function tickLiveCandle(pair, candles) {
  if (!candles?.length) return candles;
  return advanceTick(pair, candles);
}
