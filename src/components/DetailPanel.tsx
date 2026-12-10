import { useEffect, useMemo, useState } from 'react';
import { WishButton } from './WishButton';
import type { RowPatch } from '../lib/db';
import type { RefData } from '../lib/data';
import type { Card, CollectionRow, PriceEntry, Settings } from '../lib/types';
import { formatJpy, isStale, searchLinks } from '../lib/price';
import { defaultTarget, displayVariant, imageVariant, missingCount, rarityRank } from '../lib/shared/rarity';
import { dual } from '../lib/shared/labels';
import { otherTags } from '../lib/shared/talents';
import { CardImage } from './CardImage';
import { CountInput } from './CountInput';

interface Props {
  card: Card;
  refs: RefData;
  rows: Map<string, CollectionRow>;
  prices: Record<string, PriceEntry[]>;
  settings: Settings;
  rate: number | null;
  onChange: (variantId: string, patch: RowPatch) => void;
  onClose: () => void;
}

const OFFICIAL = 'https://hololive-official-cardgame.com/cardlist/?id=';

/**
 * 詳細面板：左側大圖（顯示被點選那一行的版本），右側第一行為其他 tag，
 * 下方依稀有度列出各版本：稀有度｜出處｜持有｜目標｜參考價（遊々亭）。
 */
export function DetailPanel({ card, refs, rows, prices, settings, rate, onChange, onClose }: Props) {
  const { labels, rarity, targets, talents } = refs;
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', esc);
    document.body.classList.add('modal-open');
    return () => {
      document.removeEventListener('keydown', esc);
      document.body.classList.remove('modal-open');
    };
  }, [onClose]);

  // 依稀有度階級排序（同級：無尾碼優先、官方 ID 小者優先；P 最後）
  const variants = useMemo(
    () =>
      [...card.variants].sort(
        (a, b) =>
          rarityRank(rarity, card.type, a.rarity) - rarityRank(rarity, card.type, b.rarity) ||
          (a.suffix ? 1 : 0) - (b.suffix ? 1 : 0) ||
          Number(a.officialId ?? 1e9) - Number(b.officialId ?? 1e9) ||
          a.id.localeCompare(b.id)
      ),
    [card, rarity]
  );
  const [selectedId, setSelectedId] = useState(() => (displayVariant(card, rarity) ?? card.variants[0]).id);
  const selected = variants.find((v) => v.id === selectedId) ?? variants[0];

  const typeText = [
    card.type ? dual(labels.cardType[card.type]) : card.typeRaw,
    card.subtype ? dual(labels.cardType[card.subtype]) : '',
    card.limited ? dual(labels.cardType.limited) : ''
  ]
    .filter(Boolean)
    .join('・');
  const member = talents.branches
    .flatMap((b) => b.groups)
    .concat(talents.topGroups)
    .flatMap((g) => g.members)
    .find((m) => m.ja === (card.artist ?? card.name.ja));
  const tags = otherTags(talents, card.tags ?? []);
  const links = searchLinks(card.number);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section className="detail" role="dialog" aria-modal="true" aria-label={`${card.number} ${card.name.ja}`} onClick={(e) => e.stopPropagation()}>
        <header className="detail-head">
          <div>
            <h2>{member ? dual({ ja: member.ja, en: member.en }) : card.name.ja}</h2>
            <p className="muted">
              {card.number}
              {typeText && `　${typeText}`}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="關閉">
            ✕
          </button>
        </header>

        <div className="detail-body">
          <figure className="detail-image">
            <CardImage card={card} variant={imageVariant(card, selected, rarity)} show={settings.showImages} size="large" />
            <figcaption className="muted small">
              {selected.label}
              {selected.officialId && (
                <>
                  {'　'}
                  <a href={OFFICIAL + selected.officialId} target="_blank" rel="noreferrer">
                    官方頁
                  </a>
                </>
              )}
            </figcaption>
          </figure>

          <div className="detail-side">
            {tags.length > 0 && <p className="detail-tags">{tags.join(' ')}</p>}
            <table className="variant-table">
              <thead>
                <tr>
                  <th scope="col" className="wish-col">
                    <span className="sr-only">想要</span>
                  </th>
                  <th scope="col">
                    <span className="sr-only">稀有度</span>
                  </th>
                  <th scope="col">出處</th>
                  <th scope="col">持有</th>
                  <th scope="col">目標</th>
                  <th scope="col">參考價</th>
                </tr>
              </thead>
              <tbody>
                {variants.map((v) => {
                  const row = rows.get(v.id);
                  const owned = row?.owned ?? 0;
                  const target = row?.target ?? defaultTarget(targets, v.rarity, settings.targetOverrides);
                  const yuyu = (prices[v.id] ?? []).find((e) => e.shop === 'yuyu-tei');
                  const isSel = v.id === selected.id;
                  return (
                    <tr
                      key={v.id}
                      className={`${isSel ? 'selected' : ''}${missingCount(target, owned) === 0 ? ' done' : ''}`}
                      onClickCapture={(e) => {
                        // 點愛心不切換卡圖（規劃 14.3）
                        if (!(e.target as HTMLElement).closest('.wish-btn')) setSelectedId(v.id);
                      }}
                      aria-selected={isSel}
                    >
                      <td className="wish-col">
                        <WishButton on={!!row?.wish} onToggle={() => onChange(v.id, { wish: !row?.wish })} label={v.label} />
                      </td>
                      <th scope="row">
                        <button type="button" className="row-select" onClick={() => setSelectedId(v.id)} aria-label={`顯示 ${v.label} 的卡圖`}>
                          {v.rarity}
                          {v.suffix && <small className="parallel">パラレル</small>}
                        </button>
                      </th>
                      <td className="src">{v.products.join('、')}</td>
                      <td>
                        <CountInput compact value={owned} onChange={(n) => onChange(v.id, { owned: n })} label={`${v.label} 持有`} />
                      </td>
                      <td>
                        <CountInput compact value={target} onChange={(n) => onChange(v.id, { target: n })} label={`${v.label} 目標`} />
                      </td>
                      <td className="price">
                        {yuyu && yuyu.price != null ? (
                          <span className={`${yuyu.inStock ? '' : 'soldout'}${isStale(yuyu.fetchedAt, settings.staleDays) ? ' stale' : ''}`} title={yuyu.inStock ? '' : '缺貨'}>
                            {formatJpy(yuyu.price, settings, rate)}
                          </span>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <footer className="detail-foot">
          <a href={links.yuyutei} target="_blank" rel="noreferrer">
            查遊々亭
          </a>
          <a href={links.ruten} target="_blank" rel="noreferrer">
            查牌塔
          </a>
          <span className="muted small">卡圖 © COVER｜非官方粉絲工具</span>
        </footer>
      </section>
    </div>
  );
}
