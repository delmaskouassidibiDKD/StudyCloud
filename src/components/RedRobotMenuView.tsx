import React, { Suspense, lazy } from 'react';
import { Loader2 } from 'lucide-react';
import { DelmasRobot } from './DelmasRobot';

interface RedRobotMenuViewProps {
  onBack: () => void;
}

const LazyDkdReplitStudio = lazy(() => import('./dkd-studio/DkdReplitStudio'));

export const RedRobotMenuView: React.FC<RedRobotMenuViewProps> = ({ onBack }) => {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col items-center justify-center w-full h-[calc(100vh-80px)] min-h-[560px] bg-[#0c0e14] rounded-2xl border border-white/10 text-white gap-4">
          <div className="relative flex items-center justify-center">
            <DelmasRobot size={48} />
            <Loader2 className="w-5 h-5 animate-spin text-orange-400 absolute -bottom-1 -right-1" />
          </div>
          <div className="text-center">
            <p className="text-sm font-bold text-white">Chargement de DKD Studio…</p>
            <p className="text-xs text-neutral-400 mt-1">
              Initialisation de l&apos;éditeur de code, de l&apos;aperçu temps réel et d&apos;Agent Delmas
            </p>
          </div>
        </div>
      }
    >
      <LazyDkdReplitStudio onBack={onBack} />
    </Suspense>
  );
};

export default RedRobotMenuView;
