import React from 'react';

interface BrandLogoProps {
  height?: number;
  withTagline?: boolean;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  height = 42,
  withTagline = true,
}) => {
  return (
    <div
      className="fow-logo-badge"
      style={{
        background: '#ffffff',
        borderRadius: 8,
        padding: withTagline ? '5px 10px' : '4px 8px',
        display: 'inline-flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        lineHeight: 1,
      }}
    >
      <svg
        viewBox="0 0 180 114"
        style={{ height, width: 'auto', display: 'block' }}
        aria-label="FOW Food on Wheels"
      >
        {/* Two orange steam wisps */}
        <path
          d="M72 34 C64 24, 65 14, 74 4 C72 13, 74 21, 79 27 C77 30, 74 32, 72 34 Z"
          fill="#d9822b"
        />
        <path
          d="M84 34 C78 26, 79 18, 85 10 C84 18, 86 24, 90 29 C88 31, 86 33, 84 34 Z"
          fill="#d9822b"
        />

        {/* F + top bar curving into W cart handle */}
        <path
          d="M28 90 L28 50 Q28 40 38 40 L84 40 Q94 40 97 50 L108 86 Q110 90 113 86 L121 56 Q123 50 126 56 L134 86 Q137 90 140 84 L152 46 Q155 40 164 40"
          fill="none"
          stroke="#2c100d"
          strokeWidth="6.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* F middle bar */}
        <line
          x1="28"
          y1="64"
          x2="48"
          y2="64"
          stroke="#2c100d"
          strokeWidth="6.5"
          strokeLinecap="round"
        />
        {/* O wheel */}
        <circle
          cx="72"
          cy="73"
          r="17.5"
          fill="none"
          stroke="#2c100d"
          strokeWidth="6.5"
        />

        {withTagline && (
          <g>
            <rect x="24" y="101" width="16" height="3" fill="#d9822b" />
            <text
              x="90"
              y="106"
              textAnchor="middle"
              fontSize="10"
              fontWeight="800"
              letterSpacing="1.6"
              fill="#2c100d"
              fontFamily="Inter, sans-serif"
            >
              FOOD ON WHEELS
            </text>
            <rect x="140" y="101" width="16" height="3" fill="#d9822b" />
          </g>
        )}
      </svg>
    </div>
  );
};
