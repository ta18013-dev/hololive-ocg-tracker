import { memo } from 'react';
import type { Card, PriceEntry, Settings, Variant } from '../lib/types';
import { fmtDate, formatJpy, isStale } from '../lib/price';
import { missingCount } from '../lib/shared/rarity';
import { CardImage } from './CardImage';
import { CountInput } from './CountInput';
import { WishButton } from './WishButton';

interface Props {
  card: Card;
  variant: Variant;
  /** 顯示卡圖用的版本（S 共用 C／U／R 的圖） */
  imageV: Variant;
  owned: number;
  wish: boolean;
  target: number;
  yuyu: PriceEntry | undefined;
  settings: Settings;
  rate: number | null;
  onOwned: (variantId: string, n: number) => void;
  onWish: (variantId: string, wish: boolean) => void;
  onOpen: (card: Card) => void;
}

/** 格狀畫面的一格（規劃 10.2）：卡圖、數量列（尚缺／持有）、遊々亭價格、牌塔（預留空位） */
export const CardTile = memo(function CardTile({ card, variant, imageV, owned, wish, target, yuyu, settings, rate, onOwned, onWish, onOpen }: Props) {
  const missing = missingCount(target, owned);
  const others = card.variants.length - 1;
  return (
    <article className={`tile${missing === 0 ? ' done' : ''}`}>
      <button type="button" className="tile-open" onClick={() => onOpen(card)} aria-label={`${card.number} ${card.name.ja} 詳細`}>
        <CardImage card={card} variant={imageV} show={settings.showImages} />
        <span className="tile-caption">
          <span>{card.number}</span>
          <span className="rarity">{variant.rarity}</span>
          {others > 0 && <span className="more">＋{others} 版本</span>}
          {variant.products.length > 1 && <span className="reprint">再收錄</span>}
        </span>
      </button>
      <WishButton className="tile-wish" on={wish} onToggle={() => onWish(variant.id, !wish)} label={`${card.number} ${variant.label}`} />
      <div className="tile-row qty">
        <span className={`missing${missing > 0 ? ' need' : ''}`} title={`目標 ${target} 張`}>
          缺 <b>{missing}</b>
        </span>
        <CountInput compact value={owned} onChange={(n) => onOwned(variant.id, n)} label={`${card.number} ${variant.rarity} 持有`} />
      </div>
      <div className="tile-row price">
        {yuyu && yuyu.price != null ? (
          <>
            <span className={yuyu.inStock ? '' : 'soldout'}>{formatJpy(yuyu.price, settings, rate)}</span>
            <small className={isStale(yuyu.fetchedAt, settings.staleDays) ? 'stale' : 'muted'}>
              {!yuyu.inStock && '缺貨 '}
              {fmtDate(yuyu.fetchedAt).slice(5)}
            </small>
          </>
        ) : (
          <span className="muted">無價格資料</span>
        )}
      </div>
      <div className="tile-row ruten" aria-hidden="true" />
    </article>
  );
});
