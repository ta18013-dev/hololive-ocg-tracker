import { useMemo } from 'react';
import type { RefData } from '../lib/data';
import type { Card } from '../lib/types';
import { activeCount, emptyFilter, type FilterState } from '../lib/shared/filter';
import { dual } from '../lib/shared/labels';
import { normTag } from '../lib/shared/talents';
import { ChipGroup, toggleIn } from './ChipGroup';
import { TalentTree } from './TalentTree';

interface Props {
  refs: RefData;
  cards: Card[];
  filter: FilterState;
  setFilter: (f: FilterState) => void;
  resultCount: number;
  searchTextDefault: boolean;
  open: boolean;
  onClose: () => void;
}

const SUBTYPES = ['staff', 'item', 'tool', 'event', 'fan'];
const BLOOMS = ['Debut', '1st', '2nd', 'Spot'];
const COLORS = ['white', 'green', 'red', 'blue', 'purple', 'yellow', 'none'];

function Section({ title, children, defaultOpen = true, count = 0 }: { title: string; children: React.ReactNode; defaultOpen?: boolean; count?: number }) {
  return (
    <details className="f-section" open={defaultOpen}>
      <summary>
        {title}
        {count > 0 && <span className="badge">{count}</span>}
      </summary>
      <div className="f-body">{children}</div>
    </details>
  );
}

export function FilterPanel({ refs, cards, filter: f, setFilter, resultCount, searchTextDefault, open, onClose }: Props) {
  const { labels, talents, products, rarity } = refs;
  const set = (patch: Partial<FilterState>) => setFilter({ ...f, ...patch });
  const L = (group: keyof typeof labels, key: string) => dual(labels[group][key], key);

  // 稀有度分組：一般／推し／エール／P（SEC 兩張表都有，只出現一次）
  const rarityGroups = useMemo(() => {
    const seen = new Set<string>();
    const flat = (k: string) => (rarity.tables[k] ?? []).flat().filter((r) => !seen.has(r) && (seen.add(r), true));
    return [
      { title: '一般', items: flat('default') },
      { title: '推し', items: flat('oshi') },
      { title: 'エール', items: flat('cheer') },
      { title: '其他', items: rarity.untiered.filter((r) => !seen.has(r)) }
    ].filter((g) => g.items.length);
  }, [rarity]);

  // 收錄商品：依分類（補充包：常規／特殊、預組、其他）分組，同組依發售日新到舊；只列出卡表中有出現的商品
  const productGroups = useMemo(() => {
    const used = new Set(cards.flatMap((c) => c.variants.flatMap((v) => v.products)));
    const codes = Object.keys(products).filter((c) => used.has(c));
    const key = (c: string) => (products[c].subcategory ? `${products[c].category}/${products[c].subcategory}` : products[c].category);
    const order = ['booster/regular', 'booster/extra', 'booster', 'deck', 'other'];
    const groups = new Map<string, string[]>();
    for (const c of codes) groups.set(key(c), [...(groups.get(key(c)) ?? []), c]);
    const unknown = [...used].filter((c) => !products[c]);
    if (unknown.length) groups.set('other', [...(groups.get('other') ?? []), ...unknown]);
    return [...groups]
      .sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
      .map(([k, list]) => ({
        key: k,
        title: k.startsWith('booster/') ? `${L('productCategory', 'booster')}／${L('productCategory', k)}` : L('productCategory', k),
        items: list.sort((a, b) => (products[b]?.releaseDate ?? '').localeCompare(products[a]?.releaseDate ?? '') || a.localeCompare(b))
      }));
  }, [cards, products, labels]);

  // tag：卡表中出現過的 tag，依出現次數排序
  const tagOptions = useMemo(() => {
    const count = new Map<string, number>();
    for (const c of cards) for (const t of c.tags ?? []) count.set(normTag(t), (count.get(normTag(t)) ?? 0) + 1);
    return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => ({ value: t, label: '#' + t }));
  }, [cards]);

  const allSub = SUBTYPES.every((s) => f.types.includes(s));
  const someSub = SUBTYPES.some((s) => f.types.includes(s));
  const prodLabel = (c: string) => (products[c] ? dual({ ja: products[c].name, en: products[c].nameEn }) : c);

  return (
    <aside className={`filter-panel${open ? ' open' : ''}`} aria-label="篩選條件">
      <div className="fp-head">
        <strong>篩選</strong>
        <span className="muted">符合 {resultCount} 張</span>
        <button type="button" onClick={() => setFilter(emptyFilter(searchTextDefault))} disabled={activeCount(f) === 0}>
          清除全部
        </button>
        <button type="button" className="fp-close" onClick={onClose} aria-label="關閉篩選">
          完成
        </button>
      </div>

      <div className="fp-body">
        <div className="f-keyword">
          <input type="search" placeholder="卡號、卡名、藝人" value={f.keyword} onChange={(e) => set({ keyword: e.target.value })} aria-label="關鍵字" />
          <label className="check">
            <input type="checkbox" checked={f.searchText} onChange={(e) => set({ searchText: e.target.checked })} />
            同時搜尋卡片敘述
          </label>
          <label className="check">
            <input type="checkbox" checked={f.onlyMissing} onChange={(e) => set({ onlyMissing: e.target.checked })} />
            只看缺卡
          </label>
        </div>

        <Section title="所屬團體" count={f.branches.length + f.groups.length + f.members.length}>
          <TalentTree talents={talents} branches={f.branches} groups={f.groups} members={f.members} onChange={(n) => set(n)} />
        </Section>

        <Section title="カードタイプ (Card Type)" count={f.types.length + (f.limited ? 1 : 0)}>
          <div className="chips" role="group" aria-label="カードタイプ">
            <button type="button" className="chip-btn" aria-pressed={f.types.length === 0 && !f.limited} onClick={() => set({ types: [], limited: false })}>
              {L('cardType', 'all')}
            </button>
            {['holomem', 'buzz', 'oshi'].map((t) => (
              <button key={t} type="button" className="chip-btn" aria-pressed={f.types.includes(t)} onClick={() => set({ types: toggleIn(f.types, t) })}>
                {L('cardType', t)}
              </button>
            ))}
            <button
              type="button"
              className={`chip-btn${someSub && !allSub ? ' partial' : ''}`}
              aria-pressed={allSub ? true : someSub ? 'mixed' : false}
              onClick={() => set({ types: allSub ? f.types.filter((t) => !SUBTYPES.includes(t)) : [...new Set([...f.types, ...SUBTYPES])] })}
            >
              {L('cardType', 'support')}
            </button>
            <button type="button" className="chip-btn" aria-pressed={f.types.includes('cheer')} onClick={() => set({ types: toggleIn(f.types, 'cheer') })}>
              {L('cardType', 'cheer')}
            </button>
          </div>
          <div className="chips sub" role="group" aria-label="サポート子種類">
            {SUBTYPES.map((t) => (
              <button key={t} type="button" className="chip-btn small" aria-pressed={f.types.includes(t)} onClick={() => set({ types: toggleIn(f.types, t) })}>
                {L('cardType', t)}
              </button>
            ))}
            <button type="button" className="chip-btn small limited" aria-pressed={f.limited} onClick={() => set({ limited: !f.limited })}>
              {L('cardType', 'limited')}
            </button>
          </div>
          <p className="hint">LIMITED 為縮小範圍：與其他勾選的種類同時成立。</p>
        </Section>

        <Section title="Bloomレベル (Bloom Level)" count={f.bloom.length}>
          <ChipGroup label="Bloomレベル" options={BLOOMS.map((b) => ({ value: b, label: L('bloom', b) }))} selected={f.bloom} onToggle={(v) => set({ bloom: toggleIn(f.bloom, v) })} />
        </Section>

        <Section title="色 (Color)" count={f.colors.length}>
          <ChipGroup
            label="色"
            options={COLORS.map((c) => ({ value: c, label: L('color', c), className: `swatch c-${c}` }))}
            selected={f.colors}
            onToggle={(v) => {
              // 「無」與其他顏色互斥（同時勾選必然 0 筆）
              if (v === 'none') set({ colors: f.colors.includes('none') ? [] : ['none'] });
              else set({ colors: toggleIn(f.colors.filter((c) => c !== 'none'), v) });
            }}
          />
          <p className="hint">勾選多色＝同時具有所有勾選顏色；勾選顏色時不含支援卡。</p>
        </Section>

        <Section title="レアリティ (Rarity)" count={f.rarities.length}>
          {rarityGroups.map((g) => (
            <div key={g.title} className="f-subgroup">
              <span className="sub-title">{g.title}</span>
              <ChipGroup label={`レアリティ ${g.title}`} options={g.items.map((r) => ({ value: r, label: r }))} selected={f.rarities} onToggle={(v) => set({ rarities: toggleIn(f.rarities, v) })} />
            </div>
          ))}
        </Section>

        <Section title="收錄商品" count={f.products.length} defaultOpen={false}>
          {productGroups.map((g) => {
            const all = g.items.every((c) => f.products.includes(c));
            const some = g.items.some((c) => f.products.includes(c));
            return (
              <div key={g.key} className="f-subgroup">
                <label className="check sub-title">
                  <input
                    type="checkbox"
                    checked={all}
                    ref={(el) => {
                      if (el) el.indeterminate = some && !all;
                    }}
                    onChange={() => set({ products: all ? f.products.filter((c) => !g.items.includes(c)) : [...new Set([...f.products, ...g.items])] })}
                  />
                  {g.title}
                </label>
                <ul className="product-list">
                  {g.items.map((c) => (
                    <li key={c}>
                      <label className="check">
                        <input type="checkbox" checked={f.products.includes(c)} onChange={() => set({ products: toggleIn(f.products, c) })} />
                        <span>
                          <code>{c}</code> {prodLabel(c)}
                          {products[c]?.releaseDate && <small className="muted"> {products[c].releaseDate}</small>}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </Section>

        <Section title="tag" count={f.tags.length} defaultOpen={false}>
          {tagOptions.length ? (
            <div className="tag-box">
              <ChipGroup label="tag" options={tagOptions} selected={f.tags} onToggle={(v) => set({ tags: toggleIn(f.tags, v) })} />
            </div>
          ) : (
            <p className="hint">卡表尚無 tag 資料（執行 npm run fetch-details 後才會出現）。</p>
          )}
        </Section>
      </div>
    </aside>
  );
}
