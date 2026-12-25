import QRCode from 'qrcode';

export interface UpiPosterOptions {
  upiUri: string;
  upiId: string;
  cartName: string;
  payeeName: string;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function isFinderModule(r: number, c: number, count: number): boolean {
  return (
    (r < 7 && c < 7) ||
    (r < 7 && c >= count - 7) ||
    (r >= count - 7 && c < 7)
  );
}

/**
 * Generates a high-resolution, print-ready colorful UPI QR standee PNG data URL
 * using the same colorful DesignerQrCode styling (gradient modules, colored finder eyes, FOW logo).
 */
export async function generateColorfulUpiPosterPng(
  opts: UpiPosterOptions
): Promise<string> {
  const W = 900;
  const H = 1320;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  const logoImg = await loadImage('/fow-logo-192.png');

  // 1. Outer vibrant frame background
  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  bgGrad.addColorStop(0, '#1d4ed8');
  bgGrad.addColorStop(0.5, '#2563eb');
  bgGrad.addColorStop(1, '#0f766e');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // 2. Inner white rounded standee card
  const pad = 28;
  const cardX = pad;
  const cardY = pad;
  const cardW = W - pad * 2;
  const cardH = H - pad * 2;

  ctx.save();
  ctx.shadowColor = 'rgba(15, 23, 42, 0.25)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 36);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();

  // Clip inside card for bottom color stripe
  ctx.save();
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 36);
  ctx.clip();

  // 3. Top Header: Logo + Store Name + "ACCEPTED HERE"
  const centerX = W / 2;
  let cursorY = cardY + 56;

  if (logoImg) {
    const logoSize = 72;
    ctx.drawImage(logoImg, centerX - logoSize / 2, cursorY, logoSize, logoSize);
    cursorY += logoSize + 18;
  } else {
    cursorY += 10;
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = '#0f172a';
  ctx.font = '800 38px "Segoe UI", system-ui, -apple-system, sans-serif';
  ctx.fillText(opts.cartName || 'Food on Wheels', centerX, cursorY, cardW - 80);
  cursorY += 38;

  // "UPI PAYMENTS ACCEPTED HERE" pill
  const pillW = 360;
  const pillH = 38;
  const pillGrad = ctx.createLinearGradient(centerX - pillW / 2, 0, centerX + pillW / 2, 0);
  pillGrad.addColorStop(0, '#059669');
  pillGrad.addColorStop(1, '#2563eb');
  drawRoundedRect(ctx, centerX - pillW / 2, cursorY - 26, pillW, pillH, 19);
  ctx.fillStyle = pillGrad;
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 18px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('UPI PAYMENTS ACCEPTED HERE', centerX, cursorY - 1);
  cursorY += 34;

  // Divider line
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cardX + 70, cursorY);
  ctx.lineTo(cardX + cardW - 70, cursorY);
  ctx.stroke();
  cursorY += 42;

  // Payee Name
  ctx.fillStyle = '#1e293b';
  ctx.font = '700 30px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(opts.payeeName || opts.cartName || 'Merchant', centerX, cursorY, cardW - 80);
  cursorY += 42;

  // 4. Colorful Designer QR Code inside gradient frame
  const qrFrameSize = 510;
  const qrFrameX = centerX - qrFrameSize / 2;
  const qrFrameY = cursorY;

  ctx.save();
  ctx.shadowColor = 'rgba(16, 185, 129, 0.28)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 10;
  const frameGrad = ctx.createLinearGradient(
    qrFrameX,
    qrFrameY,
    qrFrameX + qrFrameSize,
    qrFrameY + qrFrameSize
  );
  frameGrad.addColorStop(0, '#10b981');
  frameGrad.addColorStop(0.5, '#2563eb');
  frameGrad.addColorStop(1, '#dc2626');
  drawRoundedRect(ctx, qrFrameX, qrFrameY, qrFrameSize, qrFrameSize, 30);
  ctx.fillStyle = frameGrad;
  ctx.fill();
  ctx.restore();

  // White QR backing
  const innerPad = 14;
  const qrBoxSize = qrFrameSize - innerPad * 2;
  const qrBoxX = qrFrameX + innerPad;
  const qrBoxY = qrFrameY + innerPad;
  drawRoundedRect(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 20);
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  // Render QR matrix with DesignerQrCode styling
  const qr = QRCode.create(opts.upiUri, { errorCorrectionLevel: 'H' });
  const matrix = qr.modules;
  const count = matrix.size;
  const quiet = 2;
  const total = count + quiet * 2;
  const cell = qrBoxSize / total;

  const dotGrad = ctx.createLinearGradient(qrBoxX, qrBoxY, qrBoxX + qrBoxSize, qrBoxY + qrBoxSize);
  dotGrad.addColorStop(0, '#0f172a');
  dotGrad.addColorStop(0.5, '#047857');
  dotGrad.addColorStop(1, '#1d4ed8');

  const centerRadius = Math.max(2, Math.floor(count * 0.11));
  const mid = (count - 1) / 2;

  ctx.fillStyle = dotGrad;
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (!matrix.get(r, c)) continue;
      if (isFinderModule(r, c, count)) continue;
      if (Math.abs(r - mid) <= centerRadius && Math.abs(c - mid) <= centerRadius) {
        continue;
      }
      const x = qrBoxX + (c + quiet + 0.08) * cell;
      const y = qrBoxY + (r + quiet + 0.08) * cell;
      drawRoundedRect(ctx, x, y, 0.84 * cell, 0.84 * cell, 0.28 * cell);
      ctx.fill();
    }
  }

  const drawFinderEye = (ox: number, oy: number, color: string) => {
    const ex = qrBoxX + (ox + quiet) * cell;
    const ey = qrBoxY + (oy + quiet) * cell;
    drawRoundedRect(ctx, ex, ey, 7 * cell, 7 * cell, 1.8 * cell);
    ctx.fillStyle = color;
    ctx.fill();

    drawRoundedRect(ctx, ex + cell, ey + cell, 5 * cell, 5 * cell, 1.1 * cell);
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    drawRoundedRect(ctx, ex + 2 * cell, ey + 2 * cell, 3 * cell, 3 * cell, 0.8 * cell);
    ctx.fillStyle = color;
    ctx.fill();
  };

  drawFinderEye(0, 0, '#059669');
  drawFinderEye(count - 7, 0, '#2563eb');
  drawFinderEye(0, count - 7, '#dc2626');

  // Center FOW Logo badge
  const centerBoxSize = (centerRadius * 2 + 1.4) * cell;
  const cBoxX = qrBoxX + qrBoxSize / 2 - centerBoxSize / 2;
  const cBoxY = qrBoxY + qrBoxSize / 2 - centerBoxSize / 2;
  drawRoundedRect(ctx, cBoxX, cBoxY, centerBoxSize, centerBoxSize, 1.5 * cell);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = Math.max(2, 0.35 * cell);
  ctx.strokeStyle = '#10b981';
  ctx.stroke();

  if (logoImg) {
    const logoPad = 0.55 * cell;
    ctx.drawImage(
      logoImg,
      cBoxX + logoPad,
      cBoxY + logoPad,
      centerBoxSize - logoPad * 2,
      centerBoxSize - logoPad * 2
    );
  }

  cursorY = qrFrameY + qrFrameSize + 44;

  // 5. UPI ID & Scan prompt
  ctx.fillStyle = '#64748b';
  ctx.font = '600 20px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('SCAN & PAY USING ANY UPI APP', centerX, cursorY);
  cursorY += 36;

  // UPI ID Pill
  const upiText = opts.upiId || 'foodonwheels@okicici';
  ctx.font = '700 25px "Segoe UI", system-ui, sans-serif';
  const textWidth = Math.min(cardW - 100, Math.max(360, ctx.measureText(upiText).width + 64));
  drawRoundedRect(ctx, centerX - textWidth / 2, cursorY - 28, textWidth, 48, 12);
  ctx.fillStyle = '#f1f5f9';
  ctx.fill();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#0f172a';
  ctx.fillText(upiText, centerX, cursorY + 4, cardW - 120);
  cursorY += 56;

  // 6. Colorful UPI App Badges Row
  const apps = [
    { label: 'GPay', bg: '#eff6ff', fg: '#1d4ed8', border: '#bfdbfe' },
    { label: 'PhonePe', bg: '#f5f3ff', fg: '#6d28d9', border: '#ddd6fe' },
    { label: 'Paytm', bg: '#ecfeff', fg: '#0369a1', border: '#bae6fd' },
    { label: 'BHIM', bg: '#fff7ed', fg: '#c2410c', border: '#fed7aa' },
    { label: 'UPI', bg: '#f0fdf4', fg: '#15803d', border: '#bbf7d0' },
  ];
  const badgeW = 122;
  const badgeH = 42;
  const gap = 14;
  const totalRowW = apps.length * badgeW + (apps.length - 1) * gap;
  let bx = centerX - totalRowW / 2;

  for (const app of apps) {
    drawRoundedRect(ctx, bx, cursorY, badgeW, badgeH, 21);
    ctx.fillStyle = app.bg;
    ctx.fill();
    ctx.strokeStyle = app.border;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = app.fg;
    ctx.font = '800 18px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(app.label, bx + badgeW / 2, cursorY + 27);
    bx += badgeW + gap;
  }

  // 7. Bottom 4-color accent bar (Red, Yellow, Green, Blue)
  const barH = 26;
  const barY = cardY + cardH - barH;
  const segW = cardW / 4;
  const barColors = ['#ef4444', '#f59e0b', '#10b981', '#2563eb'];
  barColors.forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.fillRect(cardX + i * segW, barY, segW + 1, barH);
  });

  ctx.restore();

  return canvas.toDataURL('image/png');
}
