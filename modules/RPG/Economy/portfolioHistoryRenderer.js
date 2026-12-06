import { AttachmentBuilder } from 'discord.js';
import { BaseRenderer } from '../../../core/renderer.js';

const RANGE_TITLES = {
  '7r': '7-ROTATION PORTFOLIO HISTORY',
  '30r': '30-ROTATION PORTFOLIO HISTORY',
};

export class PortfolioHistoryRenderer extends BaseRenderer {
  constructor() {
    super(760, 260);
  }

  async render({ username, range = '7r', points = [], startVal = 0, currentVal = 0, delta = 0, deltaPct = 0 }) {
    const { ctx, width: W, height: H } = this;
    const isPositive = delta >= 0;
    const lineColor = isPositive ? '#10b981' : '#f43f5e';
    const fillTop = isPositive ? 'rgba(16, 185, 129, 0.28)' : 'rgba(244, 63, 94, 0.28)';

    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#0b1120');
    bg.addColorStop(1, '#111827');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.lineWidth = 1;
    for (let y = 64; y <= 204; y += 35) {
      ctx.beginPath();
      ctx.moveTo(64, y);
      ctx.lineTo(W - 28, y);
      ctx.stroke();
    }

    // Header
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 18px "Oswald", sans-serif';
    ctx.fillText(`${RANGE_TITLES[range] || 'PORTFOLIO HISTORY'} • ${(username || 'OPERATOR').toUpperCase()}`, 24, 34);

    const sign = delta > 0 ? '+' : '';
    ctx.fillStyle = lineColor;
    ctx.font = '700 16px "Montserrat", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`${sign}AX$${delta.toFixed(1)} (${sign}${deltaPct.toFixed(1)}%)`, W - 24, 34);
    ctx.textAlign = 'left';

    const plotX = 68;
    const plotY = 60;
    const plotW = W - plotX - 28;
    const plotH = 148;

    const vals = points.length ? points.map((p) => Number(p.value || 0)) : [startVal, currentVal];
    let minV = Math.min(...vals);
    let maxV = Math.max(...vals);
    if (minV === maxV) {
      minV = Math.max(0, minV - 10);
      maxV = maxV + 10;
    } else {
      const pad = (maxV - minV) * 0.1;
      minV = Math.max(0, minV - pad);
      maxV = maxV + pad;
    }

    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 11px "Montserrat", sans-serif';
    ctx.fillText(`AX$${maxV.toFixed(0)}`, 12, plotY + 6);
    ctx.fillText(`AX$${minV.toFixed(0)}`, 12, plotY + plotH);

    const coords = vals.map((v, idx) => {
      const x =
        vals.length === 1
          ? plotX + plotW / 2
          : plotX + (idx / (vals.length - 1)) * plotW;
      const ratio = (v - minV) / (maxV - minV);
      const y = plotY + plotH - ratio * plotH;
      return { x, y };
    });

    // Area fill
    const areaGrad = ctx.createLinearGradient(0, plotY, 0, plotY + plotH);
    areaGrad.addColorStop(0, fillTop);
    areaGrad.addColorStop(1, 'rgba(15, 23, 42, 0.0)');
    ctx.beginPath();
    ctx.moveTo(coords[0].x, plotY + plotH);
    for (const pt of coords) ctx.lineTo(pt.x, pt.y);
    ctx.lineTo(coords[coords.length - 1].x, plotY + plotH);
    ctx.closePath();
    ctx.fillStyle = areaGrad;
    ctx.fill();

    // Line stroke
    ctx.beginPath();
    coords.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Latest point marker
    const last = coords[coords.length - 1];
    ctx.fillStyle = lineColor;
    ctx.beginPath();
    ctx.arc(last.x, last.y, 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#64748b';
    ctx.font = '500 11px "Montserrat", sans-serif';
    ctx.fillText(`Start: AX$${startVal.toFixed(1)}`, plotX, H - 16);
    ctx.textAlign = 'right';
    ctx.fillText(`Current: AX$${currentVal.toFixed(1)} (${points.length} pts)`, W - 28, H - 16);
    ctx.textAlign = 'left';

    return new AttachmentBuilder(this.toPngBuffer(), { name: 'axo-portfolio-history.png' });
  }
}