import { formatCurrency } from './inventory';

export interface CustomerBillPdfData {
  billLabel: string;
  dateText: string;
  cartName: string;
  address: string;
  gstin: string;
  fssai: string;
  customerDisplay: string;
  customerPhone?: string;
  paymentSignal: string;
  items: { name: string; qty: number; price: number }[];
  subtotal: number;
  gstSlabs: { halfRate: number; cgst: number; sgst: number }[];
  grandTotal: number;
  pointsEarned: number;
}

function buildPdfFromJpeg(
  jpegBytes: Uint8Array,
  pxWidth: number,
  pxHeight: number
): Blob {
  const pageW = 300;
  const pageH = Math.round((pxHeight / pxWidth) * pageW);

  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let byteLen = 0;
  const offsets: number[] = [0];

  const pushStr = (s: string) => {
    const b = enc.encode(s);
    chunks.push(b);
    byteLen += b.length;
  };

  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    byteLen += b.length;
  };

  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  offsets.push(byteLen);
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  offsets.push(byteLen);
  pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

  offsets.push(byteLen);
  pushStr(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
  );

  offsets.push(byteLen);
  pushStr(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pxWidth} /Height ${pxHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
  );
  pushBytes(jpegBytes);
  pushStr('\nendstream\nendobj\n');

  const contentStream = `q\n${pageW} 0 0 ${pageH} 0 0 cm\n/Im0 Do\nQ\n`;
  offsets.push(byteLen);
  pushStr(
    `5 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream\nendobj\n`
  );

  const xrefStart = byteLen;
  pushStr(`xref\n0 ${offsets.length}\n`);
  pushStr('0000000000 65535 f \n');
  for (let i = 1; i < offsets.length; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`
  );

  const out = new Uint8Array(byteLen);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return new Blob([out], { type: 'application/pdf' });
}

export async function downloadCustomerBillPdf(
  data: CustomerBillPdfData
): Promise<void> {
  const width = 760;
  const pad = 44;
  const monoFont = '"Courier New", ui-monospace, SFMono-Regular, Menlo, monospace';
  const totalQty = data.items.reduce((s, it) => s + it.qty, 0);

  const metaRows = 3 + (data.customerPhone ? 1 : 0);
  const slabRows = data.gstSlabs.length * 2;
  const pointsRows = data.pointsEarned > 0 ? 1 : 0;
  const height =
    190 +
    metaRows * 28 +
    64 +
    data.items.length * 34 +
    130 +
    slabRows * 28 +
    95 +
    pointsRows * 28 +
    95;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not supported');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  const drawDashedLine = (yy: number) => {
    ctx.save();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 6]);
    ctx.beginPath();
    ctx.moveTo(pad, yy);
    ctx.lineTo(width - pad, yy);
    ctx.stroke();
    ctx.restore();
  };

  let y = 54;

  // Centered Store Header (matches POS 80mm receipt)
  ctx.fillStyle = '#0f172a';
  ctx.font = `bold 26px ${monoFont}`;
  ctx.textAlign = 'center';
  ctx.fillText(data.cartName, width / 2, y);
  y += 28;

  ctx.fillStyle = '#334155';
  ctx.font = `18px ${monoFont}`;
  ctx.fillText(data.address, width / 2, y);
  y += 24;
  ctx.fillText(`GSTIN: ${data.gstin}`, width / 2, y);
  y += 24;
  ctx.fillText(`FSSAI: ${data.fssai}`, width / 2, y);
  y += 22;

  drawDashedLine(y);
  y += 28;

  // Metadata Block
  ctx.fillStyle = '#0f172a';
  ctx.font = `19px ${monoFont}`;
  ctx.textAlign = 'left';
  ctx.fillText(`Bill: ${data.billLabel}`, pad, y);
  y += 26;
  ctx.fillText(data.dateText, pad, y);
  y += 26;
  ctx.fillText(`Customer: ${data.customerDisplay}`, pad, y);
  y += 26;
  if (data.customerPhone) {
    ctx.fillText(`Mobile: ${data.customerPhone}`, pad, y);
    y += 26;
  }

  drawDashedLine(y);
  y += 28;

  // Table Header (# | Item | Qty | Amt)
  const colHash = pad;
  const colItem = pad + 34;
  const colQty = width - pad - 135;
  const colAmt = width - pad;

  ctx.fillStyle = '#0f172a';
  ctx.font = `bold 19px ${monoFont}`;
  ctx.textAlign = 'left';
  ctx.fillText('#', colHash, y);
  ctx.fillText('Item', colItem, y);
  ctx.textAlign = 'right';
  ctx.fillText('Qty', colQty, y);
  ctx.fillText('Amt', colAmt, y);
  y += 14;

  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(pad, y);
  ctx.lineTo(width - pad, y);
  ctx.stroke();
  y += 26;

  // Table Rows
  ctx.font = `19px ${monoFont}`;
  data.items.forEach((it, idx) => {
    ctx.textAlign = 'left';
    ctx.fillText(String(idx + 1), colHash, y);
    const maxName = it.name.length > 30 ? `${it.name.slice(0, 29)}…` : it.name;
    ctx.fillText(maxName, colItem, y);
    ctx.textAlign = 'right';
    ctx.fillText(String(it.qty), colQty, y);
    ctx.fillText((it.price * it.qty).toFixed(2), colAmt, y);
    y += 32;
  });

  y += 4;
  drawDashedLine(y);
  y += 30;

  // Totals
  ctx.font = `19px ${monoFont}`;
  ctx.textAlign = 'left';
  ctx.fillText(`Items: ${data.items.length} (Qty: ${totalQty})`, pad, y);
  ctx.textAlign = 'right';
  ctx.fillText(`Subtotal ${data.subtotal.toFixed(2)}`, width - pad, y);
  y += 28;

  for (const slab of data.gstSlabs) {
    ctx.textAlign = 'left';
    ctx.fillText(`CGST (${slab.halfRate}%)`, pad, y);
    ctx.textAlign = 'right';
    ctx.fillText(slab.cgst.toFixed(2), width - pad, y);
    y += 28;

    ctx.textAlign = 'left';
    ctx.fillText(`SGST (${slab.halfRate}%)`, pad, y);
    ctx.textAlign = 'right';
    ctx.fillText(slab.sgst.toFixed(2), width - pad, y);
    y += 28;
  }

  y += 4;
  ctx.font = `bold 23px ${monoFont}`;
  ctx.textAlign = 'left';
  ctx.fillText('GRAND TOTAL', pad, y);
  ctx.textAlign = 'right';
  ctx.fillText(formatCurrency(data.grandTotal), width - pad, y);
  y += 26;

  drawDashedLine(y);
  y += 30;

  // Payment
  ctx.font = `19px ${monoFont}`;
  ctx.textAlign = 'left';
  ctx.fillText(`Paid (${data.paymentSignal})`, pad, y);
  ctx.textAlign = 'right';
  ctx.fillText(formatCurrency(data.grandTotal), width - pad, y);
  y += 26;

  drawDashedLine(y);
  y += 30;

  // Footer
  ctx.textAlign = 'center';
  ctx.font = `18px ${monoFont}`;
  if (data.pointsEarned > 0) {
    ctx.fillText(`Loyalty Points Earned: +${data.pointsEarned} pts`, width / 2, y);
    y += 28;
  }
  ctx.fillText('Thank you! Visit Food on Wheels again!', width / 2, y);
  y += 26;
  ctx.fillText(
    'Electronically generated bill. Stamp not required.',
    width / 2,
    y
  );

  const jpegBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to render bill'))),
      'image/jpeg',
      0.94
    );
  });

  const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
  const pdfBlob = buildPdfFromJpeg(jpegBytes, width, height);
  const url = URL.createObjectURL(pdfBlob);

  const safeName = data.billLabel.replace(/[^a-zA-Z0-9_-]+/g, '-');
  const a = document.createElement('a');
  a.href = url;
  a.download = `Bill-${safeName}.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
