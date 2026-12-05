import { loadImage } from '@napi-rs/canvas';
import { AttachmentBuilder } from 'discord.js';
import { BaseRenderer } from '../../../core/renderer.js';

export class WelcomeRenderer extends BaseRenderer {
  constructor() {
    super(820, 260);
  }

  async render({ username, avatarUrl, memberCount }) {
    const { ctx, width: W, height: H } = this;

    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#121420');
    bg.addColorStop(1, '#1f2336');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = 'rgba(255, 79, 158, 0.25)';
    ctx.lineWidth = 2;
    this.drawRoundRect(12, 12, W - 24, H - 24, 16);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(51, 198, 255, 0.06)';
    ctx.lineWidth = 1;
    for (let x = 28; x < W - 20; x += 36) {
      ctx.beginPath();
      ctx.moveTo(x, 14);
      ctx.lineTo(x, H - 14);
      ctx.stroke();
    }
    for (let y = 28; y < H - 20; y += 36) {
      ctx.beginPath();
      ctx.moveTo(14, y);
      ctx.lineTo(W - 14, y);
      ctx.stroke();
    }

    const stars = [
      [60, 42], [115, 30], [210, 48], [480, 36], [560, 52], [755, 44], [780, 90],
    ];
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    for (const [sx, sy] of stars) {
      ctx.beginPath();
      ctx.arc(sx, sy, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }

    const axX = 112;
    const axY = 148;
    const glow = ctx.createRadialGradient(axX, axY, 10, axX, axY, 95);
    glow.addColorStop(0, 'rgba(255, 79, 158, 0.22)');
    glow.addColorStop(1, 'rgba(255, 79, 158, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(16, 40, 200, 200);

    this.#drawAxolotlMascot(axX, axY);

    const avSize = 96;
    const avX = 228;
    const avY = Math.round((H - avSize) / 2);

    ctx.save();
    ctx.beginPath();
    ctx.arc(avX + avSize / 2, avY + avSize / 2, avSize / 2 + 4, 0, Math.PI * 2);
    ctx.fillStyle = '#ff4f9e';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(avX + avSize / 2, avY + avSize / 2, avSize / 2, 0, Math.PI * 2);
    ctx.clip();

    let avatarImg = null;
    if (avatarUrl) {
      try {
        avatarImg = await loadImage(avatarUrl);
      } catch {
        avatarImg = null;
      }
    }

    if (avatarImg) {
      ctx.drawImage(avatarImg, avX, avY, avSize, avSize);
    } else {
      ctx.fillStyle = '#2a2e45';
      ctx.fillRect(avX, avY, avSize, avSize);
    }
    ctx.restore();

    const textX = avX + avSize + 28;
    const maxTextW = W - textX - 36;

    ctx.fillStyle = '#33c6ff';
    ctx.font = '600 14px "Montserrat", sans-serif';
    ctx.fillText('NEW OPERATOR CONNECTED • AXOLOSINT', textX, 76);

    let nameSize = 36;
    const cleanName = username || 'New Member';
    ctx.font = `600 ${nameSize}px "Oswald", sans-serif`;
    while (ctx.measureText(cleanName).width > maxTextW && nameSize > 22) {
      nameSize -= 2;
      ctx.font = `600 ${nameSize}px "Oswald", sans-serif`;
    }

    ctx.fillStyle = '#f4f4f8';
    ctx.fillText(cleanName, textX, 122);

    ctx.fillStyle = '#e0def4';
    ctx.font = '500 18px "Montserrat", sans-serif';
    ctx.fillText('Welcome to our cybersecurity learning community ^^', textX, 158);

    const badgeText = `MEMBER #${memberCount}`;
    ctx.font = '600 13px "Montserrat", sans-serif';
    const badgeW = ctx.measureText(badgeText).width + 24;
    this.drawRoundRect(textX, 178, badgeW, 28, 8);
    ctx.fillStyle = 'rgba(255, 79, 158, 0.16)';
    ctx.fill();
    ctx.strokeStyle = '#ff4f9e';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#ff85bc';
    ctx.fillText(badgeText, textX + 12, 197);

    return new AttachmentBuilder(this.toPngBuffer(), { name: 'axo-welcome.png' });
  }

  #drawAxolotlMascot(bx, by) {
    const { ctx } = this;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.strokeStyle = '#eb6f92';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(bx - 34, by - 14);
    ctx.quadraticCurveTo(bx - 56, by - 24, bx - 59, by - 17);
    ctx.moveTo(bx - 36, by - 2);
    ctx.quadraticCurveTo(bx - 60, by - 5, bx - 62, by + 2);
    ctx.moveTo(bx - 34, by + 10);
    ctx.quadraticCurveTo(bx - 56, by + 15, bx - 56, by + 22);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(bx + 34, by - 14);
    ctx.quadraticCurveTo(bx + 56, by - 24, bx + 59, by - 17);
    ctx.moveTo(bx + 36, by - 2);
    ctx.quadraticCurveTo(bx + 60, by - 5, bx + 62, by + 2);
    ctx.moveTo(bx + 34, by + 10);
    ctx.quadraticCurveTo(bx + 56, by + 15, bx + 56, by + 22);
    ctx.stroke();

    ctx.strokeStyle = '#f5c2e7';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(bx, by, 38, 29, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#e0def4';
    ctx.beginPath();
    ctx.arc(bx - 15, by - 3, 3.2, 0, Math.PI * 2);
    ctx.arc(bx + 15, by - 3, 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#eb6f92';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bx - 24, by + 5);
    ctx.lineTo(bx - 17, by + 5);
    ctx.moveTo(bx + 17, by + 5);
    ctx.lineTo(bx + 24, by + 5);
    ctx.stroke();

    ctx.strokeStyle = '#e0def4';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(bx, by + 4, 8, 0.12 * Math.PI, 0.88 * Math.PI);
    ctx.stroke();

    ctx.strokeStyle = '#f5c2e7';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(bx - 26, by + 68);
    ctx.quadraticCurveTo(bx - 24, by + 34, bx - 14, by + 28);
    ctx.moveTo(bx + 26, by + 68);
    ctx.quadraticCurveTo(bx + 24, by + 34, bx + 14, by + 28);
    ctx.stroke();

    ctx.strokeStyle = '#33c6ff';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(bx - 15, by + 38);
    ctx.lineTo(bx, by + 45);
    ctx.lineTo(bx + 15, by + 38);
    ctx.stroke();

    ctx.strokeStyle = '#f5c2e7';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(bx + 25, by + 44);
    ctx.quadraticCurveTo(bx + 44, by + 34, bx + 42, by + 22);
    ctx.stroke();

    ctx.strokeStyle = '#f6c177';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(bx + 48, by + 16);
    ctx.lineTo(bx + 54, by + 11);
    ctx.moveTo(bx + 51, by + 23);
    ctx.lineTo(bx + 58, by + 21);
    ctx.stroke();

    ctx.restore();
  }
}