import React, { useId, useMemo } from 'react';
import QRCode from 'qrcode';

interface DesignerQrCodeProps {
  value: string;
  sizeStyle?: React.CSSProperties;
  variant?: 'payment' | 'order';
  showLogo?: boolean;
  alt?: string;
}

function isFinderModule(r: number, c: number, count: number): boolean {
  const inTopLeft = r < 7 && c < 7;
  const inTopRight = r < 7 && c >= count - 7;
  const inBottomLeft = r >= count - 7 && c < 7;
  return inTopLeft || inTopRight || inBottomLeft;
}

export const DesignerQrCode: React.FC<DesignerQrCodeProps> = ({
  value,
  sizeStyle,
  variant = 'payment',
  showLogo = true,
  alt = 'QR Code',
}) => {
  const uid = useId().replace(/:/g, '');

  const matrix = useMemo(() => {
    if (!value) return null;
    try {
      const qr = QRCode.create(value, { errorCorrectionLevel: 'H' });
      return qr.modules;
    } catch {
      return null;
    }
  }, [value]);

  if (!matrix) return null;

  const count = matrix.size;
  const quiet = 2;
  const total = count + quiet * 2;
  const gradId = `qr-grad-${uid}`;

  // Reserve a small center area (~18% width) for the FOW logo; EC level 'H' recovers up to 30%
  const centerRadius = showLogo ? Math.max(2, Math.floor(count * 0.11)) : 0;
  const mid = (count - 1) / 2;

  const dots: React.ReactNode[] = [];
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (!matrix.get(r, c)) continue;
      if (isFinderModule(r, c, count)) continue;
      if (
        showLogo &&
        Math.abs(r - mid) <= centerRadius &&
        Math.abs(c - mid) <= centerRadius
      ) {
        continue;
      }
      dots.push(
        <rect
          key={`${r}-${c}`}
          x={c + quiet + 0.08}
          y={r + quiet + 0.08}
          width={0.84}
          height={0.84}
          rx={0.28}
          fill={`url(#${gradId})`}
        />
      );
    }
  }

  const renderFinderEye = (ox: number, oy: number, color: string) => (
    <g key={`eye-${ox}-${oy}`}>
      <rect
        x={ox + quiet}
        y={oy + quiet}
        width={7}
        height={7}
        rx={1.8}
        fill={color}
      />
      <rect
        x={ox + quiet + 1}
        y={oy + quiet + 1}
        width={5}
        height={5}
        rx={1.1}
        fill="#ffffff"
      />
      <rect
        x={ox + quiet + 2}
        y={oy + quiet + 2}
        width={3}
        height={3}
        rx={0.8}
        fill={color}
      />
    </g>
  );

  const eyeColors =
    variant === 'payment'
      ? { tl: '#059669', tr: '#2563eb', bl: '#dc2626' }
      : { tl: '#dc2626', tr: '#d97706', bl: '#2563eb' };

  const centerBoxSize = showLogo ? centerRadius * 2 + 1.4 : 0;
  const logoPadding = 0.55;

  return (
    <svg
      viewBox={`0 0 ${total} ${total}`}
      role="img"
      aria-label={alt}
      style={{
        display: 'block',
        background: '#ffffff',
        borderRadius: 10,
        ...sizeStyle,
      }}
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          {variant === 'payment' ? (
            <>
              <stop offset="0%" stopColor="#0f172a" />
              <stop offset="50%" stopColor="#047857" />
              <stop offset="100%" stopColor="#1d4ed8" />
            </>
          ) : (
            <>
              <stop offset="0%" stopColor="#1e1b4b" />
              <stop offset="50%" stopColor="#991b1b" />
              <stop offset="100%" stopColor="#b45309" />
            </>
          )}
        </linearGradient>
      </defs>

      <rect x={0} y={0} width={total} height={total} rx={2.2} fill="#ffffff" />

      {dots}

      {renderFinderEye(0, 0, eyeColors.tl)}
      {renderFinderEye(count - 7, 0, eyeColors.tr)}
      {renderFinderEye(0, count - 7, eyeColors.bl)}

      {showLogo && (
        <g>
          <rect
            x={total / 2 - centerBoxSize / 2}
            y={total / 2 - centerBoxSize / 2}
            width={centerBoxSize}
            height={centerBoxSize}
            rx={1.5}
            fill="#ffffff"
            stroke={variant === 'payment' ? '#10b981' : '#f59e0b'}
            strokeWidth={0.35}
          />
          <image
            href="/fow-logo-192.png"
            x={total / 2 - centerBoxSize / 2 + logoPadding}
            y={total / 2 - centerBoxSize / 2 + logoPadding}
            width={centerBoxSize - logoPadding * 2}
            height={centerBoxSize - logoPadding * 2}
            preserveAspectRatio="xMidYMid meet"
          />
        </g>
      )}
    </svg>
  );
};
