import { AttachmentBuilder } from 'discord.js';
import { BaseRenderer } from '../../../core/renderer.js';

export class StockNewsRenderer extends BaseRenderer {
  constructor() {
    super(860, 320);
  }

  async render(changedStocks = [], context = {}) {
    const { ctx, width: W, height: H } = this;

    // Studio Backdrop Gradient
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#0d1326');
    bg.addColorStop(0.6, '#16213e');
    bg.addColorStop(1, '#0f172a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Studio Grid & World Ticker Lines
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
    ctx.lineWidth = 1;
    for (let x = 20; x < W; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 20; y < H; y += 40) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    // Studio Monitor Panel on Right
    const monX = 330;
    const monY = 26;
    const monW = 502;
    const monH = 216;
    this.drawRoundRect(monX, monY, monW, monH, 12);
    ctx.fillStyle = 'rgba(10, 15, 30, 0.88)';
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Monitor Header
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(monX + 16, monY + 14, 62, 22);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 12px "Oswald", sans-serif';
    ctx.fillText('● LIVE', monX + 26, monY + 29);

    ctx.fillStyle = '#38bdf8';
    ctx.font = '700 16px "Oswald", sans-serif';
    const leadEvent = context.events?.[0];
    const marketLabel = leadEvent?.format || (context.summary ? '2-HOUR MARKET SUMMARY' : '30-MIN MARKET MOVERS');
    ctx.fillText(`AXOSE • AXO STOCK EXCHANGE • ${marketLabel}`, monX + 90, monY + 30, monW - 105);

    // Reserve the lower monitor row for structured event coverage when present.
    const shown = changedStocks.slice(0, context.events?.length ? 4 : 6);
    shown.forEach((s, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const cellX = monX + 18 + col * 242;
      const cellY = monY + 52 + row * 50;

      this.drawRoundRect(cellX, cellY, 228, 40, 8);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
      ctx.fill();

      const isUp = s.changePct >= 0;
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 15px "Oswald", sans-serif';
      ctx.fillText(s.ticker, cellX + 12, cellY + 25);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 12px "Montserrat", sans-serif';
      ctx.fillText(`AX$${s.price.toFixed(1)}`, cellX + 66, cellY + 25);

      ctx.fillStyle = isUp ? '#10b981' : '#f43f5e';
      ctx.font = '700 14px "Montserrat", sans-serif';
      const sign = isUp ? '▲ +' : '▼ ';
      ctx.fillText(`${sign}${s.changePct.toFixed(1)}%`, cellX + 144, cellY + 25);
    });

    if (leadEvent) {
      const eventY = monY + 154;
      const eventColor = leadEvent.direction === 'positive' ? '#10b981'
        : leadEvent.direction === 'negative' ? '#f43f5e' : '#38bdf8';
      this.drawRoundRect(monX + 18, eventY, monW - 36, 52, 8);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.fill();
      ctx.strokeStyle = eventColor;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = eventColor;
      ctx.font = '700 11px "Oswald", sans-serif';
      ctx.fillText(`${String(leadEvent.format || 'COMPANY REPORT')} • ${String(leadEvent.severity || 'MINOR').toUpperCase()} • FICTIONAL`, monX + 30, eventY + 17, monW - 60);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '600 12px "Montserrat", sans-serif';
      ctx.fillText(String(leadEvent.headline || 'Simulated market event'), monX + 30, eventY + 38, monW - 60);
    }

    // Draw News Anchor AXO in a Suit (Left Side)
    this.#drawAnchorAxo(165, 138);

    // News Desk Foreground
    const deskGrad = ctx.createLinearGradient(0, 214, 0, 274);
    deskGrad.addColorStop(0, '#1e293b');
    deskGrad.addColorStop(1, '#0f172a');
    ctx.fillStyle = deskGrad;
    ctx.fillRect(18, 214, 294, 60);
    ctx.strokeStyle = '#ff4f9e';
    ctx.lineWidth = 2;
    ctx.strokeRect(18, 214, 294, 60);

    ctx.fillStyle = '#ff4f9e';
    ctx.font = '700 14px "Oswald", sans-serif';
    ctx.fillText('ANCHOR AXO • MARKET DESK', 78, 242);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '500 11px "Montserrat", sans-serif';
    ctx.fillText(`${String(context.marketCondition || 'SIDEWAYS').toUpperCase()} • FICTIONAL SIMULATION`, 74, 260, 220);

    // Bottom Breaking News Chyron Ticker
    ctx.fillStyle = '#ff4f9e';
    ctx.fillRect(0, H - 36, 175, 36);
    ctx.fillStyle = '#0f172a';
    ctx.font = '700 15px "Oswald", sans-serif';
    ctx.fillText('MARKET BULLETIN', 24, H - 12);

    ctx.fillStyle = '#090d1a';
    ctx.fillRect(175, H - 36, W - 175, 36);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '600 13px "Montserrat", sans-serif';
    const bulletin = leadEvent
      ? `${leadEvent.headline} • ${context.events.length} event(s) • fictional AXOLOSINT simulation`
      : `${changedStocks.length} movers • ${context.summary ? '2-hour summary' : '30-minute update'} • ${context.marketCondition || 'sideways'} market • fictional AXOLOSINT simulation • /stocks`;
    ctx.fillText(
      bulletin,
      192,
      H - 13,
      W - 205
    );

    return new AttachmentBuilder(this.toPngBuffer(), { name: 'axo-stock-news.png' });
  }

  #drawAnchorAxo(bx, by) {
    const { ctx } = this;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Studio Spotlight Glow
    const glow = ctx.createRadialGradient(bx, by, 12, bx, by, 115);
    glow.addColorStop(0, 'rgba(255, 79, 158, 0.24)');
    glow.addColorStop(1, 'rgba(255, 79, 158, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(bx - 120, by - 110, 240, 220);

    // Tailored Dark Navy Suit Shoulders & Jacket
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bx - 64, by + 78);
    ctx.quadraticCurveTo(bx - 56, by + 34, bx - 22, by + 28);
    ctx.lineTo(bx + 22, by + 28);
    ctx.quadraticCurveTo(bx + 56, by + 34, bx + 64, by + 78);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Crisp White Dress Shirt V-Collar
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(bx - 18, by + 28);
    ctx.lineTo(bx + 18, by + 28);
    ctx.lineTo(bx, by + 68);
    ctx.closePath();
    ctx.fill();

    // Suit Lapels
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bx - 22, by + 28);
    ctx.lineTo(bx - 8, by + 66);
    ctx.moveTo(bx + 22, by + 28);
    ctx.lineTo(bx + 8, by + 66);
    ctx.stroke();

    // Neon Pink Power Tie
    ctx.fillStyle = '#ff4f9e';
    ctx.beginPath();
    ctx.moveTo(bx - 5, by + 32);
    ctx.lineTo(bx + 5, by + 32);
    ctx.lineTo(bx + 7, by + 58);
    ctx.lineTo(bx, by + 68);
    ctx.lineTo(bx - 7, by + 58);
    ctx.closePath();
    ctx.fill();

    // External Axolotl Gills
    ctx.strokeStyle = '#eb6f92';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(bx - 36, by - 18);
    ctx.quadraticCurveTo(bx - 62, by - 28, bx - 65, by - 20);
    ctx.moveTo(bx - 39, by - 4);
    ctx.quadraticCurveTo(bx - 66, by - 6, bx - 68, by + 2);
    ctx.moveTo(bx - 36, by + 10);
    ctx.quadraticCurveTo(bx - 60, by + 16, bx - 60, by + 24);

    ctx.moveTo(bx + 36, by - 18);
    ctx.quadraticCurveTo(bx + 62, by - 28, bx + 65, by - 20);
    ctx.moveTo(bx + 39, by - 4);
    ctx.quadraticCurveTo(bx + 66, by - 6, bx + 68, by + 2);
    ctx.moveTo(bx + 36, by + 10);
    ctx.quadraticCurveTo(bx + 60, by + 16, bx + 60, by + 24);
    ctx.stroke();

    // Axolotl Head
    ctx.fillStyle = '#2a1f3d';
    ctx.strokeStyle = '#f5c2e7';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(bx, by - 2, 42, 31, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Broadcast Headset Mic
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(bx + 42, by - 2, 7, -Math.PI / 2, Math.PI / 2);
    ctx.moveTo(bx + 44, by + 4);
    ctx.quadraticCurveTo(bx + 32, by + 18, bx + 16, by + 14);
    ctx.stroke();
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(bx + 15, by + 14, 3, 0, Math.PI * 2);
    ctx.fill();

    // Eyes & Confident Anchor Smile
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(bx - 16, by - 6, 3.5, 0, Math.PI * 2);
    ctx.arc(bx + 16, by - 6, 3.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#eb6f92';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bx - 26, by + 3);
    ctx.lineTo(bx - 19, by + 3);
    ctx.moveTo(bx + 19, by + 3);
    ctx.lineTo(bx + 26, by + 3);
    ctx.stroke();

    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(bx, by + 2, 8, 0.12 * Math.PI, 0.88 * Math.PI);
    ctx.stroke();

    ctx.restore();
  }
}
