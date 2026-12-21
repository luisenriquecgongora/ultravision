/** UltraVision Angel Eye / Illuminati All-Seeing Eye vector mark (crisp at 18px..64px). */
export function BrandLogo({ size = 20 }: { size?: number }) {
  return (
    <svg
      className="brand-logo-svg"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="uv-gold" x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FDE047" />
          <stop offset="55%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#D97706" />
        </linearGradient>
        <radialGradient id="uv-iris" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#E0F2FE" />
          <stop offset="45%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#0284C7" />
        </radialGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="14" fill="#0F1420" stroke="url(#uv-gold)" strokeWidth="2" strokeOpacity="0.65" />
      {/* Stylized angel wings */}
      <path d="M18 33 L7 22 L11 31 L16 35 Z M17 37 L9 31 L13 38 L17 40 Z" fill="url(#uv-gold)" opacity="0.92" />
      <path d="M46 33 L57 22 L53 31 L48 35 Z M47 37 L55 31 L51 38 L47 40 Z" fill="url(#uv-gold)" opacity="0.92" />
      {/* All-seeing pyramid */}
      <path d="M32 12 L52 48 H12 Z" fill="#131B2E" stroke="url(#uv-gold)" strokeWidth="3.2" strokeLinejoin="round" />
      {/* Luminous eye */}
      <path d="M21.5 36.5 Q32 27.5 42.5 36.5 Q32 45.5 21.5 36.5 Z" fill="#0B1220" stroke="url(#uv-gold)" strokeWidth="2.2" />
      <circle cx="32" cy="36.5" r="5.3" fill="url(#uv-iris)" />
      <circle cx="32" cy="36.5" r="2.4" fill="#0B1220" />
      <circle cx="33.7" cy="34.9" r="1.05" fill="#FFFFFF" opacity="0.9" />
    </svg>
  );
}
