import React, { Suspense, lazy } from 'react';
import { Loader2 } from 'lucide-react';

interface RedRobotMenuViewProps {
  onBack: () => void;
}

const LazyDkdReplitStudio = lazy(() => import('./dkd-studio/DkdReplitStudio'));

export const RedRobotMenuView: React.FC<RedRobotMenuViewProps> = ({ onBack }) => {
  return (
    <Suspense
      fallback={
        <div className="relative w-full flex-1 min-h-0 h-[calc(100dvh-126px)] md:h-[calc(100dvh-68px)] flex flex-col items-center justify-center bg-[#121212] text-neutral-200 gap-3">
          <Loader2 className="w-6 h-6 animate-spin text-neutral-400" />
          <p className="text-xs font-medium text-neutral-400">
            Ouverture de DKD Studio…
          </p>
        </div>
      }
    >
      <LazyDkdReplitStudio onBack={onBack} />
    </Suspense>
  );
};

export default RedRobotMenuView;
