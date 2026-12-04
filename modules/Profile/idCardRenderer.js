import { loadImage } from '@napi-rs/canvas';
import { AttachmentBuilder } from 'discord.js';
import { BaseRenderer } from '../../core/renderer.js';

export const CARD_THEMES = {
  protocol_pink: {
    name: 'Protocol Pink (AXO Signature)',
    bgTop: '#1a1128',
    bgBottom: '#100a1a',
    primary: '#ff4f9e',
    secondary: '#33c6ff',
    highlight: '#ffe66d',
    ink: '#f8f5ff',
    muted: '#b8a6d9',
    panel: 'rgba(14, 9, 24, 0.78)',
  },
  neon_surge: {
    name: 'Neon Surge (Volt & Electric Blue)',
    bgTop: '#1d2766',
    bgBottom: '#141942',
    primary: '#26a9ff',
    secondary: '#d8ff49',
    highlight: '#7cf6ff',
    ink: '#f4f9ff',
    muted: '#9cb8e8',
    panel: 'rgba(13, 18, 52, 0.78)',
  },
  viper_venom: {
    name: 'Viper Venom (Toxic Emerald)',
    bgTop: '#0d261e',
    bgBottom: '#081411',
    primary: '#00e58f',
    secondary: '#a3ff12',
    highlight: '#5efce8',
    ink: '#f0fff8',
    muted: '#8ec9b2',
    panel: 'rgba(7, 20, 16, 0.80)',
  },
  omen_shadow: {
    name: 'Omen Shadow (Phantom Indigo)',
    bgTop: '#161b33',
    bgBottom: '#0b0d1a',
    primary: '#6c7bff',
    secondary: '#38bdf8',
    highlight: '#c4b5fd',
    ink: '#f1f5f9',
    muted: '#94a3b8',
    panel: 'rgba(10, 12, 26, 0.82)',
  },
  phoenix_flare: {
    name: 'Phoenix Flare (Solar Crimson)',
    bgTop: '#2e1318',
    bgBottom: '#17090c',
    primary: '#ff5a3c',
    secondary: '#ffb21f',
    highlight: '#ffe082',
    ink: '#fff7f5',
    muted: '#d9a39c',
    panel: 'rgba(24, 8, 11, 0.80)',
  },
};

const STAT_ROWS = [
  { key: 'anger', full: 'ANGER' },
  { key: 'kindness', full: 'KINDNESS' },
  { key: 'charm', full: 'CHARM' },
  { key: 'intellect', full: 'INTELLECT' },
  { key: 'joy', full: 'JOY' },
];

export class IdCardRenderer extends BaseRenderer {
  static #DISPLAY_FONT = '"Oswald", "Montserrat", sans-serif';
  static #BODY_FONT = '"Montserrat", sans-serif';

  constructor() {
    super(540, 900);
  }

  async render({ username, userId, agentNumber, avatarUrl, joinedDate, netWorth = 100, level = 1, stats, customization }) {
    const t = CARD_THEMES[customization?.theme] || CARD_THEMES.protocol_pink;
    const cleanName = (username || 'OPERATOR').toUpperCase().trim() || 'OPERATOR';
    const roleTag = (customization?.dreamRole || 'OPERATOR').toUpperCase().slice(0, 18);
    const shortSerial = String(userId || '0000').slice(-4);
    const agentNum = String(agentNumber || 1).padStart(2, '0');

    let avatarImg = null;
    if (avatarUrl) {
      try {
        avatarImg = await loadImage(avatarUrl);
      } catch {
        avatarImg = null;
      }
    }

    const scene = {
      t,
      cleanName,
      roleTag,
      shortSerial,
      agentNum,
      userId,
      avatarImg,
      joinedDate,
      stats,
      customization,
    };

    const frames = [0, 1, 2, 3].map((frameIdx) => () => this.#paintFrame(scene, frameIdx));
    const gifBuffer = await this.toGifBufferAsync(frames, {
      delay: 160,
      scale: 0.85,
      quality: 10,
    });

    return new AttachmentBuilder(gifBuffer, { name: 'axolosint-id-card.gif' });
  }

  #paintFrame(
    { t, cleanName, roleTag, shortSerial, agentNum, userId, avatarImg, joinedDate, stats, customization },
    frameIdx = 0
  ) {
    const { ctx, width: W, height: H } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    // 1. Base Gradient Canvas
    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, t.bgTop);
    bgGrad.addColorStop(1, t.bgBottom);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // 2. Diagonal Tactical Color-Block Slashes
    ctx.save();
    ctx.fillStyle = t.primary;
    ctx.globalAlpha = 0.16;
    ctx.beginPath();
    ctx.moveTo(W * 0.48, 0);
    ctx.lineTo(W, 0);
    ctx.lineTo(W, H * 0.42);
    ctx.lineTo(W * 0.22, H * 0.18);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = t.secondary;
    ctx.globalAlpha = 0.12;
    ctx.beginPath();
    ctx.moveTo(0, H * 0.56);
    ctx.lineTo(W, H * 0.74);
    ctx.lineTo(W, H);
    ctx.lineTo(0, H);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 3. Tactical Dot Matrix
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    for (let x = 28; x < W - 20; x += 26) {
      for (let y = 44; y < H - 24; y += 26) {
        ctx.fillRect(x, y, 1.5, 1.5);
      }
    }

    // 4. Outer Tactical Border & Top Lanyard Slot Notch
    ctx.strokeStyle = t.primary;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(14, 24, W - 28, H - 38);

    ctx.fillStyle = t.bgBottom;
    ctx.fillRect(W / 2 - 58, 12, 116, 22);
    ctx.strokeStyle = t.secondary;
    ctx.lineWidth = 2;
    ctx.strokeRect(W / 2 - 58, 12, 116, 22);

    ctx.fillStyle = t.secondary;
    ctx.fillRect(W / 2 - 42, 19, 34, 8);
    ctx.fillStyle = t.primary;
    ctx.fillRect(W / 2 - 4, 19, 46, 8);

    // 5. Giant Vertical Outline Watermark ("AXOLOSINT") down left edge
    ctx.save();
    ctx.translate(78, 525);
    ctx.rotate(-Math.PI / 2);
    ctx.font = `600 94px ${IdCardRenderer.#DISPLAY_FONT}`;
    ctx.strokeStyle = t.primary;
    ctx.globalAlpha = 0.26;
    ctx.lineWidth = 2;
    ctx.strokeText('AXOLOSINT', 0, 0);
    ctx.restore();

    // 6. Top-Right Vertical Solid Accent Block + Rotated Username (with brackets preserved)
    const stripW = 68;
    const stripH = 265;
    const stripX = W - 14 - stripW;
    const stripY = 24;

    ctx.fillStyle = t.primary;
    ctx.fillRect(stripX, stripY, stripW, stripH);

    ctx.fillStyle = t.secondary;
    ctx.beginPath();
    ctx.moveTo(stripX, stripY + stripH - 36);
    ctx.lineTo(stripX + stripW, stripY + stripH);
    ctx.lineTo(stripX, stripY + stripH);
    ctx.closePath();
    ctx.fill();

    ctx.save();
    ctx.translate(stripX + 48, stripY + stripH - 18);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = t.bgBottom;
    let sideFontSize = 38;
    const sideText = cleanName.slice(0, 14);
    ctx.font = `600 ${sideFontSize}px ${IdCardRenderer.#DISPLAY_FONT}`;
    while (ctx.measureText(sideText).width > stripH - 42 && sideFontSize > 24) {
      sideFontSize -= 2;
      ctx.font = `600 ${sideFontSize}px ${IdCardRenderer.#DISPLAY_FONT}`;
    }
    ctx.fillText(sideText, 0, 0);
    ctx.restore();

    // 7. Square Valorant Portrait Frame with Animated Scan Sweep & Corner Brackets
    const pSize = 276;
    const pX = 112;
    const pY = 66;

    const pBg = ctx.createLinearGradient(pX, pY, pX + pSize, pY + pSize);
    pBg.addColorStop(0, t.primary);
    pBg.addColorStop(1, t.secondary);
    ctx.fillStyle = pBg;
    ctx.fillRect(pX, pY, pSize, pSize);

    ctx.save();
    ctx.beginPath();
    ctx.rect(pX, pY, pSize, pSize);
    ctx.clip();

    ctx.fillStyle = t.highlight;
    ctx.globalAlpha = 0.45;
    ctx.beginPath();
    ctx.moveTo(pX - 20, pY + pSize * 0.65);
    ctx.lineTo(pX + pSize * 0.55, pY - 10);
    ctx.lineTo(pX + pSize * 0.85, pY - 10);
    ctx.lineTo(pX + 20, pY + pSize + 10);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;

    if (avatarImg) {
      ctx.drawImage(avatarImg, pX + 6, pY + 6, pSize - 12, pSize - 12);
    } else {
      ctx.fillStyle = '#1b1530';
      ctx.fillRect(pX + 6, pY + 6, pSize - 12, pSize - 12);
    }

    // Subtle animated holographic scanline sweep across portrait
    const scanY = pY + ((frameIdx + 0.5) / 4) * pSize;
    const scanGrad = ctx.createLinearGradient(0, scanY - 16, 0, scanY + 16);
    scanGrad.addColorStop(0, 'rgba(255,255,255,0)');
    scanGrad.addColorStop(0.5, 'rgba(255,255,255,0.16)');
    scanGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = scanGrad;
    ctx.fillRect(pX + 6, scanY - 16, pSize - 12, 32);

    ctx.restore();

    ctx.strokeStyle = t.secondary;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(pX, pY, pSize, pSize);

    const bLen = 18;
    ctx.strokeStyle = t.highlight;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(pX - 8, pY + bLen);
    ctx.lineTo(pX - 8, pY - 8);
    ctx.lineTo(pX + bLen, pY - 8);
    ctx.moveTo(pX + pSize + 8, pY + pSize - bLen);
    ctx.lineTo(pX + pSize + 8, pY + pSize + 8);
    ctx.lineTo(pX + pSize - bLen, pY + pSize + 8);
    ctx.stroke();

    ctx.save();
    ctx.translate(pX + 18, pY + pSize - 14);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.font = `600 10px ${IdCardRenderer.#BODY_FONT}`;
    ctx.fillText(`SYS // AXO-NET-${shortSerial} // VERIFIED`, 0, 0);
    ctx.restore();

    // 8. Animated Concentric Radar Ring & Protocol Bar Below Portrait
    const dialY = pY + pSize + 36;
    const dialX = pX + pSize / 2;

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pX, dialY);
    ctx.lineTo(pX + pSize, dialY);
    ctx.stroke();

    ctx.fillStyle = t.secondary;
    ctx.fillRect(pX, dialY - 7, 34, 14);
    ctx.fillStyle = t.bgBottom;
    ctx.font = `600 9px ${IdCardRenderer.#DISPLAY_FONT}`;
    ctx.fillText('AXO', pX + 8, dialY + 3);

    ctx.fillStyle = t.ink;
    ctx.font = `600 10px ${IdCardRenderer.#BODY_FONT}`;
    ctx.fillText('PROTOCOL', pX + 40, dialY + 3);

    ctx.fillStyle = t.bgBottom;
    ctx.beginPath();
    ctx.arc(dialX, dialY, 34, 0, Math.PI * 2);
    ctx.fill();

    // Pulsing ring highlight rotates across the 3 concentric rings per frame
    [34, 27, 20].forEach((radius, idx) => {
      const isActiveRing = idx === frameIdx % 3;
      ctx.strokeStyle = isActiveRing ? t.highlight : idx === 1 ? t.secondary : t.primary;
      ctx.lineWidth = isActiveRing ? 2.4 : 1.2;
      ctx.beginPath();
      ctx.arc(dialX, dialY, radius, 0, Math.PI * 2);
      ctx.stroke();
    });

    ctx.fillStyle = t.secondary;
    ctx.font = `600 12px ${IdCardRenderer.#DISPLAY_FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(`01_${agentNum}`, dialX, dialY + 4);
    ctx.textAlign = 'left';

    // Animated signal bars on right of dial
    ctx.fillStyle = frameIdx % 2 === 0 ? t.secondary : t.primary;
    ctx.fillRect(pX + pSize - 58, dialY - 4, 34, 8);
    ctx.fillStyle = frameIdx % 2 === 0 ? t.primary : t.secondary;
    ctx.fillRect(pX + pSize - 18, dialY - 4, 18, 8);

    // 9. Operator Identity Header & Net Worth / Quote Strip
    const midY = dialY + 46;
    ctx.fillStyle = t.ink;
    ctx.font = `600 28px ${IdCardRenderer.#DISPLAY_FONT}`;
    ctx.fillText(cleanName.slice(0, 22), 34, midY);

    ctx.font = `600 12px ${IdCardRenderer.#DISPLAY_FONT}`;
    const roleW = ctx.measureText(roleTag).width + 20;
    ctx.fillStyle = t.primary;
    ctx.fillRect(34, midY + 8, roleW, 22);
    ctx.fillStyle = t.bgBottom;
    ctx.fillText(roleTag, 44, midY + 23);

    const nwFormatted = Number(netWorth || 100).toLocaleString('en-US', {
      maximumFractionDigits: 1,
    });
    ctx.fillStyle = t.highlight;
    ctx.font = `700 11px ${IdCardRenderer.#BODY_FONT}`;
    ctx.fillText(
      `LV.${level}  •  NET WORTH: AX$${nwFormatted}  •  JOINED ${joinedDate}`,
      34 + roleW + 12,
      midY + 23
    );

    const rawQuote = (customization?.quote || 'Exploring the digital frontier.').replace(/^["']+|["']+$/g, '');
    ctx.fillStyle = t.secondary;
    ctx.font = `italic 12px ${IdCardRenderer.#BODY_FONT}`;
    ctx.fillText(`"${rawQuote.slice(0, 56)}"`, 34, midY + 50);

    // 10. Bottom Tactical Panels: Stats Matrix (Left) + Dossier & Mascot Stamp (Right)
    const boxY = midY + 64;
    const boxH = 266;

    ctx.fillStyle = t.panel;
    ctx.fillRect(34, boxY, 240, boxH);
    ctx.strokeStyle = t.primary;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(34, boxY, 240, boxH);

    ctx.fillStyle = t.secondary;
    ctx.font = `600 13px ${IdCardRenderer.#DISPLAY_FONT}`;
    ctx.fillText('// COMBAT & SOCIAL MATRIX', 48, boxY + 24);

    let sy = boxY + 52;
    for (const row of STAT_ROWS) {
      const val = Math.max(0, Number(stats?.[row.key] ?? 10));
      const filledSegments = Math.max(1, Math.min(10, Math.round(val / 10)));

      ctx.fillStyle = t.ink;
      ctx.font = `600 11px ${IdCardRenderer.#BODY_FONT}`;
      ctx.fillText(row.full, 48, sy);

      ctx.textAlign = 'right';
      ctx.fillStyle = t.secondary;
      ctx.fillText(val.toFixed(1), 258, sy);
      ctx.textAlign = 'left';

      const segW = 18;
      const segGap = 3;
      for (let i = 0; i < 10; i++) {
        ctx.fillStyle = i < filledSegments ? (i >= 7 ? t.secondary : t.primary) : 'rgba(255,255,255,0.10)';
        ctx.fillRect(48 + i * (segW + segGap), sy + 6, segW, 9);
      }

      sy += 42;
    }

    const rX = 288;
    const rW = 218;
    ctx.fillStyle = t.panel;
    ctx.fillRect(rX, boxY, rW, boxH);
    ctx.strokeStyle = t.secondary;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(rX, boxY, rW, boxH);

    ctx.fillStyle = t.primary;
    ctx.font = `600 13px ${IdCardRenderer.#DISPLAY_FONT}`;
    ctx.fillText('// OPERATOR DOSSIER', rX + 14, boxY + 24);

    ctx.fillStyle = t.secondary;
    ctx.font = `600 11px ${IdCardRenderer.#BODY_FONT}`;
    ctx.fillText('LIKES', rX + 14, boxY + 48);

    ctx.fillStyle = t.ink;
    ctx.font = `500 11px ${IdCardRenderer.#BODY_FONT}`;
    const likeLines = this.wrapText(customization?.likes || 'Not set yet', rW - 28).slice(0, 3);
    likeLines.forEach((line, idx) => ctx.fillText(line, rX + 14, boxY + 65 + idx * 15));

    ctx.fillStyle = '#ff5a3c';
    ctx.font = `600 11px ${IdCardRenderer.#BODY_FONT}`;
    ctx.fillText('DISLIKES', rX + 14, boxY + 122);

    ctx.fillStyle = t.ink;
    ctx.font = `500 11px ${IdCardRenderer.#BODY_FONT}`;
    const dislikeLines = this.wrapText(customization?.dislikes || 'Not set yet', rW - 28).slice(0, 3);
    dislikeLines.forEach((line, idx) => ctx.fillText(line, rX + 14, boxY + 139 + idx * 15));

    const stampY = boxY + boxH - 64;
    ctx.fillStyle = t.ink;
    ctx.font = `600 44px ${IdCardRenderer.#DISPLAY_FONT}`;
    ctx.fillText(agentNum, rX + 16, stampY + 46);

    const emblemX = rX + rW - 64;
    const emblemY = stampY + 4;
    ctx.strokeStyle = t.ink;
    ctx.lineWidth = 2;
    ctx.strokeRect(emblemX, emblemY, 48, 48);
    this.#drawMiniAxoStamp(emblemX + 24, emblemY + 25, t.primary, t.ink);

    // 11. Neon Protocol Oath Footer
    const oathTopY = boxY + boxH + 16;
    const maxOathW = W - 68;

    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(34, oathTopY);
    ctx.lineTo(W - 34, oathTopY);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.letterSpacing = '0.8px';

    const line1 = 'A CHOSEN MEMBER WHOSE WILL AND DETERMINATION';
    const line2 = 'WILL CARRY THE FLAMES OF AXOLOSINT';

    let oathSize = 13;
    ctx.font = `700 ${oathSize}px ${IdCardRenderer.#BODY_FONT}`;
    while (ctx.measureText(line1).width > maxOathW && oathSize > 10) {
      oathSize -= 0.5;
      ctx.font = `700 ${oathSize}px ${IdCardRenderer.#BODY_FONT}`;
    }

    ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 2;

    ctx.fillStyle = t.ink;
    ctx.fillText(line1, W / 2, oathTopY + 28);

    const pulseGlow = 8 + (frameIdx % 2) * 8;
    ctx.shadowColor = t.secondary;
    ctx.shadowBlur = pulseGlow;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle = t.secondary;
    ctx.fillText(line2, W / 2, oathTopY + 52);
    ctx.restore();

    // 12. Bottom Edge Tactical Barcode Strip
    const barStripY = H - 22;
    let bx = 22;
    let seed = Number(BigInt(userId || '1314') % 997n) + 17;
    while (bx < W - 26) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      const w = seed % 4 === 0 ? 16 : seed % 2 === 0 ? 8 : 3;
      ctx.fillStyle = seed % 3 === 0 ? t.secondary : t.primary;
      ctx.fillRect(bx, barStripY, Math.min(w, W - 22 - bx), 6);
      bx += w + 5;
    }

  }

  #drawMiniAxoStamp(cx, cy, gillColor, lineColor) {
    const { ctx } = this;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.strokeStyle = gillColor;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(cx - 12, cy - 5);
    ctx.lineTo(cx - 19, cy - 8);
    ctx.moveTo(cx - 13, cy);
    ctx.lineTo(cx - 20, cy);
    ctx.moveTo(cx - 12, cy + 5);
    ctx.lineTo(cx - 19, cy + 8);

    ctx.moveTo(cx + 12, cy - 5);
    ctx.lineTo(cx + 19, cy - 8);
    ctx.moveTo(cx + 13, cy);
    ctx.lineTo(cx + 20, cy);
    ctx.moveTo(cx + 12, cy + 5);
    ctx.lineTo(cx + 19, cy + 8);
    ctx.stroke();

    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 13, 10, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = lineColor;
    ctx.beginPath();
    ctx.arc(cx - 5, cy - 1, 1.5, 0, Math.PI * 2);
    ctx.arc(cx + 5, cy - 1, 1.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy + 1.5, 3.2, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();

    ctx.restore();
  }
}