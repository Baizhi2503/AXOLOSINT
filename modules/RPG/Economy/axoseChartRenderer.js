import { BaseRenderer } from '../../../core/renderer.js';

const money = (value) => `AX$${Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const signed = (value) => `${Number(value) > 0 ? '+' : ''}${Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const timeLabel = (value, includeDate = false) => new Date(value).toLocaleString('en-US', includeDate
  ? { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' }
  : { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' });

export class AxoseChartRenderer extends BaseRenderer {
  constructor() {
    super(1120, 620);
  }

  async render({ index, series = [], tickKey, publicationId }) {
    const { ctx, width: W, height: H } = this;
    const sorted = [...series].filter((point) => Number.isFinite(Number(point.close)) && Number(point.close) > 0)
      .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
    const first = sorted[0];
    const last = sorted.at(-1);
    const value = Number(last?.close ?? index?.currentValue ?? 10_000);
    const open = Number(first?.open ?? value);
    const high = sorted.length ? Math.max(...sorted.map((point) => Number(point.high))) : value;
    const low = sorted.length ? Math.min(...sorted.map((point) => Number(point.low))) : value;
    const absolute = value - open;
    const pct = open > 0 ? absolute / open * 100 : 0;
    const positive = absolute >= 0;
    const accent = positive ? '#10b981' : '#f43f5e';
    const dark = ctx.createLinearGradient(0, 0, W, H);
    dark.addColorStop(0, '#080d18');
    dark.addColorStop(0.55, '#101a2d');
    dark.addColorStop(1, '#0b1220');
    ctx.fillStyle = dark;
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = '#38bdf8';
    ctx.font = '700 17px "Oswald", sans-serif';
    ctx.fillText('AXO STOCK EXCHANGE  /  AXOSE', 44, 42);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 31px "Oswald", sans-serif';
    ctx.fillText('AXOSE COMPOSITE', 44, 85);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 14px "Montserrat", sans-serif';
    ctx.fillText(`${sorted.length ? '24H INDEX PERFORMANCE' : 'NO INDEX HISTORY'}  •  ${sorted.length} CANDLE(S)  •  MARKET-CAP WEIGHTED`, 46, 111);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 34px "Oswald", sans-serif';
    ctx.fillText(Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), W - 46, 68);
    ctx.fillStyle = accent;
    ctx.font = '700 17px "Montserrat", sans-serif';
    ctx.fillText(`${signed(absolute)}  (${pct > 0 ? '+' : ''}${pct.toFixed(2)}%)`, W - 46, 98);
    ctx.textAlign = 'left';

    const chart = { x: 78, y: 152, w: W - 136, h: 320 };
    this.drawRoundRect(chart.x - 20, chart.y - 22, chart.w + 40, chart.h + 60, 12);
    ctx.fillStyle = 'rgba(7, 13, 25, 0.7)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
    ctx.lineWidth = 1;
    ctx.stroke();

    if (sorted.length) {
      const values = sorted.flatMap((point) => [Number(point.high), Number(point.low)]).filter(Number.isFinite);
      let minValue = Math.min(...values);
      let maxValue = Math.max(...values);
      if (maxValue === minValue) {
        minValue *= 0.999;
        maxValue *= 1.001;
      }
      const padding = (maxValue - minValue) * 0.12;
      minValue -= padding;
      maxValue += padding;
      const yOf = (v) => chart.y + chart.h - (v - minValue) / (maxValue - minValue) * chart.h;
      for (let i = 0; i <= 4; i += 1) {
        const y = chart.y + chart.h * i / 4;
        ctx.beginPath();
        ctx.moveTo(chart.x, y);
        ctx.lineTo(chart.x + chart.w, y);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.13)';
        ctx.stroke();
        const labelValue = maxValue - (maxValue - minValue) * i / 4;
        ctx.fillStyle = '#64748b';
        ctx.font = '11px "Montserrat", sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(labelValue.toLocaleString('en-US', { maximumFractionDigits: 0 }), chart.x - 10, y + 4);
      }
      ctx.textAlign = 'left';
      const xOf = (i) => chart.x + (sorted.length === 1 ? chart.w / 2 : i / (sorted.length - 1) * chart.w);
      const fill = ctx.createLinearGradient(0, chart.y, 0, chart.y + chart.h);
      fill.addColorStop(0, positive ? 'rgba(16, 185, 129, 0.22)' : 'rgba(244, 63, 94, 0.22)');
      fill.addColorStop(1, 'rgba(15, 23, 42, 0.01)');
      ctx.beginPath();
      sorted.forEach((point, i) => {
        const x = xOf(i);
        const y = yOf(Number(point.close));
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      if (sorted.length > 1) {
        ctx.lineTo(xOf(sorted.length - 1), chart.y + chart.h);
        ctx.lineTo(xOf(0), chart.y + chart.h);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
      }
      ctx.beginPath();
      sorted.forEach((point, i) => {
        const x = xOf(i);
        const y = yOf(Number(point.close));
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = accent;
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
      const lastX = xOf(sorted.length - 1);
      const lastY = yOf(Number(last.close));
      ctx.beginPath();
      ctx.arc(lastX, lastY, 5, 0, Math.PI * 2);
      ctx.fillStyle = accent;
      ctx.fill();

      const includeDate = new Date(sorted.at(-1).timestamp) - new Date(sorted[0].timestamp) >= 20 * 60 * 60 * 1000;
      const labelIndexes = [...new Set([0, Math.floor((sorted.length - 1) / 2), sorted.length - 1])];
      for (const i of labelIndexes) {
        ctx.fillStyle = '#94a3b8';
        ctx.font = '11px "Montserrat", sans-serif';
        ctx.textAlign = i === 0 ? 'left' : i === sorted.length - 1 ? 'right' : 'center';
        ctx.fillText(timeLabel(sorted[i].timestamp, includeDate), xOf(i), chart.y + chart.h + 25);
      }
    } else {
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 18px "Montserrat", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('No persisted index candles are available yet.', chart.x + chart.w / 2, chart.y + chart.h / 2);
      ctx.font = '13px "Montserrat", sans-serif';
      ctx.fillText('The chart will fill as successful 30-minute market ticks are recorded.', chart.x + chart.w / 2, chart.y + chart.h / 2 + 26);
      ctx.textAlign = 'left';
    }

    const statsY = 535;
    const statItems = [
      ['SESSION OPEN', money(open)],
      ['SESSION HIGH', money(high)],
      ['SESSION LOW', money(low)],
      ['SESSION CLOSE', money(value)],
      ['CONSTITUENTS', String(index?.constituentCount ?? 0)],
    ];
    const statW = (W - 88) / statItems.length;
    statItems.forEach(([label, stat], i) => {
      const x = 44 + i * statW;
      ctx.fillStyle = '#64748b';
      ctx.font = '700 10px "Montserrat", sans-serif';
      ctx.fillText(label, x, statsY);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '600 15px "Montserrat", sans-serif';
      ctx.fillText(stat, x, statsY + 24);
    });

    ctx.fillStyle = '#64748b';
    ctx.font = '11px "Montserrat", sans-serif';
    ctx.fillText(`Updated ${timeLabel(tickKey, true)} UTC  •  Persisted index history only  •  ${publicationId}`, 44, H - 20);
    return this.toPngBuffer();
  }
}
