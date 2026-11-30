import React from 'react';
import { cn } from '@/lib/utils';

interface DnaLogoProps extends React.SVGProps<SVGSVGElement> {
  className?: string;
  glow?: boolean;
  variant?: 'default' | 'colored' | 'badge';
}

export function DnaLogo({ className, glow = false, variant = 'default', ...props }: DnaLogoProps) {
  const reactId = React.useId();
  // Absolute sanitization for CSS/SVG compatibility
  const sanitizedId = reactId.replace(/[^a-zA-Z0-9-]/g, '-').replace(/^-+|-+$/g, '');
  const filterId = `filter-${sanitizedId}`;
  const gradientId = `gradient-${sanitizedId}`;
  const isBadge = variant === 'badge';
  const strandEdgeColor = variant === 'colored' ? '#0284C7' : isBadge ? '#1E293B' : 'white';
  const rungColor = variant === 'colored' ? '#0EA5E9' : isBadge ? '#475569' : 'white';

  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("text-primary", className)}
      {...props}
    >
      <defs>
        <linearGradient id={gradientId} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor={strandEdgeColor} />
          {isBadge ? (
            <>
              <stop offset="35%" stopColor="#F97316" />
              <stop offset="50%" stopColor="#EA580C" />
              <stop offset="65%" stopColor="#F97316" />
            </>
          ) : (
            <stop offset="50%" stopColor="#F38020" />
          )}
          <stop offset="100%" stopColor={strandEdgeColor} />
        </linearGradient>
        {glow && (
          <filter id={filterId} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="1.5" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
        )}
      </defs>
      <g filter={glow ? `url(#${filterId})` : undefined}>
        <path
          d="M8 3C8 3 8 10 12 12C16 14 16 21 16 21"
          strokeWidth={isBadge ? '2.8' : '2.5'}
          strokeLinecap="round"
          style={{ stroke: `url(#${gradientId})` }}
        />
        <path
          d="M16 3C16 3 16 10 12 12C8 14 8 21 8 21"
          strokeWidth={isBadge ? '2.8' : '2.5'}
          strokeLinecap="round"
          style={{ stroke: `url(#${gradientId})` }}
        />
        <line x1="9.5" y1="6" x2="14.5" y2="6" stroke={rungColor} strokeWidth={isBadge ? '1.8' : '1.5'} strokeLinecap="round" opacity={isBadge ? '0.92' : '0.85'} />
        <line x1="10.2" y1="9" x2="13.8" y2="9" stroke={isBadge ? '#EA580C' : rungColor} strokeWidth={isBadge ? '1.8' : '1.5'} strokeLinecap="round" opacity="0.95" />
        <line x1="11" y1="12" x2="13" y2="12" stroke="#EA580C" strokeWidth="3" strokeLinecap="round" />
        <line x1="10.2" y1="15" x2="13.8" y2="15" stroke={isBadge ? '#EA580C' : rungColor} strokeWidth={isBadge ? '1.8' : '1.5'} strokeLinecap="round" opacity="0.95" />
        <line x1="9.5" y1="18" x2="14.5" y2="18" stroke={rungColor} strokeWidth={isBadge ? '1.8' : '1.5'} strokeLinecap="round" opacity={isBadge ? '0.92' : '0.85'} />
      </g>
    </svg>
  );
}

export default DnaLogo;
