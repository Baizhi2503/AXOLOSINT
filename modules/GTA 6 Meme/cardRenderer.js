import { loadImage } from '@napi-rs/canvas';
import { BaseRenderer } from '../../core/renderer.js';

export const ICON_CHOICES = [
  { name: 'Heart (♥)', value: 'heart' },
  { name: 'Star (★)', value: 'star' },
  { name: 'Cash ($)', value: 'cash' },
  { name: 'Skull (☠)', value: 'skull' },
  { name: 'Fire (Flame)', value: 'fire' },
  { name: 'Lightning Bolt (⚡)', value: 'bolt' },
  { name: 'Crown (♛)', value: 'crown' },
  { name: 'Cyber Shield', value: 'shield' },
  { name: 'Lock (Security)', value: 'lock' },
  { name: 'Crosshair / Target', value: 'target' },
  { name: 'Warning (!)', value: 'warning' },
  { name: 'Eye / Recon', value: 'eye' },
  { name: 'None', value: 'none' },
];

export class Gta6CardRenderer extends BaseRenderer {
  static #DISPLAY = '"Oswald","Arial Narrow",Impact,sans-serif';
  static #BODY = '"Montserrat",system-ui,sans-serif';

  static #ACCENTS = {
    pink: '#ff4f9e',
    cyan: '#33c6ff',
    amber: '#ffb21f',
    green: '#4fdc7b',
    red: '#ff5a3c',
  };

  static normalizeHex(input, fallback = '#ff4f9e') {
    if (!input) return fallback;
    const cleaned = input.trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
      const expanded = cleaned.split('').map((ch) => ch + ch).join('');
      return `#${expanded.toLowerCase()}`;
    }
    if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
      return `#${cleaned.toLowerCase()}`;
    }
    return fallback;
  }

  constructor() {
    super(2016, 1216);
  }

  async render({
    title,
    objective,
    bonusLine = '',
    icon = 'heart',
    accent = 'pink',
    avatarUrl = null,
    tvEffect = true,
    asGif = false,
    seed = Math.floor(Math.random() * 100000),
  }) {
    const accentColor =
      Gta6CardRenderer.#ACCENTS[accent] ||
      Gta6CardRenderer.normalizeHex(accent, Gta6CardRenderer.#ACCENTS.pink);

    // Preload avatar once so multi-frame GIF encoding doesn't re-fetch the image
    let loadedAvatar = null;
    if (avatarUrl) {
      try {
        loadedAvatar = await loadImage(avatarUrl);
      } catch {
        loadedAvatar = null;
      }
    }

    const sceneConfig = {
      title,
      objective,
      bonusLine,
      icon,
      accentColor,
      loadedAvatar,
      tvEffect,
      seed,
    };

    if (!asGif) {
      this.#paintScene(sceneConfig, 0);
      return this.toPngBuffer();
    }

    const frames = [0, 1, 2, 3].map((frameIdx) => () => this.#paintScene(sceneConfig, frameIdx));
    return this.toGifBuffer(frames, { delay: 140, scale: 0.5 });
  }

  #paintScene({ title, objective, bonusLine, icon, accentColor, loadedAvatar, tvEffect, seed }, frameIdx = 0) {
    const { ctx, width: W, height: H } = this;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0c0e20';
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    if (tvEffect) {
      ctx.translate(W / 2, H / 2);
      ctx.rotate(-0.012);
      ctx.scale(1.035, 1.035);
      ctx.translate(-W / 2, -H / 2);
    }

    this.#drawMap(seed);

    const cx = 92;
    const cw = W - 92 - 96;
    const padL = 72;
    const padR = 80;
    const pS = 180;
    const gap = 36;
    const titleMaxW = cw - padL - pS - gap - padR;

    const cleanTitle = (title || ' ').toUpperCase();
    let tSize = 116;
    ctx.font = `600 ${tSize}px ${Gta6CardRenderer.#DISPLAY}`;
    while (ctx.measureText(cleanTitle).width > titleMaxW && tSize > 80) {
      tSize -= 2;
      ctx.font = `600 ${tSize}px ${Gta6CardRenderer.#DISPLAY}`;
    }

    const tLines = this.wrapText(cleanTitle, titleMaxW);
    const tLH = tSize * 1.02;
    const titleBlock = tLines.length * tLH;

    const rSize = 70;
    const rLH = 96;
    const iconW = icon === 'none' ? 0 : rSize * 1.48;
    ctx.font = `500 ${rSize}px ${Gta6CardRenderer.#BODY}`;
    const rLines = bonusLine.trim() ? this.wrapText(bonusLine, cw - padL - padR - iconW) : [];

    const dSize = 74;
    const dLH = 104;
    ctx.font = `500 ${dSize}px ${Gta6CardRenderer.#BODY}`;
    const dLines = objective.trim() ? this.wrapText(objective, cw - padL - padR) : [];

    const top = 60;
    const headH = Math.max(pS, titleBlock);
    let cardH = top + headH + 40;
    if (rLines.length) cardH += rLines.length * rLH + 10;
    if (dLines.length) cardH += dLines.length * dLH;
    cardH += 60;

    const cy = Math.max(30, Math.round((H - cardH) / 2) - 10);

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,20,.4)';
    ctx.shadowBlur = 40;
    ctx.shadowOffsetY = 10;
    ctx.fillStyle = 'rgba(22,24,58,.9)';
    ctx.fillRect(cx, cy, cw, cardH);
    ctx.restore();

    ctx.fillStyle = accentColor;
    ctx.fillRect(cx, cy, cw, 12);

    const px = cx + padL;
    const py = cy + top + (headH - pS) / 2 + 2;
    this.#drawPortrait(px, py, pS, accentColor, loadedAvatar);

    ctx.fillStyle = '#f4f4f8';
    ctx.font = `600 ${tSize}px ${Gta6CardRenderer.#DISPLAY}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    const tx = px + pS + gap + 6;
    let ty = cy + top + (headH - titleBlock) / 2 + tSize * 0.86;
    for (const line of tLines) {
      ctx.fillText(line, tx, ty);
      ty += tLH;
    }

    let y = cy + top + headH + 40;
    if (rLines.length) {
      rLines.forEach((line, i) => {
        const base = y + rSize * 0.82 + i * rLH;
        if (i === 0 && iconW) {
          this.#drawIcon(icon, cx + padL, base - rSize * 0.32, rSize, accentColor);
        }
        ctx.fillStyle = '#f2f2f6';
        ctx.font = `500 ${rSize}px ${Gta6CardRenderer.#BODY}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(line, cx + padL + iconW, base);
      });
      y += rLines.length * rLH + 10;
    }

    if (dLines.length) {
      ctx.fillStyle = '#f2f2f6';
      ctx.font = `500 ${dSize}px ${Gta6CardRenderer.#BODY}`;
      dLines.forEach((line, i) => {
        ctx.fillText(line, cx + padL, y + dSize * 0.9 + i * dLH);
      });
    }

    ctx.restore();

    if (tvEffect) {
      this.#drawTvShader(frameIdx);
    }
  }

  #createRng(seed) {
    let s = seed >>> 0 || 1;
    return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  }

  #drawMap(seed) {
    const { ctx: m, width: W, height: H } = this;
    const r = this.#createRng(seed);

    const wg = m.createLinearGradient(W, 0, 0, H);
    wg.addColorStop(0, '#2e8fdc');
    wg.addColorStop(1, '#4cb6ef');
    m.fillStyle = wg;
    m.fillRect(0, 0, W, H);

    const a = 1500 + r() * 400;
    const b = -200 + r() * 200;
    const ph = r() * 6;
    const amp = 40 + r() * 40;
    const coast = (y) => a + (b - a) * (y / H) + Math.sin(y / 170 + ph) * amp + Math.sin(y / 53 + ph * 2) * 10;

    const poly = (off) => {
      m.beginPath();
      m.moveTo(-50, -50);
      for (let y = -50; y <= H + 50; y += 10) {
        m.lineTo(coast(y) + off, y);
      }
      m.lineTo(-50, H + 50);
      m.closePath();
    };

    m.fillStyle = 'rgba(140,214,248,.55)';
    poly(70);
    m.fill();

    m.fillStyle = '#ecdb93';
    poly(0);
    m.fill();

    const sand = 150 + r() * 60;
    m.fillStyle = '#c7cbd3';
    poly(-sand);
    m.fill();

    m.save();
    poly(-sand - 10);
    m.clip();
    m.translate(W / 2, H / 2);
    m.rotate(-0.5 + r() * 0.1);
    m.translate(-W / 2, -H / 2);

    const cw = 250;
    const ch = 190;
    const road = 30;
    for (let gx = -900; gx < W + 900; gx += cw + road) {
      for (let gy = -900; gy < H + 900; gy += ch + road) {
        this.drawRoundRect(gx, gy, cw, ch, 22);
        m.fillStyle = '#b8bdc7';
        m.fill();

        this.drawRoundRect(gx + 6, gy + 6, cw - 12, ch - 12, 18);
        m.fillStyle = '#d3d6dd';
        m.fill();

        const n = 1 + Math.floor(r() * 4);
        for (let i = 0; i < n; i++) {
          const bw = 40 + r() * 110;
          const bh = 30 + r() * 80;
          const bx = gx + 14 + r() * (cw - bw - 28);
          const by = gy + 14 + r() * (ch - bh - 28);

          if (r() < 0.38) {
            m.fillStyle = '#2c69c4';
            this.drawRoundRect(bx, by, bw, bh, 4);
            m.fill();

            m.fillStyle = '#4c95ee';
            this.drawRoundRect(bx - 8, by - 10, bw, bh, 4);
            m.fill();

            m.strokeStyle = 'rgba(255,255,255,.35)';
            m.lineWidth = 2;
            m.stroke();
          } else {
            m.fillStyle = '#c0c4cc';
            this.drawRoundRect(bx, by, bw, bh, 6);
            m.fill();
          }
        }
      }
    }
    m.restore();

    m.strokeStyle = '#e7dfb4';
    m.lineWidth = 46;
    m.lineJoin = 'round';
    m.beginPath();
    for (let y = -50; y <= H + 50; y += 10) {
      const x = coast(y) - sand - 60;
      y === -50 ? m.moveTo(x, y) : m.lineTo(x, y);
    }
    m.stroke();

    m.strokeStyle = 'rgba(255,255,255,.55)';
    m.lineWidth = 3;
    m.setLineDash([22, 18]);
    m.stroke();
    m.setLineDash([]);
  }

  #drawPortrait(px, py, pS, accentColor, img) {
    const { ctx: c } = this;
    c.fillStyle = accentColor;
    c.fillRect(px - 6, py - 6, pS + 12, pS + 12);

    c.save();
    c.beginPath();
    c.rect(px, py, pS, pS);
    c.clip();

    if (img) {
      const iw = img.naturalWidth || img.width;
      const ih = img.naturalHeight || img.height;
      const s = Math.max(pS / iw, pS / ih);
      const dw = iw * s;
      const dh = ih * s;
      c.drawImage(img, px + (pS - dw) / 2, py + (pS - dh) / 2, dw, dh);
    } else {
      c.fillStyle = '#3a3f6e';
      c.fillRect(px, py, pS, pS);
      c.fillStyle = '#6a70a8';
      c.beginPath();
      c.arc(px + pS / 2, py + pS * 0.42, pS * 0.2, 0, Math.PI * 2);
      c.fill();
      c.beginPath();
      c.ellipse(px + pS / 2, py + pS * 1.02, pS * 0.42, pS * 0.36, 0, Math.PI, 0);
      c.fill();
    }

    c.restore();
  }

  #drawIcon(type, x, cy, s, color) {
    const { ctx: c } = this;
    c.save();
    c.fillStyle = color;
    c.strokeStyle = color;
    c.lineWidth = s * 0.11;
    c.lineCap = 'round';
    c.lineJoin = 'round';

    const px = x + s * 0.18;
    c.beginPath();
    c.moveTo(px - s * 0.16, cy);
    c.lineTo(px + s * 0.16, cy);
    c.moveTo(px, cy - s * 0.16);
    c.lineTo(px, cy + s * 0.16);
    c.stroke();

    const iw = s * 0.82;
    const ic = x + s * 0.52 + iw / 2;
    const r = iw * 0.48;

    switch (type) {
      case 'heart': {
        const t = cy - iw * 0.38;
        const hw = iw / 2;
        c.beginPath();
        c.moveTo(ic, cy + iw * 0.42);
        c.bezierCurveTo(ic - hw * 1.25, cy - iw * 0.05, ic - hw * 0.95, t - iw * 0.28, ic, t + iw * 0.1);
        c.bezierCurveTo(ic + hw * 0.95, t - iw * 0.28, ic + hw * 1.25, cy - iw * 0.05, ic, cy + iw * 0.42);
        c.fill();
        break;
      }
      case 'star': {
        c.beginPath();
        for (let i = 0; i < 10; i++) {
          const rad = i % 2 ? iw * 0.22 : iw * 0.5;
          const ang = -Math.PI / 2 + (i * Math.PI) / 5;
          c.lineTo(ic + Math.cos(ang) * rad, cy + Math.sin(ang) * rad);
        }
        c.closePath();
        c.fill();
        break;
      }
      case 'cash': {
        c.font = `600 ${iw * 1.15}px ${Gta6CardRenderer.#DISPLAY}`;
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText('$', ic, cy + iw * 0.04);
        break;
      }
      case 'skull': {
        c.beginPath();
        c.arc(ic, cy - r * 0.15, r * 0.72, Math.PI * 0.85, Math.PI * 0.15, false);
        c.lineTo(ic + r * 0.42, cy + r * 0.72);
        c.lineTo(ic - r * 0.42, cy + r * 0.72);
        c.closePath();
        c.fill();
        c.fillStyle = '#16183a';
        c.beginPath();
        c.arc(ic - r * 0.28, cy - r * 0.1, r * 0.19, 0, Math.PI * 2);
        c.arc(ic + r * 0.28, cy - r * 0.1, r * 0.19, 0, Math.PI * 2);
        c.fill();
        c.fillRect(ic - r * 0.22, cy + r * 0.42, r * 0.12, r * 0.32);
        c.fillRect(ic + r * 0.1, cy + r * 0.42, r * 0.12, r * 0.32);
        break;
      }
      case 'fire': {
        c.beginPath();
        c.moveTo(ic, cy - r * 0.95);
        c.bezierCurveTo(ic + r * 0.85, cy - r * 0.2, ic + r * 0.75, cy + r * 0.85, ic, cy + r * 0.85);
        c.bezierCurveTo(ic - r * 0.75, cy + r * 0.85, ic - r * 0.85, cy - r * 0.2, ic, cy - r * 0.95);
        c.fill();
        c.fillStyle = '#16183a';
        c.beginPath();
        c.arc(ic, cy + r * 0.35, r * 0.26, 0, Math.PI * 2);
        c.fill();
        break;
      }
      case 'bolt': {
        c.beginPath();
        c.moveTo(ic + r * 0.15, cy - r * 0.95);
        c.lineTo(ic - r * 0.55, cy + r * 0.1);
        c.lineTo(ic - r * 0.05, cy + r * 0.1);
        c.lineTo(ic - r * 0.2, cy + r * 0.95);
        c.lineTo(ic + r * 0.55, cy - r * 0.1);
        c.lineTo(ic + r * 0.05, cy - r * 0.1);
        c.closePath();
        c.fill();
        break;
      }
      case 'crown': {
        c.beginPath();
        c.moveTo(ic - r * 0.82, cy + r * 0.55);
        c.lineTo(ic - r * 0.92, cy - r * 0.45);
        c.lineTo(ic - r * 0.35, cy + r * 0.05);
        c.lineTo(ic, cy - r * 0.65);
        c.lineTo(ic + r * 0.35, cy + r * 0.05);
        c.lineTo(ic + r * 0.92, cy - r * 0.45);
        c.lineTo(ic + r * 0.82, cy + r * 0.55);
        c.closePath();
        c.fill();
        break;
      }
      case 'shield': {
        c.beginPath();
        c.moveTo(ic, cy - r * 0.88);
        c.lineTo(ic + r * 0.78, cy - r * 0.52);
        c.quadraticCurveTo(ic + r * 0.78, cy + r * 0.45, ic, cy + r * 0.92);
        c.quadraticCurveTo(ic - r * 0.78, cy + r * 0.45, ic - r * 0.78, cy - r * 0.52);
        c.closePath();
        c.fill();
        break;
      }
      case 'lock': {
        c.lineWidth = s * 0.12;
        c.beginPath();
        c.arc(ic, cy - r * 0.22, r * 0.42, Math.PI, 0);
        c.stroke();
        this.drawRoundRect(ic - r * 0.65, cy - r * 0.2, r * 1.3, r * 1.05, 6);
        c.fill();
        c.fillStyle = '#16183a';
        c.beginPath();
        c.arc(ic, cy + r * 0.28, r * 0.16, 0, Math.PI * 2);
        c.fill();
        break;
      }
      case 'target': {
        c.lineWidth = s * 0.09;
        c.beginPath();
        c.arc(ic, cy, r * 0.72, 0, Math.PI * 2);
        c.stroke();
        c.beginPath();
        c.moveTo(ic, cy - r * 0.98);
        c.lineTo(ic, cy - r * 0.45);
        c.moveTo(ic, cy + r * 0.45);
        c.lineTo(ic, cy + r * 0.98);
        c.moveTo(ic - r * 0.98, cy);
        c.lineTo(ic - r * 0.45, cy);
        c.moveTo(ic + r * 0.45, cy);
        c.lineTo(ic + r * 0.98, cy);
        c.stroke();
        c.beginPath();
        c.arc(ic, cy, r * 0.18, 0, Math.PI * 2);
        c.fill();
        break;
      }
      case 'warning': {
        c.beginPath();
        c.moveTo(ic, cy - r * 0.88);
        c.lineTo(ic + r * 0.92, cy + r * 0.78);
        c.lineTo(ic - r * 0.92, cy + r * 0.78);
        c.closePath();
        c.fill();
        c.fillStyle = '#16183a';
        c.fillRect(ic - r * 0.1, cy - r * 0.3, r * 0.2, r * 0.56);
        c.beginPath();
        c.arc(ic, cy + r * 0.5, r * 0.12, 0, Math.PI * 2);
        c.fill();
        break;
      }
      case 'eye': {
        c.beginPath();
        c.moveTo(ic - r * 0.95, cy);
        c.quadraticCurveTo(ic, cy - r * 0.85, ic + r * 0.95, cy);
        c.quadraticCurveTo(ic, cy + r * 0.85, ic - r * 0.95, cy);
        c.fill();
        c.fillStyle = '#16183a';
        c.beginPath();
        c.arc(ic, cy, r * 0.38, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = color;
        c.beginPath();
        c.arc(ic, cy, r * 0.18, 0, Math.PI * 2);
        c.fill();
        break;
      }
    }
    c.restore();
  }

  #drawTvShader(frameIdx = 0) {
    const { ctx: c, width: W, height: H } = this;
    c.save();

    // Subtle scanline drift & CRT flicker across GIF frames
    const scanOffset = frameIdx % 4;
    const flickerAlpha = 0.05 + (frameIdx % 2) * 0.015;

    c.globalAlpha = flickerAlpha;
    c.fillStyle = '#000';
    for (let x = scanOffset; x < W; x += 4) {
      c.fillRect(x, 0, 1, H);
    }

    c.globalAlpha = 1;
    const mg = c.createLinearGradient(0, H * 0.15, W, H * 0.85);
    mg.addColorStop(0, 'rgba(255,255,255,0)');
    mg.addColorStop(0.45, 'rgba(160,190,255,.06)');
    mg.addColorStop(0.55, 'rgba(255,170,220,.05)');
    mg.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = mg;
    c.fillRect(0, 0, W, H);

    const gl = c.createRadialGradient(W * 0.85, H * 0.05, 0, W * 0.85, H * 0.05, W * 0.6);
    gl.addColorStop(0, 'rgba(255,255,255,.10)');
    gl.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = gl;
    c.fillRect(0, 0, W, H);

    const vg = c.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, W * 0.72);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,10,.38)');
    c.fillStyle = vg;
    c.fillRect(0, 0, W, H);

    c.restore();
  }
}