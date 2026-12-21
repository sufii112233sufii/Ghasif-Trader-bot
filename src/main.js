import './style.css';
import { CATEGORIES, PAIRS } from './pairs.js';
import { getPairCandles, tickLiveCandle } from './marketFeed.js';
import { analyzeCandles, backtestStrategy } from './analyzer.js';
import { renderCandlestickChart } from './chart.js';

const FAV_KEY = 'ghasif_fav_pairs_v1';

function loadFavorites() {
  try {
    return new Set(JSON.parse(localStorage.getItem(FAV_KEY) || '[]'));
  } catch {
    return new Set();
  }
}

function saveFavorites(set) {
  try {
    localStorage.setItem(FAV_KEY, JSON.stringify([...set]));
  } catch {
    // ignore storage errors
  }
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Default to a real live Crypto pair so real live data works immediately on open
const state = {
  pair: PAIRS.find((p) => p.id === 'BTC_USD') || PAIRS[0],
  durationSec: 'auto',
  strictFilter: true,
  category: 'CURRENCIES',
  favOnly: false,
  search: '',
  favorites: loadFavorites(),
  autoRefresh: false,
  autoTimer: null,
  latestAnalysis: null,
  latestCandles: [],
  latestFeedInfo: null,
  history: [],
  isAnalyzing: false,
};

const el = (id) => document.getElementById(id);

function renderPairTrigger() {
  el('pairTriggerFlags').textContent = state.pair.flags;
  el('pairTriggerName').textContent = state.pair.name;
  el('pairTriggerPayout').textContent = `Profit 1+ min: ${state.pair.p1}% • 5+ min: ${state.pair.p5}%`;
}

function renderHistory() {
  const wins = state.history.filter((h) => h.status === 'WIN').length;
  const losses = state.history.filter((h) => h.status === 'LOSS').length;
  const total = wins + losses;
  const pct = total ? ` (${Math.round((wins / total) * 100)}%)` : '';
  el('sessionStats').textContent = `${wins}W / ${losses}L${pct}`;

  const list = el('historyList');
  list.replaceChildren();
  if (!state.history.length) {
    const note = document.createElement('div');
    note.className = 'scan-note';
    note.textContent = 'BUY/SELL signals yahan expiry ke baad automatic WIN / LOSS track honge.';
    list.appendChild(note);
    return;
  }

  state.history.slice(0, 6).forEach((item) => {
    const row = document.createElement('div');
    row.className = 'history-row';

    const left = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = `${item.pairName} • ${item.direction} (${item.durationLabel})`;
    const sub = document.createElement('small');
    sub.textContent = `Entry ${item.entryTimeText} @ ${item.entryPrice.toFixed(item.digits)}`;
    left.append(title, sub);

    const pill = document.createElement('span');
    if (item.status === 'PENDING') {
      const rem = Math.max(0, Math.ceil((item.expiryMs - Date.now()) / 1000));
      pill.className = 'res-pill wait';
      pill.textContent = `OPEN ${rem}s`;
    } else if (item.status === 'WIN') {
      pill.className = 'res-pill win';
      pill.textContent = 'WIN ✓';
    } else {
      pill.className = 'res-pill loss';
      pill.textContent = 'LOSS ✗';
    }

    row.append(left, pill);
    list.appendChild(row);
  });
}

function recordSignal(analysis) {
  if (analysis.direction !== 'BUY' && analysis.direction !== 'SELL') return;
  const duplicate = state.history.find(
    (h) =>
      h.pairId === state.pair.id &&
      h.entryTimestamp === analysis.entryTimestamp &&
      h.direction === analysis.direction,
  );
  if (duplicate) return;

  state.history.unshift({
    pairId: state.pair.id,
    pairName: state.pair.name,
    digits: state.pair.digits,
    direction: analysis.direction,
    durationLabel: analysis.durationLabel,
    entryTimeText: analysis.entryTimeText,
    entryTimestamp: analysis.entryTimestamp,
    expiryMs: Date.now() + analysis.recommendedSec * 1000,
    entryPrice: analysis.price,
    status: 'PENDING',
  });
  if (state.history.length > 20) state.history.pop();
  renderHistory();
}

function renderAnalysis(analysis, candles, feedInfo, backtest) {
  state.latestAnalysis = analysis;
  state.latestCandles = candles;
  state.latestFeedInfo = feedInfo;

  const hero = el('signalHero');
  hero.classList.remove('is-buy', 'is-sell');
  if (analysis.direction === 'BUY') hero.classList.add('is-buy');
  else if (analysis.direction === 'SELL') hero.classList.add('is-sell');

  el('orbArrow').textContent =
    analysis.direction === 'BUY' ? '↑' : analysis.direction === 'SELL' ? '↓' : '⏸';
  el('orbWord').textContent = analysis.direction;
  el('signalSub').textContent = analysis.actionLabel;
  el('scanStepText').textContent =
    analysis.direction === 'WAIT'
      ? 'M1 aur M5 alignment ka intezar karein (Strict Filter active)'
      : `Scanned ${candles.length} M1 bars • M5 ${analysis.m5Bias}`;

  el('valEntry').textContent = analysis.entryTimeText;
  el('valCountdown').textContent = `In ${analysis.secondsToEntry}s`;
  el('valDuration').textContent = analysis.durationLabel;
  el('valDurationMode').textContent = state.durationSec === 'auto' ? 'Auto best' : 'Manual';
  el('valConfidence').textContent = `${analysis.confidence}%`;
  el('valBias').textContent = `M5: ${analysis.m5Bias}`;

  el('cardFlags').textContent = state.pair.flags;
  el('cardPairName').textContent = state.pair.name;
  el('cardTimestamp').textContent = new Date().toLocaleTimeString();

  const badge = el('feedBadge');
  badge.textContent = `● ${feedInfo.feedMode}`;
  badge.classList.toggle('sim', !feedInfo.isLive);

  el('chartPrice').textContent = analysis.price.toFixed(state.pair.digits);
  renderCandlestickChart(el('chartCanvas'), candles, analysis, state.pair.digits);

  el('backtestSummary').textContent =
    backtest.winRatePct !== null
      ? `${backtest.winRatePct}% (${backtest.wins}W / ${backtest.losses}L • ${backtest.skipped} skipped)`
      : `Not enough signals (${backtest.wins}W / ${backtest.losses}L)`;

  const indRow = el('indRow');
  indRow.replaceChildren();
  [
    `RSI(14): ${analysis.indicators.rsi.toFixed(1)}`,
    `EMA9: ${analysis.indicators.ema9.toFixed(state.pair.digits)}`,
    `EMA21: ${analysis.indicators.ema21.toFixed(state.pair.digits)}`,
    `MACD: ${analysis.indicators.macdHist >= 0 ? '+' : ''}${analysis.indicators.macdHist.toFixed(5)}`,
  ].forEach((text) => {
    const span = document.createElement('span');
    span.className = 'ind-pill';
    span.textContent = text;
    indRow.appendChild(span);
  });

  const reasonList = el('reasonList');
  reasonList.replaceChildren();
  const items = analysis.reasons.length ? analysis.reasons : ['Multi-indicator momentum check'];
  items.forEach((r) => {
    const li = document.createElement('li');
    li.textContent = r;
    reasonList.appendChild(li);
  });

  recordSignal(analysis);
}

async function runAnalysis() {
  if (state.isAnalyzing) return;
  state.isAnalyzing = true;
  const btn = el('btnAnalyze');
  const stepEl = el('scanStepText');
  btn.disabled = true;
  btn.textContent = 'Scanning...';
  stepEl.textContent = `1/3 Fetching ${state.pair.name} candles...`;

  try {
    const [feedInfo] = await Promise.all([getPairCandles(state.pair), wait(220)]);
    stepEl.textContent = '2/3 Checking M1 + M5 confluence...';
    await wait(160);

    const analysis = analyzeCandles(feedInfo.candles, {
      durationSec: state.durationSec,
      strictFilter: state.strictFilter,
    });

    stepEl.textContent = '3/3 Running 80-bar historical backtest...';
    const expiryBars = analysis.recommendedSec >= 180 ? 2 : 1;
    const backtest = backtestStrategy(feedInfo.candles, {
      strictFilter: state.strictFilter,
      expiryBars,
    });
    await wait(120);

    renderAnalysis(analysis, feedInfo.candles, feedInfo, backtest);
  } catch (err) {
    stepEl.textContent = `Scan error: ${err?.message || 'Unable to fetch data'}`;
  } finally {
    state.isAnalyzing = false;
    btn.disabled = false;
    btn.textContent = 'Analyze Pair';
  }
}

function startLiveTicker() {
  setInterval(() => {
    const now = Date.now();

    // Update entry countdown
    if (state.latestAnalysis) {
      const sec = Math.max(0, Math.round((state.latestAnalysis.entryTimestamp - now) / 1000));
      el('valCountdown').textContent = sec > 0 ? `In ${sec}s` : 'Enter now';
      el('cardTimestamp').textContent = new Date(now).toLocaleTimeString();
    }

    // Live micro-tick for OTC / FX candles so chart & price visibly move every second
    if (state.latestCandles.length && !state.isAnalyzing && state.latestFeedInfo && !state.pair.binanceSymbol) {
      tickLiveCandle(state.pair, state.latestCandles);
      const lastPrice = state.latestCandles[state.latestCandles.length - 1].close;
      el('chartPrice').textContent = lastPrice.toFixed(state.pair.digits);
      if (state.latestAnalysis) {
        renderCandlestickChart(el('chartCanvas'), state.latestCandles, state.latestAnalysis, state.pair.digits);
      }
    }

    // Settle any pending Demo tracker items when expiry completes
    let settled = false;
    const currentPrice = state.latestCandles.length
      ? state.latestCandles[state.latestCandles.length - 1].close
      : null;

    state.history.forEach((item) => {
      if (item.status === 'PENDING' && now >= item.expiryMs && item.pairId === state.pair.id && currentPrice !== null) {
        item.status =
          (item.direction === 'BUY' && currentPrice > item.entryPrice) ||
          (item.direction === 'SELL' && currentPrice < item.entryPrice)
            ? 'WIN'
            : 'LOSS';
        settled = true;
      }
    });

    if (settled || state.history.some((h) => h.status === 'PENDING')) {
      renderHistory();
    }
  }, 1000);
}

function renderCatTabs() {
  const container = el('catTabs');
  container.replaceChildren();
  CATEGORIES.forEach((cat) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `cat-tab ${state.category === cat ? 'active' : ''}`;
    b.textContent = cat;
    b.addEventListener('click', () => {
      state.category = cat;
      renderCatTabs();
      renderPairList();
    });
    container.appendChild(b);
  });
}

function renderPairList() {
  el('favCount').textContent = String(state.favorites.size);
  el('btnFavFilter').classList.toggle('active', state.favOnly);

  const list = el('pairList');
  list.replaceChildren();
  const q = state.search.trim().toLowerCase();

  const filtered = PAIRS.filter((p) => {
    if (p.category !== state.category && !q) return false;
    if (state.favOnly && !state.favorites.has(p.id)) return false;
    if (q && !p.name.toLowerCase().includes(q)) return false;
    return true;
  });

  if (!filtered.length) {
    const empty = document.createElement('div');
    empty.className = 'scan-note';
    empty.textContent = 'Koi matching pair nahi mila.';
    list.appendChild(empty);
    return;
  }

  filtered.forEach((p) => {
    const row = document.createElement('div');
    row.className = 'pair-row';

    const left = document.createElement('div');
    left.className = 'pair-row-left';

    const star = document.createElement('button');
    star.type = 'button';
    star.className = `star-btn ${state.favorites.has(p.id) ? 'fav' : ''}`;
    star.textContent = '★';
    star.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (state.favorites.has(p.id)) state.favorites.delete(p.id);
      else state.favorites.add(p.id);
      saveFavorites(state.favorites);
      renderPairList();
    });

    const flag = document.createElement('span');
    flag.className = 'pair-flags';
    flag.textContent = p.flags;

    const info = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'pair-row-title';
    title.textContent = p.name;

    const sub = document.createElement('div');
    sub.className = 'pair-row-sub';
    sub.textContent = `Profit 1+ min ${p.p1}% • 5+ min ${p.p5}%`;

    info.append(title, sub);
    left.append(star, flag, info);

    const tag = document.createElement('span');
    tag.className = `live-pill ${p.otc ? 'sim' : ''}`;
    tag.textContent = p.otc ? 'OTC SIM' : 'LIVE';

    row.append(left, tag);
    row.addEventListener('click', () => {
      state.pair = p;
      el('pairsModal').classList.add('hidden');
      renderPairTrigger();
      runAnalysis();
    });
    list.appendChild(row);
  });
}

async function openScanAll() {
  el('scanModal').classList.remove('hidden');
  const list = el('scanList');
  list.replaceChildren();

  const loading = document.createElement('div');
  loading.className = 'scan-note';
  loading.textContent = 'Tamam pairs par M1 + M5 scan aur backtest chal raha hai...';
  list.appendChild(loading);

  const results = await Promise.all(
    PAIRS.map(async (pair) => {
      const feed = await getPairCandles(pair);
      const analysis = analyzeCandles(feed.candles, {
        durationSec: state.durationSec,
        strictFilter: state.strictFilter,
      });
      const bt = backtestStrategy(feed.candles, { strictFilter: state.strictFilter });
      return { pair, analysis, bt };
    }),
  );

  // Rank BUY/SELL ahead of WAIT, then by backtest winRate & confidence
  results.sort((a, b) => {
    const aActive = a.analysis.direction === 'WAIT' ? 0 : 1;
    const bActive = b.analysis.direction === 'WAIT' ? 0 : 1;
    if (aActive !== bActive) return bActive - aActive;
    const aScore = (a.bt.winRatePct ?? 50) + a.analysis.confidence;
    const bScore = (b.bt.winRatePct ?? 50) + b.analysis.confidence;
    return bScore - aScore;
  });

  list.replaceChildren();
  results.forEach(({ pair, analysis, bt }) => {
    const row = document.createElement('div');
    row.className = 'pair-row';

    const left = document.createElement('div');
    left.className = 'pair-row-left';

    const flag = document.createElement('span');
    flag.className = 'pair-flags';
    flag.textContent = pair.flags;

    const info = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'pair-row-title';
    title.textContent = pair.name;

    const btText = bt.winRatePct !== null ? `BT ${bt.winRatePct}%` : 'BT --';
    const sub = document.createElement('div');
    sub.className = 'pair-row-sub';
    sub.textContent = `${analysis.durationLabel} • ${btText} • Payout ${pair.p1}%`;

    info.append(title, sub);
    left.append(flag, info);

    const badge = document.createElement('span');
    const cls = analysis.direction === 'BUY' ? 'buy' : analysis.direction === 'SELL' ? 'sell' : 'wait';
    badge.className = `scan-badge ${cls}`;
    badge.textContent =
      analysis.direction === 'WAIT'
        ? 'WAIT'
        : `${analysis.direction === 'BUY' ? '↑ UP' : '↓ DOWN'} ${analysis.confidence}%`;

    row.append(left, badge);
    row.addEventListener('click', () => {
      state.pair = pair;
      el('scanModal').classList.add('hidden');
      renderPairTrigger();
      runAnalysis();
    });
    list.appendChild(row);
  });
}

function wireEvents() {
  el('btnAnalyze').addEventListener('click', runAnalysis);
  el('btnScanAll').addEventListener('click', openScanAll);
  el('btnCloseScan').addEventListener('click', () => el('scanModal').classList.add('hidden'));

  el('btnOpenPairs').addEventListener('click', () => {
    renderCatTabs();
    renderPairList();
    el('pairsModal').classList.remove('hidden');
  });
  el('btnClosePairs').addEventListener('click', () => el('pairsModal').classList.add('hidden'));

  el('btnFavFilter').addEventListener('click', () => {
    state.favOnly = !state.favOnly;
    renderPairList();
  });

  el('pairSearch').addEventListener('input', (e) => {
    state.search = e.target.value;
    renderPairList();
  });

  el('tfRow').querySelectorAll('.tf-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      el('tfRow').querySelectorAll('.tf-pill').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.durationSec = btn.dataset.sec;
      runAnalysis();
    });
  });

  el('btnStrict').addEventListener('click', () => {
    state.strictFilter = !state.strictFilter;
    const btn = el('btnStrict');
    btn.textContent = state.strictFilter ? 'Strict: ON' : 'Strict: OFF';
    btn.classList.toggle('on', state.strictFilter);
    runAnalysis();
  });

  el('btnAutoRefresh').addEventListener('click', () => {
    state.autoRefresh = !state.autoRefresh;
    const btn = el('btnAutoRefresh');
    btn.textContent = state.autoRefresh ? 'Auto: ON' : 'Auto: OFF';
    btn.classList.toggle('on', state.autoRefresh);
    clearInterval(state.autoTimer);
    if (state.autoRefresh) {
      state.autoTimer = setInterval(runAnalysis, 15_000);
    }
  });

  window.addEventListener('resize', () => {
    if (state.latestCandles.length && state.latestAnalysis) {
      renderCandlestickChart(el('chartCanvas'), state.latestCandles, state.latestAnalysis, state.pair.digits);
    }
  });
}

wireEvents();
renderPairTrigger();
renderHistory();
startLiveTicker();
runAnalysis();
