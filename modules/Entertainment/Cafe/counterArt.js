import { createCanvas } from '@napi-rs/canvas';
import { AttachmentBuilder } from 'discord.js';

export function renderCounterBanner(line1 = 'Welcome to the Lounge!', line2 = 'What can I get started for you today?') {
  const width = 680;
  const height = 210;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  // Deep Star-View Lounge background
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#161822');
  bg.addColorStop(1, '#232636');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Background window + crescent moon + stars
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(24, 18, 210, 115);
  ctx.beginPath();
  ctx.moveTo(129, 18);
  ctx.lineTo(129, 133);
  ctx.stroke();

  ctx.fillStyle = 'rgba(245, 215, 110, 0.78)';
  ctx.beginPath();
  ctx.arc(60, 48, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#181a25';
  ctx.beginPath();
  ctx.arc(65, 45, 10, 0, Math.PI * 2);
  ctx.fill();

  const stars = [
    [98, 38], [170, 44], [204, 62], [86, 76], [190, 92], [610, 34], [645, 68],
  ];
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  for (const [sx, sy] of stars) {
    ctx.beginPath();
    ctx.arc(sx, sy, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Hanging pendant lamp
  ctx.strokeStyle = '#9aa5ce';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(315, 0);
  ctx.lineTo(315, 24);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(315, 36, 14, Math.PI, 0);
  ctx.closePath();
  ctx.strokeStyle = '#f6c177';
  ctx.stroke();

  const glow = ctx.createRadialGradient(315, 40, 4, 315, 75, 95);
  glow.addColorStop(0, 'rgba(246, 193, 119, 0.20)');
  glow.addColorStop(1, 'rgba(246, 193, 119, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(215, 22, 200, 125);

  // --- Axolotl Barista Line Art (Centered at bx = 160) ---
  const bx = 160;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 3 External Frilly Gills on Left & Right
  ctx.strokeStyle = '#eb6f92';
  ctx.lineWidth = 2.4;

  // Left gills
  ctx.beginPath();
  ctx.moveTo(bx - 27, 68);
  ctx.quadraticCurveTo(bx - 44, 60, bx - 46, 65);
  ctx.moveTo(bx - 29, 77);
  ctx.quadraticCurveTo(bx - 48, 75, bx - 49, 80);
  ctx.moveTo(bx - 27, 86);
  ctx.quadraticCurveTo(bx - 44, 90, bx - 44, 95);
  ctx.stroke();

  // Right gills
  ctx.beginPath();
  ctx.moveTo(bx + 27, 68);
  ctx.quadraticCurveTo(bx + 44, 60, bx + 46, 65);
  ctx.moveTo(bx + 29, 77);
  ctx.quadraticCurveTo(bx + 48, 75, bx + 49, 80);
  ctx.moveTo(bx + 27, 86);
  ctx.quadraticCurveTo(bx + 44, 90, bx + 44, 95);
  ctx.stroke();

  // Tiny Barista Visor / Cap on top of head
  ctx.strokeStyle = '#f6c177';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(bx, 58, 13, Math.PI, 0);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(bx - 16, 58);
  ctx.lineTo(bx + 16, 58);
  ctx.stroke();

  // Axolotl Wide Rounded Head
  ctx.strokeStyle = '#f5c2e7';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.ellipse(bx, 78, 29, 22, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Cute dot eyes
  ctx.fillStyle = '#e0def4';
  ctx.beginPath();
  ctx.arc(bx - 12, 76, 2.6, 0, Math.PI * 2);
  ctx.arc(bx + 12, 76, 2.6, 0, Math.PI * 2);
  ctx.fill();

  // Rosy cheek lines
  ctx.strokeStyle = '#eb6f92';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(bx - 19, 82);
  ctx.lineTo(bx - 14, 82);
  ctx.moveTo(bx + 14, 82);
  ctx.lineTo(bx + 19, 82);
  ctx.stroke();

  // Classic happy axolotl 'w' / wide smile
  ctx.strokeStyle = '#e0def4';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(bx, 81, 6, 0.12 * Math.PI, 0.88 * Math.PI);
  ctx.stroke();

  // Body & Cafe Apron
  ctx.strokeStyle = '#f5c2e7';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(bx - 24, 145);
  ctx.quadraticCurveTo(bx - 22, 106, bx - 12, 100);
  ctx.moveTo(bx + 24, 145);
  ctx.quadraticCurveTo(bx + 22, 106, bx + 12, 100);
  ctx.stroke();

  // Apron bib & straps
  ctx.strokeStyle = '#eb6f92';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(bx - 11, 101);
  ctx.lineTo(bx - 13, 145);
  ctx.moveTo(bx + 11, 101);
  ctx.lineTo(bx + 13, 145);
  ctx.moveTo(bx - 12, 114);
  ctx.lineTo(bx + 12, 114);
  ctx.stroke();

  // Cute stubby waving axolotl arm
  ctx.strokeStyle = '#f5c2e7';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(bx + 21, 116);
  ctx.quadraticCurveTo(bx + 35, 110, bx + 33, 102);
  ctx.stroke();

  // --- Steaming Coffee Cup on Counter ---
  const cx = 74;
  ctx.strokeStyle = '#9ccfd8';
  ctx.lineWidth = 2.2;
  ctx.strokeRect(cx - 12, 126, 24, 19);
  ctx.beginPath();
  ctx.arc(cx + 12, 135, 5, -Math.PI / 2, Math.PI / 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(156, 207, 216, 0.65)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(cx - 4, 121);
  ctx.quadraticCurveTo(cx - 8, 114, cx - 3, 108);
  ctx.moveTo(cx + 5, 121);
  ctx.quadraticCurveTo(cx + 9, 114, cx + 4, 108);
  ctx.stroke();

  // --- Cafe Countertop ---
  ctx.fillStyle = '#1b1d2b';
  ctx.fillRect(0, 145, width, height - 145);

  ctx.strokeStyle = '#f6c177';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(0, 145);
  ctx.lineTo(width, 145);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(246, 193, 119, 0.25)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, 154);
  ctx.lineTo(width, 154);
  ctx.stroke();

  ctx.fillStyle = 'rgba(246, 193, 119, 0.85)';
  ctx.font = 'bold 12px sans-serif';
  ctx.fillText("★ AXO'S STAR-VIEW LOUNGE — COUNTER 01", 24, 184);

  // --- Dialogue Speech Bubble on the Right ---
  const bx0 = 242;
  const by0 = 32;
  const bw = 414;
  const bh = 96;
  const r = 14;

  ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.strokeStyle = '#c4a7e7';
  ctx.lineWidth = 2;

  ctx.beginPath();
  ctx.moveTo(bx0 + r, by0);
  ctx.lineTo(bx0 + bw - r, by0);
  ctx.quadraticCurveTo(bx0 + bw, by0, bx0 + bw, by0 + r);
  ctx.lineTo(bx0 + bw, by0 + bh - r);
  ctx.quadraticCurveTo(bx0 + bw, by0 + bh, bx0 + bw - r, by0 + bh);
  ctx.lineTo(bx0 + r, by0 + bh);
  ctx.quadraticCurveTo(bx0, by0 + bh, bx0, by0 + bh - r);
  ctx.lineTo(bx0, 82);
  ctx.lineTo(bx0 - 16, 76);
  ctx.lineTo(bx0, 66);
  ctx.lineTo(bx0, by0 + r);
  ctx.quadraticCurveTo(bx0, by0, bx0 + r, by0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Dialogue Header & Lines
  ctx.fillStyle = '#eb6f92';
  ctx.font = 'bold 13px sans-serif';
  ctx.fillText('AXO • HEAD BARISTA', bx0 + 20, by0 + 26);

  ctx.fillStyle = '#e0def4';
  ctx.font = '15px sans-serif';
  const safe1 = line1.length > 42 ? `${line1.slice(0, 39)}...` : line1;
  const safe2 = line2.length > 42 ? `${line2.slice(0, 39)}...` : line2;
  ctx.fillText(`"${safe1}`, bx0 + 20, by0 + 52);
  ctx.fillText(`${safe2}"`, bx0 + 20, by0 + 74);

  return new AttachmentBuilder(canvas.toBuffer('image/png'), { name: 'cafe-counter.png' });
}