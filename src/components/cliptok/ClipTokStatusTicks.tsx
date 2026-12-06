import React from 'react';
import { Loader2 } from 'lucide-react';

interface ClipTokStatusTicksProps {
  isSending?: boolean;
  isDelivered?: boolean;
  isRead?: boolean;
}

/**
 * Accusés de réception temps réel ClipTok Business :
 * - En cours d'envoi : petite roue qui tourne à côté du message (le bouton Envoyer ne tourne jamais)
 * - 1 trait gris/blanc : envoyé (destinataire hors ligne)
 * - 2 traits gris/blanc : livré (destinataire connecté en ligne)
 * - 3 traits BLEUS : vu / lu par le destinataire
 */
export const ClipTokStatusTicks: React.FC<ClipTokStatusTicksProps> = ({
  isSending = false,
  isDelivered = false,
  isRead = false,
}) => {
  if (isSending) {
    return (
      <span className="inline-flex items-center" title="Envoi en cours...">
        <Loader2 className="w-3 h-3 animate-spin text-white/85" />
      </span>
    );
  }

  // 3 traits BLEUS : message vu / lu par le destinataire
  if (isRead) {
    return (
      <span className="inline-flex items-center" title="Vu">
        <svg width="21" height="12" viewBox="0 0 24 13" fill="none" xmlns="http://www.w3.org/2000/svg" className="text-[#38BDF8] drop-shadow-[0_0_4px_rgba(56,189,248,0.45)]">
          <path d="M1.5 6.8L4.7 10L11.2 3" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M7.2 6.8L10.4 10L16.9 3" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M12.9 6.8L16.1 10L22.6 3" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    );
  }

  // 2 traits : destinataire connecté en ligne / message reçu
  if (isDelivered) {
    return (
      <span className="inline-flex items-center" title="Reçu (en ligne)">
        <svg width="16" height="12" viewBox="0 0 19 13" fill="none" xmlns="http://www.w3.org/2000/svg" className="text-white/85">
          <path d="M1.5 6.8L4.9 10.2L11.8 3" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M7.4 6.8L10.8 10.2L17.7 3" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    );
  }

  // 1 trait : envoyé (destinataire hors ligne)
  return (
    <span className="inline-flex items-center" title="Envoyé">
      <svg width="12" height="12" viewBox="0 0 14 13" fill="none" xmlns="http://www.w3.org/2000/svg" className="text-white/75">
        <path d="M1.8 6.8L5.3 10.2L12.2 3" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
};
