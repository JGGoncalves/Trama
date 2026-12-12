interface TramaLogoProps {
  size?: number;
}

export function TramaLogo({ size = 28 }: TramaLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      style={{ flexShrink: 0, display: 'block', borderRadius: Math.round(size * 0.22) }}
    >
      <rect width="64" height="64" rx="14" fill="#15202E" />
      <path
        d="M22 33L16.5 27.5C13.5 24.5 13.5 19.5 16.5 16.5C19.5 13.5 24.5 13.5 27.5 16.5L38.5 27.5"
        stroke="#F6F2EA"
        strokeWidth="6.5"
        strokeLinecap="round"
      />
      <path
        d="M42 31L47.5 36.5C50.5 39.5 50.5 44.5 47.5 47.5C44.5 50.5 39.5 50.5 36.5 47.5L25.5 36.5"
        stroke="#F6F2EA"
        strokeWidth="6.5"
        strokeLinecap="round"
      />
      <path
        d="M31 22L36.5 16.5C39.5 13.5 44.5 13.5 47.5 16.5C50.5 19.5 50.5 24.5 47.5 27.5L36.5 38.5"
        stroke="#DE843B"
        strokeWidth="6.5"
        strokeLinecap="round"
      />
      <path
        d="M33 42L27.5 47.5C24.5 50.5 19.5 50.5 16.5 47.5C13.5 44.5 13.5 39.5 16.5 36.5L27.5 25.5"
        stroke="#DE843B"
        strokeWidth="6.5"
        strokeLinecap="round"
      />
    </svg>
  );
}
