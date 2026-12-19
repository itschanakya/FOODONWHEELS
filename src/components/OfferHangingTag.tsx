import React from 'react';

interface OfferHangingTagProps {
  offerLabel?: string;
  isSpecial?: boolean;
  discountValue?: number;
  discountPrefix?: string;
  compact?: boolean;
}

export const OfferHangingTag: React.FC<OfferHangingTagProps> = ({
  offerLabel,
  isSpecial = false,
  discountValue,
  discountPrefix = '%',
  compact = false,
}) => {
  const hasDiscount = typeof discountValue === 'number' && discountValue > 0;
  const hasOffer = Boolean(offerLabel && offerLabel.trim());
  if (!hasOffer && !hasDiscount) return null;

  const discountText = hasDiscount
    ? discountPrefix === '₹'
      ? `₹${discountValue} OFF`
      : `${discountValue}% OFF`
    : '';

  const accent = isSpecial ? '#d97706' : '#dc2626';
  const accentDark = isSpecial ? '#b45309' : '#991b1b';

  return (
    <div
      className={`offer-hang-wrap ${compact ? 'compact' : ''}`}
      style={{
        position: 'absolute',
        top: compact ? 4 : 5,
        left: compact ? 4 : 5,
        zIndex: 3,
        pointerEvents: 'none',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-start',
        transform: compact ? 'scale(0.72)' : 'scale(0.86)',
        transformOrigin: 'top left',
      }}
    >
      {hasOffer && (
        <div
          style={{
            position: 'relative',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            background: `linear-gradient(135deg, ${accent} 0%, ${accentDark} 100%)`,
            color: '#ffffff',
            borderRadius: 999,
            padding: compact ? '2px 7px' : '3px 9px',
            fontSize: compact ? 8 : 9,
            fontWeight: 900,
            letterSpacing: '0.04em',
            textTransform: 'uppercase',
            whiteSpace: 'nowrap',
            maxWidth: compact ? 118 : 145,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            border: '1.5px dashed rgba(255, 255, 255, 0.78)',
            boxShadow: '0 3px 8px rgba(0, 0, 0, 0.34)',
          }}
        >
          <span>{offerLabel}</span>
        </div>
      )}

      {hasDiscount && (
        <div
          style={{
            position: 'relative',
            marginTop: hasOffer ? -1 : 0,
            marginLeft: hasOffer ? 10 : 2,
            display: 'inline-flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            transform: 'rotate(-6deg)',
            transformOrigin: 'top left',
          }}
        >
          {/* Red string loop connecting seal to hanging tag */}
          <svg
            width="18"
            height="10"
            viewBox="0 0 18 10"
            style={{ marginLeft: 5, marginBottom: -3, overflow: 'visible' }}
          >
            <path
              d="M 6 0 C 2 4, 2 9, 8 9 C 14 9, 14 3, 9 0"
              fill="none"
              stroke={accent}
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
          {/* Hanging Price Tag with Eyelet Hole */}
          <div
            style={{
              position: 'relative',
              background: `linear-gradient(135deg, ${accent} 0%, ${accentDark} 100%)`,
              color: '#ffffff',
              borderRadius: '4px 7px 7px 4px',
              padding: compact ? '2px 7px 2px 14px' : '2.5px 8px 2.5px 16px',
              fontSize: compact ? 8.5 : 9.5,
              fontWeight: 900,
              letterSpacing: '0.03em',
              textTransform: 'uppercase',
              whiteSpace: 'nowrap',
              boxShadow: '0 4px 10px rgba(0, 0, 0, 0.35)',
              border: '1px solid rgba(255, 255, 255, 0.35)',
            }}
          >
            <span
              style={{
                position: 'absolute',
                left: 5,
                top: '50%',
                transform: 'translateY(-50%)',
                width: 5,
                height: 5,
                borderRadius: '50%',
                background: '#ffffff',
                boxShadow: 'inset 0 1px 1.5px rgba(0,0,0,0.35)',
              }}
            />
            {discountText}
          </div>
        </div>
      )}
    </div>
  );
};
