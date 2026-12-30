interface FileIconProps {
  className?: string;
}

/**
 * Authentic Microsoft Word (.docx) document badge icon
 */
export function WordFileIcon({ className = 'w-4 h-4 shrink-0' }: FileIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      {/* Document body (layered blues) */}
      <rect x="6" y="2.5" width="15" height="4.8" rx="1.2" fill="#41A5EE" />
      <rect x="6" y="7.1" width="15" height="4.8" fill="#2B7CD3" />
      <rect x="6" y="11.8" width="15" height="4.8" fill="#185ABD" />
      <path
        d="M6 16.5H21V20.3C21 20.96 20.46 21.5 19.8 21.5H7.2C6.54 21.5 6 20.96 6 20.3V16.5Z"
        fill="#103F91"
      />
      {/* Subtle document lines on right */}
      <rect x="13.5" y="5" width="5.2" height="1" rx="0.5" fill="white" fillOpacity="0.6" />
      <rect x="13.5" y="9.2" width="5.2" height="1" rx="0.5" fill="white" fillOpacity="0.55" />
      <rect x="13.5" y="13.7" width="5.2" height="1" rx="0.5" fill="white" fillOpacity="0.5" />
      <rect x="13.5" y="18.2" width="4" height="1" rx="0.5" fill="white" fillOpacity="0.45" />
      {/* Front iconic W tile */}
      <rect
        x="2"
        y="5.5"
        width="11"
        height="13"
        rx="2"
        fill="#185ABD"
        stroke="#0E3A82"
        strokeWidth="0.6"
      />
      <path
        d="M4.2 8.7H5.65L6.52 13.05L7.48 8.7H8.65L9.58 13.05L10.45 8.7H11.8L10.32 15.3H8.95L8.04 11.1L7.12 15.3H5.72L4.2 8.7Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

/**
 * Authentic PDF (.pdf) crimson document badge icon
 */
export function PdfFileIcon({ className = 'w-4 h-4 shrink-0' }: FileIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      {/* White sheet with folded corner */}
      <path
        d="M5.5 2.5H14.5L19.5 7.5V20.2C19.5 20.92 18.92 21.5 18.2 21.5H5.8C5.08 21.5 4.5 20.92 4.5 20.2V3.8C4.5 3.08 5.08 2.5 5.5 2.5Z"
        fill="#FFFFFF"
        stroke="#DC2626"
        strokeWidth="1.2"
      />
      {/* Folded dog-ear corner */}
      <path d="M14.5 2.5V7.5H19.5L14.5 2.5Z" fill="#FCA5A5" />
      <path d="M14.5 2.5V7.5H19.5" stroke="#DC2626" strokeWidth="1" strokeLinejoin="round" />
      {/* Iconic crimson PDF ribbon across front */}
      <rect x="2.2" y="10.2" width="17.6" height="7.4" rx="1.6" fill="#DC2626" />
      {/* Crisp white PDF letters */}
      <text
        x="11"
        y="15.7"
        textAnchor="middle"
        fill="#FFFFFF"
        fontSize="5.4"
        fontWeight="800"
        fontFamily="system-ui, -apple-system, sans-serif"
        letterSpacing="0.35"
      >
        PDF
      </text>
    </svg>
  );
}
