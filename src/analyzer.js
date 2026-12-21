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

/**
 * Aggregate 1-minute candles into higher timeframe bars (e.g. 5-minute candles).
 */
export function aggregateCandles(candles1m, groupSize = 5) {
  if (!candles1m?.length) return [];
  const out = [];
  for (let i = 0; i + groupSize <= candles1m.length; i += groupSize) {
    const chunk = candles1m.slice(i, i + groupSize);
    out.push({
      time: chunk[0].time,
      open: chunk[0].open,
      high: Math.max(...chunk.map((c) => c.high)),
      low: Math.min(...chunk.map((c) => c.low)),
      close: chunk[chunk.length - 1].close,
    });
  }
  return out;
}

export function formatEntryTime(date = new Date()) {
  const nowMs = date.getTime();
  const nextMinuteMs = Math.ceil((nowMs + 3000) / 60_000) * 60_000;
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

function scoreTimeframe(candles) {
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

  if (macdVal.histogram > 0) {
    bullScore += macdVal.histogram >= macdVal.prevHistogram ? 20 : 12;
    reasons.push('MACD bullish momentum');
  } else if (macdVal.histogram < 0) {
    bearScore += macdVal.histogram <= macdVal.prevHistogram ? 20 : 12;
    reasons.push('MACD bearish momentum');
  }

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

  if (lastBody > 0 && prevBody > 0) bullScore += 10;
  else if (lastBody < 0 && prevBody < 0) bearScore += 10;

  const spread = Math.abs(bullScore - bearScore);
  const direction = bullScore >= bearScore ? 'BUY' : 'SELL';
  return {
    direction,
    bullScore,
    bearScore,
    spread,
    price,
    ema9Series,
    ema21Series,
    bb,
    indicators: {
      ema9,
      ema21,
      rsi: rsiVal,
      macdHist: macdVal.histogram,
      bbUpper: bb.upper,
      bbLower: bb.lower,
    },
    reasons,
  };
}

/**
 * Multi-timeframe M1 + M5 confluence analyzer.
 * Emits WAIT when strictFilter is enabled and M1/M5 conflict or setup is weak.
 */
export function analyzeCandles(candles1m, options = {}) {
  const strictFilter = options.strictFilter !== false;
  const m1 = scoreTimeframe(candles1m);

  const m5Candles = aggregateCandles(candles1m, 5);
  const hasM5 = m5Candles.length >= 10;
  const m5 = hasM5 ? scoreTimeframe(m5Candles) : null;
  const m5Bias = m5 ? (m5.spread >= 10 ? m5.direction : 'NEUTRAL') : 'NEUTRAL';

  let direction = m1.direction;
  let aligned = true;
  const reasons = [...m1.reasons.slice(0, 2)];

  if (hasM5 && m5Bias !== 'NEUTRAL') {
    if (m5Bias === m1.direction) {
      reasons.push(`M5 trend confirms ${m1.direction}`);
    } else {
      aligned = false;
      reasons.push(`M1 (${m1.direction}) conflicts with M5 (${m5Bias})`);
    }
  }

  const total = Math.max(1, m1.bullScore + m1.bearScore);
  let confidence = Math.min(89, Math.max(54, Math.round(52 + (m1.spread / total) * 38)));
  if (aligned && hasM5 && m5Bias !== 'NEUTRAL') {
    confidence = Math.min(91, confidence + 4);
  }

  if (strictFilter && (!aligned || m1.spread < 18)) {
    direction = 'WAIT';
  }

  let recommendedSec = 60;
  if (options.durationSec && options.durationSec !== 'auto') {
    recommendedSec = Number(options.durationSec);
  } else if (m1.spread >= 38 && (m1.indicators.rsi <= 32 || m1.indicators.rsi >= 68)) {
    recommendedSec = 60;
  } else if (aligned && m1.spread >= 30) {
    recommendedSec = 180;
  } else if (m1.bb.widthPct < 0.25) {
    recommendedSec = 300;
  } else {
    recommendedSec = 120;
  }

  const timing = formatEntryTime(options.now || new Date());
  const actionLabel =
    direction === 'BUY'
      ? 'GO FOR UP'
      : direction === 'SELL'
        ? 'GO FOR DOWN'
        : 'WAIT • NO CLEAR SETUP';

  return {
    direction,
    rawDirection: m1.direction,
    m5Bias,
    aligned,
    actionLabel,
    recommendedSec,
    durationLabel: formatDurationLabel(recommendedSec),
    entryTimeText: timing.entryTimeText,
    entryTimestamp: timing.entryTimestamp,
    secondsToEntry: timing.secondsToEntry,
    confidence,
    price: m1.price,
    ema9Series: m1.ema9Series,
    ema21Series: m1.ema21Series,
    indicators: m1.indicators,
    reasons: reasons.slice(0, 3),
  };
}

/**
 * Walk-forward backtest on historical M1 candles (zero lookahead bias).
 */
export function backtestStrategy(candles1m, options = {}) {
  const strictFilter = options.strictFilter !== false;
  const expiryBars = options.expiryBars || 1;
  if (!candles1m || candles1m.length < 40) {
    return { wins: 0, losses: 0, skipped: 0, totalTrades: 0, winRatePct: null };
  }

  let wins = 0;
  let losses = 0;
  let skipped = 0;
  const startIdx = Math.max(30, candles1m.length - 80);

  for (let i = startIdx; i < candles1m.length - expiryBars; i++) {
    const slice = candles1m.slice(0, i + 1);
    const sig = analyzeCandles(slice, { strictFilter });
    if (sig.direction === 'WAIT') {
      skipped++;
      continue;
    }
    const entryClose = candles1m[i].close;
    const expiryClose = candles1m[i + expiryBars].close;
    if (expiryClose === entryClose) {
      skipped++;
      continue;
    }
    const won =
      (sig.direction === 'BUY' && expiryClose > entryClose) ||
      (sig.direction === 'SELL' && expiryClose < entryClose);
    if (won) wins++;
    else losses++;
  }

  const totalTrades = wins + losses;
  const winRatePct = totalTrades >= 3 ? Math.round((wins / totalTrades) * 100) : null;
  return { wins, losses, skipped, totalTrades, winRatePct };
}
