import { AttachmentBuilder } from 'discord.js';
import { BaseRenderer } from '../../../core/renderer.js';
import { formatCompactCurrency, formatCurrency, formatPercentage, formatSignedCurrency } from './portfolioMath.js';

const RANGE_TITLES = {
  '7r': 'LATEST 7 SNAPSHOTS',
  '30r': 'LATEST 30 SNAPSHOTS',
  all: 'ALL AVAILABLE SNAPSHOTS',
};

export class PortfolioHistoryRenderer extends BaseRenderer {
  constructor() {
    super(920, 360);
  }

  async render({
    username,
    range = '7r',
    metric = 'equity',
    points = [],
    startVal = 0,
    currentVal = 0,
    delta = 0,
    deltaPct = 0,
  }) {
    const { ctx, width: W, height: H } = this;
    const isPositive = delta > 0;
    const lineColor = isPositive ? '#10b981' : delta < 0 ? '#f43f5e' : '#38bdf8';
    const fillTop = isPositive ? 'rgba(16, 185, 129, 0.20)' : delta < 0 ? 'rgba(244, 63, 94, 0.20)' : 'rgba(56, 189, 248, 0.16)';
    const title = metric === 'holdings' ? 'HOLDINGS MARKET VALUE' : 'TOTAL PORTFOLIO EQUITY';

    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#0b1120');
    bg.addColorStop(1, '#111827');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 18px "Oswald", sans-serif';
    ctx.fillText(`${title} • ${RANGE_TITLES[range] || RANGE_TITLES['7r']}`, 24, 30);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 12px "Montserrat", sans-serif';
    ctx.fillText((username || 'OPERATOR').toUpperCase(), 24, 51);
    ctx.textAlign = 'right';
    ctx.fillStyle = lineColor;
    ctx.font = '700 16px "Montserrat", sans-serif';
    ctx.fillText(`${formatSignedCurrency(delta)}  (${formatPercentage(deltaPct)})`, W - 24, 34);
    ctx.textAlign = 'left';

    const plotX = 108;
    const plotY = 72;
    const plotW = W - plotX - 30;
    const plotH = 220;
    const values = points.length
      ? points.map((point) => Number(metric === 'holdings' ? point.holdingsValue : point.value)).filter(Number.isFinite)
      : [Number(startVal), Number(currentVal)].filter(Number.isFinite);
    const plotted = values.length ? values : [0];
    const dataMin = Math.min(...plotted);
    const dataMax = Math.max(...plotted);
    const dataSpan = dataMax - dataMin;
    // Keep small portfolio movements in context: flat or tiny ranges receive 0.25% of the balance as scale,
    // while larger moves use their actual range. The axis labels make the magnification visible.
    const center = (dataMin + dataMax) / 2;
    const minimumSpan = Math.max(Math.abs(center) * 0.0025, 2);
    const scaleSpan = Math.max(dataSpan, minimumSpan);
    const padding = scaleSpan * 0.18;
    const minV = Math.min(dataMin - padding, center - scaleSpan / 2 - padding);
    const maxV = Math.max(dataMax + padding, center + scaleSpan / 2 + padding);
    const safeSpan = Math.max(maxV - minV, 1);

    ctx.font = '500 11px "Montserrat", sans-serif';
    ctx.textAlign = 'right';
    for (let index = 0; index <= 4; index += 1) {
      const y = plotY + (index / 4) * plotH;
      const value = maxV - (index / 4) * (maxV - minV);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.15)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(plotX, y);
      ctx.lineTo(W - 24, y);
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(formatCompactCurrency(value), plotX - 10, y + 4);
    }
    ctx.textAlign = 'left';

    const coords = plotted.map((value, index) => {
      const x = plotted.length === 1 ? plotX + plotW / 2 : plotX + (index / (plotted.length - 1)) * plotW;
      const y = plotY + plotH - ((value - minV) / safeSpan) * plotH;
      return { x, y };
    });
    const baselineValue = plotted[0];
    const baselineY = plotY + plotH - ((baselineValue - minV) / safeSpan) * plotH;
    ctx.save();
    ctx.setLineDash([6, 5]);
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.68)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(plotX, baselineY);
    ctx.lineTo(W - 24, baselineY);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '500 10px "Montserrat", sans-serif';
    ctx.fillText(`START ${formatCompactCurrency(baselineValue)}`, plotX + 8, Math.max(plotY + 12, baselineY - 7));

    if (coords.length > 1) {
      const areaGrad = ctx.createLinearGradient(0, plotY, 0, plotY + plotH);
      areaGrad.addColorStop(0, fillTop);
      areaGrad.addColorStop(1, 'rgba(15, 23, 42, 0.0)');
      ctx.beginPath();
      ctx.moveTo(coords[0].x, plotY + plotH);
      for (const point of coords) ctx.lineTo(point.x, point.y);
      ctx.lineTo(coords.at(-1).x, plotY + plotH);
      ctx.closePath();
      ctx.fillStyle = areaGrad;
      ctx.fill();

      ctx.beginPath();
      coords.forEach((point, index) => (index === 0 ? ctx.moveTo(point.x, point.y) : ctx.lineTo(point.x, point.y)));
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }

    for (const point of coords) {
      ctx.fillStyle = lineColor;
      ctx.beginPath();
      ctx.arc(point.x, point.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    const labels = Math.min(plotted.length, 6);
    ctx.font = '500 10px "Montserrat", sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'center';
    for (let index = 0; index < labels; index += 1) {
      const pointIndex = labels === 1 ? 0 : Math.round((index / (labels - 1)) * (plotted.length - 1));
      const point = points[pointIndex];
      const x = coords[pointIndex]?.x;
      if (x === undefined) continue;
      const label = point?.live
        ? 'Now'
        : Number.isFinite(Number(point?.ts))
          ? new Date(Number(point.ts)).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
          : `Point ${pointIndex + 1}`;
      ctx.fillText(label, x, plotY + plotH + 18);
    }
    ctx.textAlign = 'left';

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '600 12px "Montserrat", sans-serif';
    ctx.fillText(`Start ${formatCurrency(startVal)}`, 24, H - 18);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 11px "Montserrat", sans-serif';
    ctx.fillText(`${points.filter((point) => !point.live).length} stored snapshot(s)${points.some((point) => point.live) ? ' + live mark' : ''}`, W / 2, H - 18);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '600 12px "Montserrat", sans-serif';
    ctx.fillText(`Current ${formatCurrency(currentVal)}`, W - 24, H - 18);
    ctx.textAlign = 'left';

    return new AttachmentBuilder(this.toPngBuffer(), { name: 'axo-portfolio-history.png' });
  }
}
