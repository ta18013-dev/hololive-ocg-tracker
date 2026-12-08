import { useEffect, useMemo, useRef, useState } from 'react';
import type { Labels, Products } from '../lib/types';
import { dual } from '../lib/shared/labels';
import { productHeadline, shortNameEn, shortNameJa } from '../lib/shared/products';
import { toggleIn } from './ChipGroup';

interface Props {
  products: Products;
  labels: Labels;
  /** 卡表中有出現的商品代碼 */
  used: string[];
  selected: string[];
  onChange: (next: string[]) => void;
}

interface TreeNode {
  id: string;
  label: string;
  children?: TreeNode[];
  items?: string[];
}

const byDateDesc = (products: Products) => (a: string, b: string) =>
  (products[b]?.releaseDate ?? '').localeCompare(products[a]?.releaseDate ?? '') || a.localeCompare(b);

/**
 * 收錄商品下拉式階層選單（與所屬團體選單相同的呈現方式，規劃 10.6）：
 *  ブースターパック → General (hBP Series)／Special (Other) → 商品
 *  スタートデッキ → 商品；其他 → 商品
 *  分類節點的勾選框＝勾選／取消其下所有商品（部分勾選時顯示半選）。
 */
export function ProductTree({ products, labels, used, selected, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set(['booster']));
  const ref = useRef<HTMLDivElement>(null);
  const query = q.trim().toLowerCase();

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  const nameOf = (c: string) => (products[c] ? dual({ ja: shortNameJa(products[c]), en: shortNameEn(products[c]) }) : c);
  const matches = (c: string) => {
    if (!query) return true;
    const p = products[c];
    return [c, p?.name, p?.nameEn, nameOf(c)].some((s) => s?.toLowerCase().includes(query));
  };

  const tree = useMemo<TreeNode[]>(() => {
    const L = (k: string) => dual(labels.productCategory[k], k);
    const sort = byDateDesc(products);
    const of = (pred: (c: string) => boolean) => used.filter(pred).sort(sort);
    const cat = (c: string) => products[c]?.category ?? 'other';
    const nodes: TreeNode[] = [
      {
        id: 'booster',
        label: L('booster'),
        children: [
          { id: 'booster/regular', label: L('booster/regular'), items: of((c) => cat(c) === 'booster' && products[c]?.subcategory === 'regular') },
          { id: 'booster/extra', label: L('booster/extra'), items: of((c) => cat(c) === 'booster' && products[c]?.subcategory !== 'regular') }
        ]
      },
      { id: 'deck', label: L('deck'), items: of((c) => cat(c) === 'deck') },
      { id: 'other', label: L('other'), items: of((c) => cat(c) === 'other') }
    ];
    return nodes;
  }, [products, labels, used]);

  const itemsOf = (n: TreeNode): string[] => [...(n.items ?? []), ...(n.children ?? []).flatMap(itemsOf)];
  const isOpen = (id: string) => Boolean(query) || expanded.has(id);
  const toggleExpand = (id: string) =>
    setExpanded((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const renderNode = (n: TreeNode, level: 'branch' | 'group'): JSX.Element | null => {
    const all = itemsOf(n);
    const visibleItems = (n.items ?? []).filter(matches);
    const children = (n.children ?? []).map((c) => renderNode(c, 'group')).filter(Boolean);
    if (all.length === 0 || (query && visibleItems.length === 0 && children.length === 0)) return null;
    const checked = all.every((c) => selected.includes(c));
    const some = all.some((c) => selected.includes(c));
    return (
      <li key={n.id} className={`tree-node level-${level}`}>
        <div className="tree-row">
          <button type="button" className="expander" aria-expanded={isOpen(n.id)} aria-label={`展開 ${n.label}`} onClick={() => toggleExpand(n.id)}>
            {isOpen(n.id) ? '▾' : '▸'}
          </button>
          <label>
            <input
              type="checkbox"
              checked={checked}
              ref={(el) => {
                if (el) el.indeterminate = some && !checked;
              }}
              onChange={() => onChange(checked ? selected.filter((c) => !all.includes(c)) : [...new Set([...selected, ...all])])}
            />
            {n.label}
            <small className="muted">（{all.length}）</small>
          </label>
        </div>
        {isOpen(n.id) && (
          <ul>
            {children}
            {visibleItems.map((c) => (
              <li key={c} className="tree-row level-member">
                <label>
                  <input type="checkbox" checked={selected.includes(c)} onChange={() => onChange(toggleIn(selected, c))} />
                  <span className="product-name">
                    <small className="muted">{productHeadline(c, products[c])}</small>
                    <span>{nameOf(c)}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </li>
    );
  };

  return (
    <div className="talent-tree" ref={ref}>
      <button type="button" className="dropdown-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span>{selected.length ? `已選 ${selected.length} 項` : '全部'}</span>
        <span aria-hidden>▾</span>
      </button>
      {selected.length > 0 && (
        <ul className="selected-chips" aria-label="已選的收錄商品">
          {[...selected].sort(byDateDesc(products)).map((c) => (
            <li key={c}>
              <button type="button" onClick={() => onChange(selected.filter((x) => x !== c))} aria-label={`移除 ${c}`}>
                {c} {products[c] ? shortNameJa(products[c]) : ''} ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <div className="dropdown-panel">
          <input type="search" placeholder="搜尋商品（編號、日文或英文）" value={q} onChange={(e) => setQ(e.target.value)} aria-label="搜尋商品" autoFocus />
          <ul className="tree">{tree.map((n) => renderNode(n, 'branch'))}</ul>
          <div className="dropdown-foot">
            <button type="button" onClick={() => onChange([])}>清除</button>
            <button type="button" onClick={() => setOpen(false)}>完成</button>
          </div>
        </div>
      )}
    </div>
  );
}
