import React, { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { DnaLogo } from '../DnaLogo';
import { AUTH_CANVAS_STYLE, useAuthViewportLock } from './AuthBrandIcons';

interface WelcomeOverlayProps {
  onConnect: () => void;
}

const features = [
  { num: '01', label: 'Organisez vos cours, documents et dossiers professionnels' },
  { num: '02', label: 'Partagez vos fichiers de manière sécurisée en un clic' },
  { num: '03', label: 'Accédez à l’explorateur de ressources et à vos outils en ligne' },
  { num: '04', label: 'Assistant IA Delmas intégré à votre espace de travail' },
];

export function WelcomeOverlay({ onConnect }: WelcomeOverlayProps) {
  useAuthViewportLock();
  const [isExiting, setIsExiting] = useState(false);

  const handleConnect = () => {
    setIsExiting(true);
    setTimeout(() => onConnect(), 250);
  };

  return (
    <div
      className={`fixed inset-0 z-[99999] flex flex-col items-center justify-center overflow-y-auto p-4 sm:p-6 transition-opacity duration-200 text-white ${
        isExiting ? 'opacity-0' : 'opacity-100'
      }`}
      style={AUTH_CANVAS_STYLE}
    >
      {/* Panneau principal structuré et carré */}
      <div className="relative z-10 w-full max-w-md bg-[#12163b]/65 backdrop-blur-md border border-white/15 rounded-[4px] p-6 sm:p-8 shadow-2xl">
        {/* Identité StudyCloud officielle */}
        <div className="flex items-center gap-3 pb-5 mb-5 border-b border-white/10 notranslate select-none">
          <DnaLogo className="w-10 h-10 shrink-0" glow={false} />
          <div className="flex flex-col leading-tight">
            <h1 className="text-xl font-black tracking-tight leading-none">
              <span className="text-orange-500">Study</span>
              <span className="text-blue-400">Cloud</span>
            </h1>
            <p className="text-[9px] text-white/50 font-bold uppercase tracking-[0.18em] mt-1">
              DKD TECHNOLOGIES
            </p>
          </div>
        </div>

        {/* Titre */}
        <h2 className="text-xl font-bold text-white leading-snug tracking-tight mb-2">
          Votre plateforme numérique professionnelle tout-en-un
        </h2>
        <p className="text-xs sm:text-sm text-white/55 font-medium mb-6 leading-relaxed">
          Organisez vos documents, collaborez et accédez à tous vos outils cloud depuis un seul compte sécurisé.
        </p>

        {/* Liste structurée sans icônes décoratives */}
        <div className="divide-y divide-white/10 border-t border-b border-white/10 mb-6">
          {features.map(({ num, label }) => (
            <div key={num} className="flex items-start gap-3 py-3 text-left">
              <span className="text-[11px] font-mono font-bold text-orange-400 mt-0.5 shrink-0">{num}</span>
              <span className="text-xs sm:text-sm text-white/80 font-medium leading-relaxed">{label}</span>
            </div>
          ))}
        </div>

        {/* Bouton principal carré */}
        <button
          id="welcome-connect-btn"
          type="button"
          onClick={handleConnect}
          className="w-full h-11 px-5 rounded-[4px] font-bold text-white text-sm bg-[#EA580C] hover:bg-[#D94E07] border border-orange-400/35 flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <span>Se connecter pour continuer</span>
          <ArrowRight className="w-4 h-4" />
        </button>

        {/* Note */}
        <p className="text-[11px] text-white/40 font-medium text-center mt-5 leading-relaxed">
          Vos données sont protégées et associées à votre compte personnel. Connexion par Email ou Google.
        </p>
      </div>
    </div>
  );
}
