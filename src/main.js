import './style.css';
import { CATEGORIES, PAIRS } from './pairs.js';
import { getPairCandles } from './marketFeed.js';
import { analyzeCandles } from './analyzer.js';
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

const state = {
  pair: PAIRS.find((p) => p.id === 'USD_BRL_OTC') || PAIRS[0],
  durationSec: 'auto',
  category: 'CURRENCIES',
  favOnly: false,
  search: '',
  favorites: loadFavorites(),
  autoRefresh: false,
  autoTimer: null,
  countdownTimer: null,
  latestAnalysis: null,
  latestCandles: [],
};

const el = (id) => document.getElementById(id);

function renderPairTrigger() {
  el('pairTriggerFlags').textContent = state.pair.flags;
  el('pairTriggerName').textContent = state.pair.name;
  el('pairTriggerPayout').textContent = `Profit 1+ min: ${state.pair.p1}% • 5+ min: ${state.pair.p5}%`;
}

function renderAnalysis(analysis, candles, feedInfo) {
  state.latestAnalysis = analysis;
  state.latestCandles = candles;

  const isBuy = analysis.direction === 'BUY';
  const hero = el('signalHero');
  hero.classList.toggle('is-buy', isBuy);

  el('orbArrow').textContent = isBuy ? '↑' : '↓';
  el('orbWord').textContent = analysis.direction;
  el('signalSub').textContent = analysis.actionLabel;

  el('valEntry').textContent = analysis.entryTimeText;
  el('valCountdown').textContent = `In ${analysis.secondsToEntry}s`;
  el('valDuration').textContent = analysis.durationLabel;
  el('valDurationMode').textContent = state.durationSec === 'auto' ? 'Auto best time' : 'Selected time';
  el('valConfidence').textContent = `${analysis.confidence}%`;
  el('valBias').textContent = isBuy ? 'Bullish edge' : 'Bearish edge';

  el('cardFlags').textContent = state.pair.flags;
  el('cardPairName').textContent = state.pair.name;
  el('cardTimestamp').textContent = new Date().toLocaleString();

  const badge = el('feedBadge');
  badge.textContent = `● ${feedInfo.feedMode}`;
  badge.classList.toggle('sim', !feedInfo.isLive);

  el('chartPrice').textContent = analysis.price.toFixed(state.pair.digits);
  renderCandlestickChart(el('chartCanvas'), candles, analysis, state.pair.digits);

  const indRow = el('indRow');
  indRow.replaceChildren();
  const chips = [
    `RSI(14): ${analysis.indicators.rsi.toFixed(1)}`,
    `EMA9: ${analysis.indicators.ema9.toFixed(state.pair.digits)}`,
    `EMA21: ${analysis.indicators.ema21.toFixed(state.pair.digits)}`,
    `MACD: ${analysis.indicators.macdHist >= 0 ? '+' : ''}${analysis.indicators.macdHist.toFixed(5)}`,
  ];
  chips.forEach((text) => {
    const span = document.createElement('span');
    span.className = 'ind-pill';
    span.textContent = text;
    indRow.appendChild(span);
  });

  const reasonList = el('reasonList');
  reasonList.replaceChildren();
  const items = analysis.reasons.length ? analysis.reasons : ['Multi-indicator momentum alignment'];
  items.forEach((r) => {
    const li = document.createElement('li');
    li.textContent = r;
    reasonList.appendChild(li);
  });
}

async function runAnalysis() {
  const btn = el('btnAnalyze');
  btn.disabled = true;
  btn.textContent = 'Analyzing...';
  try {
    const feedInfo = await getPairCandles(state.pair, '1m');
    const analysis = analyzeCandles(feedInfo.candles, {
      durationSec: state.durationSec,
    });
    renderAnalysis(analysis, feedInfo.candles, feedInfo);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Analyze Pair';
  }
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
    tag.textContent = p.otc ? 'OTC' : 'LIVE';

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
  loading.textContent = 'Tamam pairs analyze ho rahe hain...';
  list.appendChild(loading);

  const results = await Promise.all(
    PAIRS.map(async (pair) => {
      const feed = await getPairCandles(pair, '1m');
      const analysis = analyzeCandles(feed.candles, { durationSec: state.durationSec });
      return { pair, analysis, feed };
    }),
  );

  results.sort((a, b) => b.analysis.confidence - a.analysis.confidence);
  list.replaceChildren();

  results.forEach(({ pair, analysis }) => {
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

    const sub = document.createElement('div');
    sub.className = 'pair-row-sub';
    sub.textContent = `Entry ${analysis.entryTimeText} • ${analysis.durationLabel} • Payout ${pair.p1}%`;

    info.append(title, sub);
    left.append(flag, info);

    const badge = document.createElement('span');
    badge.className = `scan-badge ${analysis.direction === 'BUY' ? 'buy' : 'sell'}`;
    badge.textContent = `${analysis.direction === 'BUY' ? '↑ UP' : '↓ DOWN'} ${analysis.confidence}%`;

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
runAnalysis();
