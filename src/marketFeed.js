const candleCache = new Map();
let fxCache = { ts: 0, rates: null };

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

function buildSimulatedCandles(pair, count = 48, anchorPrice = null) {
  const bucket = Math.floor(Date.now() / 60_000);
  const existing = candleCache.get(pair.id);
  if (existing && existing.bucket === bucket && existing.candles.length >= count) {
    // Micro-tick last candle close slightly for live movement feel
    const last = existing.candles[existing.candles.length - 1];
    const jitter = (Math.random() - 0.5) * (last.close * 0.0005);
    last.close = Number((last.close + jitter).toFixed(pair.digits));
    last.high = Math.max(last.high, last.close);
    last.low = Math.min(last.low, last.close);
    return existing.candles;
  }

  const startPrice = anchorPrice || pair.basePrice || 1.0;
  const rng = makeRng(hashSeed(pair.id) ^ bucket);
  const vol = startPrice * 0.0014;
  const candles = [];
  let price = startPrice * (0.996 + rng() * 0.008);
  const nowSec = Math.floor(Date.now() / 1000);

  for (let i = count - 1; i >= 0; i--) {
    const wave = Math.sin((bucket - i) * 0.35 + (hashSeed(pair.id) % 7)) * vol * 0.7;
    const drift = (rng() - 0.49) * vol * 1.6 + wave;
    const open = price;
    const close = Math.max(startPrice * 0.5, open + drift);
    const wickUp = rng() * vol * 0.9;
    const wickDown = rng() * vol * 0.9;
    const high = Math.max(open, close) + wickUp;
    const low = Math.min(open, close) - wickDown;
    candles.push({
      time: nowSec - i * 60,
      open: Number(open.toFixed(pair.digits)),
      high: Number(high.toFixed(pair.digits)),
      low: Number(low.toFixed(pair.digits)),
      close: Number(close.toFixed(pair.digits)),
    });
    price = close;
  }

  candleCache.set(pair.id, { bucket, candles });
  return candles;
}

async function fetchBinanceKlines(symbol, interval = '1m', limit = 48) {
  const url = `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${limit}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
  if (!res.ok) throw new Error(`Binance HTTP ${res.status}`);
  const rows = await res.json();
  return rows.map((r) => ({
    time: Math.floor(r[0] / 1000),
    open: Number(r[1]),
    high: Number(r[2]),
    low: Number(r[3]),
    close: Number(r[4]),
  }));
}

async function fetchFxRate(base, quote) {
  const now = Date.now();
  if (!fxCache.rates || now - fxCache.ts > 60_000) {
    const res = await fetch('https://open.er-api.com/v6/latest/USD', {
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) throw new Error(`FX API HTTP ${res.status}`);
    const data = await res.json();
    if (!data?.rates) throw new Error('Missing FX rates');
    fxCache = { ts: now, rates: data.rates };
  }
  const usdToBase = base === 'USD' ? 1 : fxCache.rates[base];
  const usdToQuote = quote === 'USD' ? 1 : fxCache.rates[quote];
  if (!usdToBase || !usdToQuote) throw new Error(`Missing rate for ${base}/${quote}`);
  return usdToQuote / usdToBase;
}

/**
 * Fetch candles for a pair. Uses live public feeds where available (Crypto/FX)
 * and transparently labels OTC/synthetic pairs as SIMULATED OTC.
 */
export async function getPairCandles(pair, interval = '1m') {
  if (pair.binanceSymbol) {
    try {
      const candles = await fetchBinanceKlines(pair.binanceSymbol, interval, 48);
      return {
        candles,
        feedMode: pair.otc ? 'LIVE CRYPTO REF' : 'LIVE',
        isLive: true,
      };
    } catch {
      // Fallback to simulated series if offline
    }
  }

  if (pair.fx && !pair.otc) {
    try {
      const spot = await fetchFxRate(pair.fx[0], pair.fx[1]);
      const candles = buildSimulatedCandles(pair, 48, spot);
      candles[candles.length - 1].close = Number(spot.toFixed(pair.digits));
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
    candles: buildSimulatedCandles(pair, 48),
    feedMode: pair.otc ? 'SIMULATED OTC' : 'OFFLINE SIM',
    isLive: false,
  };
}
