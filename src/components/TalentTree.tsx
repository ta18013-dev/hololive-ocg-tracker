import { useEffect, useMemo, useRef, useState } from 'react';
import type { Member, TalentGroup, Talents } from '../lib/types';
import { dual } from '../lib/shared/labels';
import { toggleIn } from './ChipGroup';

interface Props {
  talents: Talents;
  branches: string[];
  groups: string[];
  members: string[];
  onChange: (next: { branches: string[]; groups: string[]; members: string[] }) => void;
}

const matches = (m: Member, q: string) => !q || m.ja.toLowerCase().includes(q) || m.en.toLowerCase().includes(q);

/**
 * 所屬團體下拉式階層選單（規劃 10.1.1）：
 *  分部（JP／EN／ID）→ 團體 → 成員；ReGLOSS 等頂層團體與分部同層，成員直接在下一層。
 *  三層各自獨立勾選：勾上層不會連帶勾下層，反之亦然。
 */
export function TalentTree({ talents, branches, groups, members, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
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

  const groupLabel = useMemo(() => {
    const m = new Map<string, string>();
    for (const b of talents.branches) for (const g of b.groups) m.set(g.id, dual(g.label));
    for (const g of talents.topGroups) m.set(g.id, dual(g.label));
    return m;
  }, [talents]);

  const isOpen = (id: string) => Boolean(query) || expanded.has(id);
  const toggleExpand = (id: string) =>
    setExpanded((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const set = (patch: Partial<{ branches: string[]; groups: string[]; members: string[] }>) => onChange({ branches, groups, members, ...patch });

  const memberRows = (g: TalentGroup) =>
    g.members
      .filter((m) => matches(m, query))
      .map((m) => (
        <li key={g.id + m.ja} className="tree-row level-member">
          <label>
            <input type="checkbox" checked={members.includes(m.ja)} onChange={() => set({ members: toggleIn(members, m.ja) })} />
            <span className="member-name">
              <span>{m.ja}</span>
              {m.en && m.en !== m.ja && <small className="muted">{m.en}</small>}
            </span>
          </label>
        </li>
      ));

  const groupNode = (g: TalentGroup, level: 'group' | 'top') => {
    const rows = memberRows(g);
    if (query && rows.length === 0) return null;
    return (
      <li key={g.id} className={`tree-node level-${level}`}>
        <div className="tree-row">
          <button type="button" className="expander" aria-expanded={isOpen(g.id)} aria-label={`展開 ${dual(g.label)}`} onClick={() => toggleExpand(g.id)}>
            {isOpen(g.id) ? '▾' : '▸'}
          </button>
          <label>
            <input type="checkbox" checked={groups.includes(g.id)} onChange={() => set({ groups: toggleIn(groups, g.id) })} />
            {dual(g.label)}
          </label>
        </div>
        {isOpen(g.id) && <ul>{rows}</ul>}
      </li>
    );
  };

  const summary = [
    ...talents.branches.filter((b) => branches.includes(b.id)).map((b) => ({ key: 'b:' + b.id, text: dual(b.label), remove: () => set({ branches: branches.filter((x) => x !== b.id) }) })),
    ...groups.map((id) => ({ key: 'g:' + id, text: groupLabel.get(id) ?? id, remove: () => set({ groups: groups.filter((x) => x !== id) }) })),
    ...members.map((ja) => ({ key: 'm:' + ja, text: ja, remove: () => set({ members: members.filter((x) => x !== ja) }) }))
  ];

  return (
    <div className="talent-tree" ref={ref}>
      <button type="button" className="dropdown-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span>{summary.length ? `已選 ${summary.length} 項` : '全部'}</span>
        <span aria-hidden>▾</span>
      </button>
      {summary.length > 0 && (
        <ul className="selected-chips" aria-label="已選的所屬團體">
          {summary.map((s) => (
            <li key={s.key}>
              <button type="button" onClick={s.remove} aria-label={`移除 ${s.text}`}>
                {s.text} ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <div className="dropdown-panel">
          <input type="search" placeholder="搜尋成員（日文或英文）" value={q} onChange={(e) => setQ(e.target.value)} aria-label="搜尋成員" autoFocus />
          <ul className="tree">
            {talents.branches.map((b) => {
              const children = b.groups.map((g) => groupNode(g, 'group')).filter(Boolean);
              if (query && children.length === 0) return null;
              return (
                <li key={b.id} className="tree-node level-branch">
                  <div className="tree-row">
                    <button type="button" className="expander" aria-expanded={isOpen(b.id)} aria-label={`展開 ${dual(b.label)}`} onClick={() => toggleExpand(b.id)}>
                      {isOpen(b.id) ? '▾' : '▸'}
                    </button>
                    <label>
                      <input type="checkbox" checked={branches.includes(b.id)} onChange={() => set({ branches: toggleIn(branches, b.id) })} />
                      {dual(b.label)}
                      <small className="muted">（#{b.tag}）</small>
                    </label>
                  </div>
                  {isOpen(b.id) && <ul>{children}</ul>}
                </li>
              );
            })}
            {talents.topGroups.map((g) => groupNode(g, 'top'))}
          </ul>
          <div className="dropdown-foot">
            <button type="button" onClick={() => onChange({ branches: [], groups: [], members: [] })}>清除</button>
            <button type="button" onClick={() => setOpen(false)}>完成</button>
          </div>
        </div>
      )}
    </div>
  );
}
