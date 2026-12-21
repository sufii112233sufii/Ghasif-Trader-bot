export function renderCandlestickChart(canvas, candles, analysis, digits = 4) {
  if (!canvas || !candles?.length) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(280, Math.floor(rect.width || 320));
  const height = Math.max(140, Math.floor(rect.height || 170));

  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);

  ctx.fillStyle = '#0e1422';
  ctx.fillRect(0, 0, width, height);

  const visible = candles.slice(-34);
  const offset = candles.length - visible.length;
  const ema9 = (analysis?.ema9Series || []).slice(offset);
  const ema21 = (analysis?.ema21Series || []).slice(offset);

  let minP = Infinity;
  let maxP = -Infinity;
  for (const c of visible) {
    if (c.low < minP) minP = c.low;
    if (c.high > maxP) maxP = c.high;
  }
  const pad = (maxP - minP) * 0.12 || maxP * 0.001 || 0.001;
  minP -= pad;
  maxP += pad;

  const rightPad = 58;
  const plotW = width - rightPad;
  const plotH = height - 16;
  const toY = (p) => 8 + ((maxP - p) / (maxP - minP)) * plotH;

  // Grid lines + price labels
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 1;
  ctx.fillStyle = '#6f7f9f';
  ctx.font = '10px ui-monospace, monospace';
  for (let i = 0; i <= 3; i++) {
    const y = 8 + (plotH * i) / 3;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(plotW, y);
    ctx.stroke();
    const price = maxP - ((maxP - minP) * i) / 3;
    ctx.fillText(price.toFixed(digits), plotW + 5, y + 3);
  }

  // Candles
  const step = plotW / visible.length;
  const bodyW = Math.max(3, step * 0.6);
  visible.forEach((c, i) => {
    const x = i * step + step / 2;
    const bull = c.close >= c.open;
    const color = bull ? '#16c784' : '#ea3943';
    ctx.strokeStyle = color;
    ctx.fillStyle = color;

    ctx.beginPath();
    ctx.moveTo(x, toY(c.high));
    ctx.lineTo(x, toY(c.low));
    ctx.stroke();

    const yOpen = toY(c.open);
    const yClose = toY(c.close);
    const top = Math.min(yOpen, yClose);
    const h = Math.max(1.5, Math.abs(yClose - yOpen));
    ctx.fillRect(x - bodyW / 2, top, bodyW, h);
  });

  // EMA overlays
  const drawLine = (series, color) => {
    if (!series.length) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    series.forEach((val, i) => {
      const x = i * step + step / 2;
      const y = toY(val);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  };
  drawLine(ema9, '#38bdf8');
  drawLine(ema21, '#f59e0b');

  // Current price dashed line & pill
  const lastClose = visible[visible.length - 1].close;
  const lastY = toY(lastClose);
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = '#60a5fa';
  ctx.beginPath();
  ctx.moveTo(0, lastY);
  ctx.lineTo(plotW, lastY);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#2563eb';
  ctx.fillRect(plotW + 2, lastY - 8, rightPad - 4, 16);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(lastClose.toFixed(digits), plotW + 5, lastY + 3);
}
