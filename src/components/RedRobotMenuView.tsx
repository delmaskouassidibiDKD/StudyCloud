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
        <div className="absolute inset-x-0 bottom-16 md:bottom-0 top-[62px] md:top-[66px] md:left-64 z-30 w-full md:w-[calc(100%-16rem)] flex flex-col items-center justify-center bg-[#121212] text-neutral-200 gap-3">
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
