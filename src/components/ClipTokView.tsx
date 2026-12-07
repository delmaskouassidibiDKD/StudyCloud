import React, { useMemo } from 'react';
import { MarketplaceProductItem } from './MarketplaceStorefront';
import { StudyCloudMiniAppHost } from './StudyCloudMiniAppHost';

export interface ClipTokInitialTarget {
  conversationId?: string;
  targetUserId: string;
  targetName: string;
  targetAvatar?: string;
  targetPhone?: string;
  targetRole?: string;
  product?: MarketplaceProductItem;
}

interface ClipTokViewProps {
  isOpen: boolean;
  prewarm?: boolean;
  embedded?: boolean;
  isSidebarHidden?: boolean;
  actorUserId?: string;
  sellerQuickReplies?: Array<{ id: string; shortcut: string; title: string; body: string }>;
  productsList?: MarketplaceProductItem[];
  initialTarget?: ClipTokInitialTarget | null;
  cartItemIds?: string[];
  followedSellerIds?: string[];
  setFollowedSellerIds?: React.Dispatch<React.SetStateAction<string[]>>;
  onToggleCartItem?: (productId: string, productTitle?: string) => void;
  onClose: () => void;
  onUnreadChange?: (count: number) => void;
  onConversationsCountChange?: (count: number) => void;
  onSelectProduct?: (item: MarketplaceProductItem) => void;
  triggerToast?: (msg: string) => void;
}

const CLIPTOK_APP_ORIGIN = 'https://cliptok.dkd-technologies.com';

/**
 * Hôte léger StudyCloud -> charge l'application autonome DKD-ClipTok (https://cliptok.dkd-technologies.com)
 * via le pont SSO cryptographique à usage unique.
 * Le code métier ClipTok Business vit désormais dans son propre dépôt privé (DKD-ClipTok) et Worker Cloudflare.
 */
export const ClipTokView: React.FC<ClipTokViewProps> = ({
  isOpen,
  prewarm = false,
  embedded = false,
  isSidebarHidden = false,
  actorUserId,
  sellerQuickReplies = [],
  initialTarget = null,
  cartItemIds,
  followedSellerIds,
  setFollowedSellerIds,
  onToggleCartItem,
  onClose,
  onUnreadChange,
  onConversationsCountChange,
  onSelectProduct,
  triggerToast,
}) => {
  const appUrl = useMemo(() => {
    const params = new URLSearchParams({ embed: '1' });
    if (embedded) params.set('mode', 'seller_embedded');
    return `${CLIPTOK_APP_ORIGIN}/?${params.toString()}`;
  }, [embedded]);

  const initPayload = useMemo(
    () => ({
      actorUserId: actorUserId || undefined,
      sellerQuickReplies,
      initialTarget,
      cartItemIds,
      followedSellerIds,
    }),
    [actorUserId, sellerQuickReplies, initialTarget, cartItemIds, followedSellerIds]
  );

  return (
    <StudyCloudMiniAppHost
      appId="cliptok"
      appName="ClipTok Business"
      appOrigin={CLIPTOK_APP_ORIGIN}
      appUrl={appUrl}
      isOpen={isOpen}
      prewarm={prewarm}
      embedded={embedded}
      isSidebarHidden={isSidebarHidden}
      initPayload={initPayload}
      showInstallAction={true}
      onClose={onClose}
      onUnreadChange={onUnreadChange}
      onConversationsCountChange={onConversationsCountChange}
      onToast={triggerToast}
      onToggleCartItem={onToggleCartItem}
      onFollowedUpdated={(ids) => {
        if (setFollowedSellerIds) setFollowedSellerIds(ids);
      }}
      onSelectProduct={(prod) => {
        if (onSelectProduct && prod) onSelectProduct(prod as MarketplaceProductItem);
      }}
    />
  );
};
