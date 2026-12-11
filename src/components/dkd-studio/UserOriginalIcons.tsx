import React from 'react';

export function PublishGlobeIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M12 2v10" />
      <path d="M8 8l4 4 4-4" />
      <circle cx="12" cy="16" r="5" />
      <path d="M12 11c1.1 1.2 1.7 2.8 1.7 5s-.6 3.8-1.7 5" />
      <path d="M12 11c-1.1 1.2-1.7 2.8-1.7 5s.6 3.8 1.7 5" />
      <line x1="7" y1="16" x2="17" y2="16" />
    </svg>
  );
}

export function TvMonitorIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <rect x="2" y="4" width="20" height="14" rx="2" />
      <line x1="12" y1="18" x2="12" y2="21" />
      <line x1="8" y1="21" x2="16" y2="21" />
    </svg>
  );
}

export function BlueGlobeIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="#3b82f6"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <circle cx="12" cy="12" r="10" />
      <line x1="2" y1="12" x2="22" y2="12" />
      <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
    </svg>
  );
}

export function ComputerPhoneIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <rect x="7" y="3" width="14" height="10" rx="1.5" />
      <line x1="12" y1="13" x2="12" y2="16" />
      <line x1="9" y1="16" x2="15" y2="16" />
      <rect x="2" y="8" width="4" height="13" rx="1" />
      <circle cx="4" cy="19" r="0.5" fill="currentColor" />
    </svg>
  );
}

export function CreditWalletIcon({ className = 'w-8 h-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" className={className} fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect x="26" y="34" width="9" height="22" rx="2.5" fill="#0088ff" />
      <rect x="39" y="27" width="9" height="29" rx="2.5" fill="#00c875" />
      <rect x="52" y="20" width="9" height="36" rx="2.5" fill="#ffb800" />
      <rect x="65" y="13" width="9" height="43" rx="2.5" fill="#ff6b00" />
      <rect x="18" y="42" width="64" height="44" rx="12" fill="#0a192f" stroke="#1d3557" strokeWidth="2.5" />
      <rect x="23" y="47" width="54" height="34" rx="8" stroke="#3b82f6" strokeWidth="1.5" strokeDasharray="4 3" strokeOpacity="0.7" />
      <path d="M 74 56 H 84 C 88 56 91 59 91 64 C 91 69 88 72 84 72 H 74 Z" fill="#0a192f" stroke="#1d3557" strokeWidth="2.5" />
      <circle cx="82" cy="64" r="3.5" fill="#ffffff" />
    </svg>
  );
}

export function TranslatorGlobeIcon({ className = 'w-8 h-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" className={className} fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="50" cy="52" r="32" fill="#3b82f6" fillOpacity="0.15" stroke="#3b82f6" strokeWidth="3" />
      <path d="M18 52H82M50 20C40 32 40 72 50 84M50 20C60 32 60 72 50 84" stroke="#3b82f6" strokeWidth="2" strokeLinecap="round" />
      <rect x="56" y="18" width="36" height="28" rx="6" fill="#ffffff" stroke="#1e293b" strokeWidth="3" />
      <path d="M62 43L58 50L66 45" fill="#ffffff" stroke="#1e293b" strokeWidth="2" strokeLinejoin="round" />
      <text x="74" y="38" fill="#1e293b" fontSize="16" fontWeight="bold" textAnchor="middle" fontFamily="sans-serif">A</text>
      <rect x="8" y="52" width="38" height="30" rx="6" fill="#ffffff" stroke="#1e293b" strokeWidth="3" />
      <path d="M38 56L44 50L38 62" fill="#ffffff" stroke="#1e293b" strokeWidth="2" strokeLinejoin="round" />
      <text x="27" y="72" fill="#1e293b" fontSize="15" fontWeight="bold" textAnchor="middle" fontFamily="sans-serif">文</text>
    </svg>
  );
}

export function GoldenBookIcon({ className = 'w-8 h-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" className={className} fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="50" cy="50" r="44" stroke="#d4af37" strokeWidth="3.5" fill="#0a0a0a" />
      <path d="M50 28C41 24 28 26 18 31V72C28 67 41 65 50 70C59 65 72 67 82 72V31C72 26 59 24 50 28Z" fill="#d4af37" fillOpacity="0.2" stroke="#d4af37" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M50 28V70" stroke="#d4af37" strokeWidth="2.5" />
      <path d="M24 40H42M24 48H40M24 56H36M58 40H76M60 48H76M64 56H76" stroke="#d4af37" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function ProjectClipboardIcon({ className = 'w-8 h-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" className={className} fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect x="20" y="22" width="60" height="70" rx="8" fill="#e2e8f0" stroke="#475569" strokeWidth="3" />
      <rect x="34" y="14" width="32" height="14" rx="4" fill="#94a3b8" stroke="#475569" strokeWidth="2.5" />
      <circle cx="50" cy="21" r="3.5" fill="#334155" />
      <rect x="28" y="38" width="8" height="8" rx="2" fill="#22c55e" fillOpacity="0.2" stroke="#22c55e" strokeWidth="2" />
      <path d="M30 42L33 45L37 39" stroke="#22c55e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <line x1="42" y1="42" x2="70" y2="42" stroke="#475569" strokeWidth="3" strokeLinecap="round" />
      <rect x="28" y="54" width="8" height="8" rx="2" fill="#22c55e" fillOpacity="0.2" stroke="#22c55e" strokeWidth="2" />
      <path d="M30 58L33 61L37 55" stroke="#22c55e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <line x1="42" y1="58" x2="70" y2="58" stroke="#475569" strokeWidth="3" strokeLinecap="round" />
      <rect x="28" y="70" width="8" height="8" rx="2" fill="#22c55e" fillOpacity="0.2" stroke="#22c55e" strokeWidth="2" />
      <path d="M30 74L33 77L37 71" stroke="#22c55e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <line x1="42" y1="74" x2="64" y2="74" stroke="#475569" strokeWidth="3" strokeLinecap="round" />
      <circle cx="74" cy="74" r="14" fill="#334155" stroke="#1e293b" strokeWidth="2" />
      <circle cx="74" cy="74" r="5" fill="#e2e8f0" />
    </svg>
  );
}

export function AgentSkillsLogo({ className = 'w-8 h-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" className={className} fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect x="25" y="25" width="50" height="50" rx="8" fill="#121212" stroke="#22c55e" strokeWidth="4" />
      <text x="50" y="57" fill="#22c55e" fontSize="24" fontWeight="bold" textAnchor="middle" fontFamily="sans-serif">AI</text>
      <path d="M40 25 V12 M50 25 V8 M60 25 V15" stroke="#22c55e" strokeWidth="3" strokeLinecap="round" />
      <circle cx="40" cy="10" r="3.5" fill="#22c55e" />
      <circle cx="50" cy="6" r="3.5" fill="#22c55e" />
      <circle cx="60" cy="13" r="3.5" fill="#22c55e" />
      <path d="M40 75 V88 M50 75 V92 M60 75 V85" stroke="#22c55e" strokeWidth="3" strokeLinecap="round" />
      <circle cx="40" cy="90" r="3.5" fill="#22c55e" />
      <circle cx="50" cy="94" r="3.5" fill="#22c55e" />
      <circle cx="60" cy="83" r="3.5" fill="#22c55e" />
      <path d="M25 40 H12 M25 50 H8 M25 60 H15" stroke="#22c55e" strokeWidth="3" strokeLinecap="round" />
      <circle cx="10" cy="40" r="3.5" fill="#22c55e" />
      <circle cx="6" cy="50" r="3.5" fill="#22c55e" />
      <circle cx="13" cy="60" r="3.5" fill="#22c55e" />
      <path d="M75 40 H88 M75 50 H92 M75 60 H85" stroke="#22c55e" strokeWidth="3" strokeLinecap="round" />
      <circle cx="90" cy="40" r="3.5" fill="#22c55e" />
      <circle cx="94" cy="50" r="3.5" fill="#22c55e" />
      <circle cx="87" cy="60" r="3.5" fill="#22c55e" />
      <path d="M28 28 L18 18 M72 28 L82 18 M28 72 L18 82 M72 72 L82 82" stroke="#22c55e" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="16" cy="16" r="3" fill="#22c55e" />
      <circle cx="84" cy="16" r="3" fill="#22c55e" />
      <circle cx="16" cy="84" r="3" fill="#22c55e" />
      <circle cx="84" cy="84" r="3" fill="#22c55e" />
    </svg>
  );
}

export function PublicationGlobeLogo({ className = 'w-8 h-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" className={className} fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="50" cy="50" r="32" fill="#0284c7" fillOpacity="0.15" stroke="#0284c7" strokeWidth="2.5" />
      <path d="M18 50H82M50 18C38 32 38 68 50 82M50 18C62 32 62 68 50 82M25 32H75M25 68H75" stroke="#0284c7" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M10 70 C 30 90, 70 90, 92 25" stroke="#00c2ff" strokeWidth="5" strokeLinecap="round" />
      <path d="M14 76 C 32 94, 68 94, 90 20" stroke="#0369a1" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}
