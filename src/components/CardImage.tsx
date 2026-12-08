import { useState } from 'react';
import type { Card, Variant } from '../lib/types';

interface Props {
  card: Card;
  variant: Variant;
  show: boolean;
  size?: 'tile' | 'large' | 'thumb';
}

/**
 * 卡圖：直接引用官方圖片網址（卡圖不放 repository，規劃 12.1）。
 * 沒有網址、關閉卡圖或載入失敗時，顯示依卡片顏色著色的文字佔位卡。
 */
export function CardImage({ card, variant, show, size = 'tile' }: Props) {
  const [failed, setFailed] = useState(false);
  const color = card.colors?.[0] ?? (card.type === 'support' ? 'support' : 'none');
  if (show && variant.imageUrl && !failed) {
    return (
      <img
        className={`card-img size-${size}`}
        src={variant.imageUrl}
        alt={`${card.name.ja} ${variant.label}`}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <div className={`card-img placeholder size-${size} c-${color}`} role="img" aria-label={`${card.name.ja} ${variant.label}`}>
      <span className="ph-number">{card.number}</span>
      <span className="ph-name">{card.name.ja}</span>
      <span className="ph-rarity">{variant.label}</span>
    </div>
  );
}
