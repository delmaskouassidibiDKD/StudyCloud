import React from 'react';
import { Home, LayoutGrid, Tag, Heart, Store } from 'lucide-react';
import type { MarketSection } from './marketplaceTypes';

interface MarketplaceMobileBottomNavProps {
  navRef: React.RefObject<HTMLElement | null>;
  bottomOffsetPx: number;
  activeSection: MarketSection;
  wishlistCount: number;
  onSelectSection: (section: MarketSection) => void;
}

export const MarketplaceMobileBottomNav: React.FC<MarketplaceMobileBottomNavProps> = React.memo(
  ({ navRef, bottomOffsetPx, activeSection, wishlistCount, onSelectSection }) => {
    const items = [
      { id: 'accueil', label: 'Accueil', Icon: Home },
      { id: 'categories', label: 'Catégories', Icon: LayoutGrid },
      { id: 'offres', label: 'Offres', Icon: Tag },
      { id: 'favoris', label: 'Favoris', Icon: Heart, badge: wishlistCount },
      { id: 'boutiques', label: 'Boutiques', Icon: Store },
    ] as const;

    return (
      <nav
        ref={navRef}
        aria-label="Navigation StudyMarket mobile"
        style={{ bottom: `${bottomOffsetPx}px` }}
        className="sc-hide-on-kb flex md:hidden fixed left-0 right-0 z-[99998] items-center justify-around bg-[#FFFFFF]/98 dark:bg-[#101624]/98 backdrop-blur-xl border-t border-stone-200/85 dark:border-slate-800 px-1 py-1 shadow-[0_-4px_14px_-6px_rgba(0,0,0,0.08)]"
      >
        {items.map((nav) => {
          const Icon = nav.Icon;
          const isActive = activeSection === nav.id;
          return (
            <button
              key={nav.id}
              type="button"
              onClick={() => onSelectSection(nav.id)}
              className={`flex-1 py-0.5 px-0.5 flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer active:scale-95 ${
                isActive
                  ? 'text-[#EA580C] dark:text-orange-400 font-black'
                  : 'text-stone-500 dark:text-slate-400 font-semibold'
              }`}
            >
              <div className="relative flex items-center justify-center">
                <Icon
                  className={`w-[15px] h-[15px] ${
                    isActive ? 'stroke-[2.5]' : 'stroke-[1.9]'
                  } ${nav.id === 'favoris' && isActive ? 'fill-[#EA580C] dark:fill-orange-400' : ''}`}
                />
                {'badge' in nav && nav.badge > 0 && (
                  <span className="absolute -top-1 -right-2 min-w-[12px] h-[12px] px-0.5 rounded-full bg-[#EA580C] text-white text-[7.5px] font-black flex items-center justify-center leading-none">
                    {nav.badge}
                  </span>
                )}
              </div>
              <span className="text-[9px] leading-tight truncate">{nav.label}</span>
            </button>
          );
        })}
      </nav>
    );
  }
);
