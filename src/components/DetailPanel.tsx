import { useEffect } from 'react';
import type { RefData } from '../lib/data';
import type { Card, CollectionRow, PriceEntry, Settings } from '../lib/types';
import { fmtDate, formatJpy, isStale, ntd, searchLinks, shopLabel } from '../lib/price';
import { defaultTarget, displayVariant, missingCount } from '../lib/shared/rarity';
import { dual } from '../lib/shared/labels';
import { CardImage } from './CardImage';
import { CountInput } from './CountInput';

interface Props {
  card: Card;
  refs: RefData;
  rows: Map<string, CollectionRow>;
  prices: Record<string, PriceEntry[]>;
  settings: Settings;
  rate: number | null;
  onChange: (variantId: string, patch: { owned?: number; target?: number | null }) => void;
  onClose: () => void;
}

const OFFICIAL = 'https://hololive-official-cardgame.com/cardlist/?id=';

/** 點開卡片：列出該卡號所有版本，可逐一編輯持有數與目標數（規劃 10.2 第 5 點） */
export function DetailPanel({ card, refs, rows, prices, settings, rate, onChange, onClose }: Props) {
  const { labels, products, rarity, targets, talents } = refs;
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', esc);
    document.body.classList.add('modal-open');
    return () => {
      document.removeEventListener('keydown', esc);
      document.body.classList.remove('modal-open');
    };
  }, [onClose]);

  const main = displayVariant(card, rarity) ?? card.variants[0];
  const typeText = [
    card.type ? dual(labels.cardType[card.type]) : card.typeRaw,
    card.subtype ? dual(labels.cardType[card.subtype]) : '',
    card.limited ? dual(labels.cardType.limited) : ''
  ]
    .filter(Boolean)
    .join('・');
  const member = talents.branches.flatMap((b) => b.groups).concat(talents.topGroups).flatMap((g) => g.members).find((m) => m.ja === card.artist);
  const links = searchLinks(card.number);
  const variants = [...card.variants].sort((a, b) => (a.id === main.id ? -1 : b.id === main.id ? 1 : 0));

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section className="detail" role="dialog" aria-modal="true" aria-label={`${card.number} ${card.name.ja}`} onClick={(e) => e.stopPropagation()}>
        <header className="detail-head">
          <div>
            <h2>{member ? dual({ ja: member.ja, en: member.en }) : card.name.ja}</h2>
            <p className="muted">
              {card.number}　{typeText}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="關閉">
            ✕
          </button>
        </header>

        <div className="detail-top">
          <CardImage card={card} variant={main} show={settings.showImages} size="large" />
          <dl className="facts">
            {card.colors && card.colors.length > 0 && (
              <>
                <dt>色</dt>
                <dd>{card.colors.map((c) => dual(labels.color[c], c)).join('・')}</dd>
              </>
            )}
            {card.bloomLevel && (
              <>
                <dt>Bloom</dt>
                <dd>{card.bloomLevel}</dd>
              </>
            )}
            {card.hp !== undefined && (
              <>
                <dt>HP</dt>
                <dd>{card.hp}</dd>
              </>
            )}
            {card.tags && card.tags.length > 0 && (
              <>
                <dt>タグ</dt>
                <dd>{card.tags.join(' ')}</dd>
              </>
            )}
          </dl>
        </div>
        {card.text && <p className="card-text">{card.text}</p>}

        <h3>版本（{card.variants.length}）</h3>
        <ul className="variant-list">
          {variants.map((v) => {
            const row = rows.get(v.id);
            const owned = row?.owned ?? 0;
            const def = defaultTarget(targets, v.rarity, settings.targetOverrides);
            const target = row?.target ?? def;
            const entries = prices[v.id] ?? [];
            return (
              <li key={v.id} className={missingCount(target, owned) === 0 ? 'done' : ''}>
                <CardImage card={card} variant={v} show={settings.showImages} size="thumb" />
                <div className="v-main">
                  <div className="v-title">
                    <strong>{v.label}</strong>
                    {v.officialId && (
                      <a href={OFFICIAL + v.officialId} target="_blank" rel="noreferrer">
                        官方頁
                      </a>
                    )}
                  </div>
                  <ul className="v-products">
                    {v.products.map((p) => (
                      <li key={p}>
                        <code>{p}</code> {products[p] ? dual({ ja: products[p].name, en: products[p].nameEn }) : ''}
                        {products[p]?.releaseDate && <small className="muted"> {products[p].releaseDate}</small>}
                      </li>
                    ))}
                  </ul>
                  {v.illustrator && <p className="muted small">イラスト：{v.illustrator}</p>}
                  <ul className="v-prices">
                    {entries.length === 0 && <li className="muted">無價格資料</li>}
                    {entries.map((e) => (
                      <li key={e.shop}>
                        {e.url ? (
                          <a href={e.url} target="_blank" rel="noreferrer">
                            {shopLabel[e.shop] ?? e.shop}
                          </a>
                        ) : (
                          shopLabel[e.shop] ?? e.shop
                        )}
                        ：{e.price == null ? '無價格' : e.currency === 'JPY' ? formatJpy(e.price, settings, rate) : ntd(e.price)}
                        {!e.inStock && <span className="tag warn">缺貨</span>}
                        <small className={isStale(e.fetchedAt, settings.staleDays) ? 'stale' : 'muted'}> {fmtDate(e.fetchedAt)} 擷取</small>
                      </li>
                    ))}
                  </ul>
                  <div className="v-counts">
                    <label>
                      持有
                      <CountInput value={owned} onChange={(n) => onChange(v.id, { owned: n })} label={`${v.label} 持有`} />
                    </label>
                    <label>
                      目標
                      <CountInput value={target} onChange={(n) => onChange(v.id, { target: n })} label={`${v.label} 目標`} />
                    </label>
                    {row?.target != null && row.target !== def ? (
                      <button type="button" className="link" onClick={() => onChange(v.id, { target: null })}>
                        改回預設 {def}
                      </button>
                    ) : (
                      <span className="muted small">預設 {def}</span>
                    )}
                    <span className={`missing${missingCount(target, owned) > 0 ? ' need' : ''}`}>缺 {missingCount(target, owned)}</span>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>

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
