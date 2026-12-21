export function ema(values, period) {
  if (!values.length) return [];
  const k = 2 / (period + 1);
  const out = [values[0]];
  for (let i = 1; i < values.length; i++) {
    out.push(values[i] * k + out[i - 1] * (1 - k));
  }
  return out;
}

export function rsi(values, period = 14) {
  if (values.length <= period) return 50;
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= period; i++) {
    const diff = values[i] - values[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  let avgGain = gains / period;
  let avgLoss = losses / period;
  for (let i = period + 1; i < values.length; i++) {
    const diff = values[i] - values[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

export function macd(values) {
  if (values.length < 26) {
    return { line: 0, signal: 0, histogram: 0, prevHistogram: 0 };
  }
  const ema12 = ema(values, 12);
  const ema26 = ema(values, 26);
  const macdSeries = ema12.map((v, i) => v - ema26[i]);
  const signalSeries = ema(macdSeries, 9);
  const last = macdSeries.length - 1;
  return {
    line: macdSeries[last],
    signal: signalSeries[last],
    histogram: macdSeries[last] - signalSeries[last],
    prevHistogram: macdSeries[last - 1] - signalSeries[last - 1],
  };
}

export function bollingerBands(values, period = 20, mult = 2) {
  const slice = values.slice(-period);
  if (!slice.length) return { mid: 0, upper: 0, lower: 0, widthPct: 0 };
  const mid = slice.reduce((a, b) => a + b, 0) / slice.length;
  const variance = slice.reduce((acc, v) => acc + (v - mid) ** 2, 0) / slice.length;
  const sd = Math.sqrt(variance);
  const upper = mid + mult * sd;
  const lower = mid - mult * sd;
  const widthPct = mid > 0 ? ((upper - lower) / mid) * 100 : 0;
  return { mid, upper, lower, widthPct };
}

export function formatEntryTime(date = new Date(), durationSec = 60) {
  const nowMs = date.getTime();
  const stepMs = durationSec >= 300 ? 60_000 : 60_000;
  const nextMinuteMs = Math.ceil((nowMs + 4000) / stepMs) * stepMs;
  const entryDate = new Date(nextMinuteMs);
  const secondsToEntry = Math.max(1, Math.round((nextMinuteMs - nowMs) / 1000));
  const entryTimeText = entryDate.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  return { entryTimeText, secondsToEntry, entryTimestamp: nextMinuteMs };
}

export function formatDurationLabel(durationSec) {
  if (durationSec < 60) return `${durationSec} sec`;
  return `${Math.round(durationSec / 60)} min`;
}

/**
 * Analyze OHLC candles and produce a structured UP/DOWN signal with recommended expiry duration.
 */
export function analyzeCandles(candles, options = {}) {
  const closes = candles.map((c) => c.close);
  const lastCandle = candles[candles.length - 1];
  const prevCandle = candles[candles.length - 2] || lastCandle;

  const ema9Series = ema(closes, 9);
  const ema21Series = ema(closes, 21);
  const ema9 = ema9Series[ema9Series.length - 1];
  const ema21 = ema21Series[ema21Series.length - 1];
  const prevEma9 = ema9Series[ema9Series.length - 2] ?? ema9;
  const prevEma21 = ema21Series[ema21Series.length - 2] ?? ema21;

  const rsiVal = rsi(closes, 14);
  const macdVal = macd(closes);
  const bb = bollingerBands(closes, 20, 2);

  let bullScore = 0;
  let bearScore = 0;
  const reasons = [];

  const lastBody = lastCandle.close - lastCandle.open;
  const prevBody = prevCandle.close - prevCandle.open;

  // 1. EMA trend, slope & crossover
  if (ema9 > ema21) {
    bullScore += 28;
    if (ema9 > prevEma9) bullScore += 8;
    if (prevEma9 <= prevEma21) {
      bullScore += 14;
      reasons.push('EMA 9/21 bullish crossover');
    } else {
      reasons.push('EMA 9 above EMA 21 uptrend');
    }
  } else if (ema9 < ema21) {
    bearScore += 28;
    if (ema9 < prevEma9) bearScore += 8;
    if (prevEma9 >= prevEma21) {
      bearScore += 14;
      reasons.push('EMA 9/21 bearish crossover');
    } else {
      reasons.push('EMA 9 below EMA 21 downtrend');
    }
  }

  // 2. RSI momentum vs confirmed reversal
  if (rsiVal <= 30 && lastBody > 0) {
    bullScore += 26;
    reasons.push(`RSI(14) ${rsiVal.toFixed(1)} oversold bounce`);
  } else if (rsiVal >= 70 && lastBody < 0) {
    bearScore += 26;
    reasons.push(`RSI(14) ${rsiVal.toFixed(1)} overbought rejection`);
  } else if (rsiVal > 53) {
    bullScore += 16;
    reasons.push(`RSI(14) ${rsiVal.toFixed(1)} bullish momentum`);
  } else if (rsiVal < 47) {
    bearScore += 16;
    reasons.push(`RSI(14) ${rsiVal.toFixed(1)} bearish momentum`);
  }

  // 3. MACD trend & histogram direction
  if (macdVal.histogram > 0) {
    bullScore += macdVal.histogram >= macdVal.prevHistogram ? 20 : 12;
    reasons.push('MACD bullish momentum');
  } else if (macdVal.histogram < 0) {
    bearScore += macdVal.histogram <= macdVal.prevHistogram ? 20 : 12;
    reasons.push('MACD bearish momentum');
  }

  // 4. Bollinger Band confirmed reversal vs mid-band bias & candle momentum
  const price = lastCandle.close;
  if (price <= bb.lower && lastBody > 0) {
    bullScore += 16;
    reasons.push('Bounce from lower Bollinger Band');
  } else if (price >= bb.upper && lastBody < 0) {
    bearScore += 16;
    reasons.push('Rejection at upper Bollinger Band');
  } else if (price > bb.mid) {
    bullScore += 8;
  } else if (price < bb.mid) {
    bearScore += 8;
  }

  if (lastBody > 0 && prevBody > 0) {
    bullScore += 10;
  } else if (lastBody < 0 && prevBody < 0) {
    bearScore += 10;
  }

  const direction = bullScore >= bearScore ? 'BUY' : 'SELL';
  const total = Math.max(1, bullScore + bearScore);
  const spread = Math.abs(bullScore - bearScore);
  const confidence = Math.min(93, Math.max(56, Math.round(54 + (spread / total) * 44)));

  // Pick recommended expiry duration if set to 'auto'
  let recommendedSec = 60;
  if (options.durationSec && options.durationSec !== 'auto') {
    recommendedSec = Number(options.durationSec);
  } else {
    if (confidence >= 82 && (rsiVal <= 32 || rsiVal >= 68)) {
      recommendedSec = 60; // sharp reversal -> 1 min
    } else if (confidence >= 76 && spread >= 25) {
      recommendedSec = 180; // strong trend -> 3 min
    } else if (bb.widthPct < 0.25) {
      recommendedSec = 300; // low volatility -> 5 min
    } else {
      recommendedSec = 120; // moderate -> 2 min
    }
  }

  const timing = formatEntryTime(options.now || new Date(), recommendedSec);

  return {
    direction,
    actionLabel: direction === 'BUY' ? 'GO FOR UP' : 'GO FOR DOWN',
    recommendedSec,
    durationLabel: formatDurationLabel(recommendedSec),
    entryTimeText: timing.entryTimeText,
    secondsToEntry: timing.secondsToEntry,
    confidence,
    price,
    ema9Series,
    ema21Series,
    indicators: {
      ema9,
      ema21,
      rsi: rsiVal,
      macdHist: macdVal.histogram,
      bbUpper: bb.upper,
      bbLower: bb.lower,
    },
    reasons: reasons.slice(0, 3),
  };
}
