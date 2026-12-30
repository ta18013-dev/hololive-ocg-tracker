// 收卡圖（規劃 17）：從想要的卡片中選取 → 填張數、選排序 → 輸出成圖片（PNG）
// v0.9.1：一張圖固定橫 6 張、最多直 9 列（54 張），超過時分成多張；卡圖右下角「系列編號」與「張數」兩個黑底方框；
// 卡圖下方以色條標示系列（同系列同色）；可依系列編號或稀有度的順序／倒序排列。
import { Fragment, useEffect, useMemo, useState } from "react";
import { db } from "../lib/db";
import { imageVariant, missingCount } from "../lib/shared/rarity";
import type {
  Card,
  CollectionRow,
  Products,
  RarityOrder,
  Variant,
} from "../lib/types";
import { CardImage } from "./CardImage";

export const WANTED_TITLE = "收卡清單";
export const WANTED_FOOTER = "交易方式：面交、店到店";
const STORE_KEY = "wanted:image";
export const COLS = 6;
export const MAX_ROWS = 9;
export const PER_IMAGE = COLS * MAX_ROWS;
/** 每張卡最多可填的張數（三位數） */
export const MAX_QTY = 999;

/** 系列色條的顏色（依出現順序分配；同系列同色） */
export const SERIES_COLORS = [
  "#e6194b",
  "#3cb44b",
  "#4363d8",
  "#f58231",
  "#911eb4",
  "#42d4f4",
  "#f032e6",
  "#9a6324",
  "#469990",
  "#808000",
  "#000075",
  "#bfef45",
];

export type SortKey =
  "series-asc" | "series-desc" | "rarity-asc" | "rarity-desc";
export const SORT_LABELS: Record<SortKey, string> = {
  "series-asc": "系列編號（順序）",
  "series-desc": "系列編號（倒序）",
  "rarity-asc": "稀有度（低→高）",
  "rarity-desc": "稀有度（高→低）",
};

/** 選卡範圍：缺卡（持有 < 目標）／無缺卡（持有 ≥ 目標）／總覽 */
export type Scope = "missing" | "complete" | "all";
export const SCOPE_LABELS: Record<Scope, string> = {
  missing: "缺卡",
  complete: "無缺卡",
  all: "總覽",
};
export function inScope(scope: Scope, target: number, owned: number): boolean {
  if (scope === "all") return true;
  const m = missingCount(target, owned) > 0;
  return scope === "missing" ? m : !m;
}

export interface Item {
  card: Card;
  variant: Variant;
  /** 畫圖用的版本（S 共用 C／U／R 卡圖，規劃 10.2） */
  imageV: Variant;
  /** 該版本所在的系列編號：收錄商品含卡號前綴者用前綴，否則用第一個收錄商品（例：hBP09 再收錄的異圖） */
  series: string;
}

export function seriesOf(card: Card, v: Variant): string {
  const prefix = card.number.split("-")[0];
  if (
    !v.products.length ||
    v.products.some((p) => p.toLowerCase() === prefix.toLowerCase())
  )
    return prefix;
  return v.products[0];
}

const natural = (a: string, b: string) =>
  a.localeCompare(b, "en", { numeric: true, sensitivity: "base" });

/** 排序（純函式，可測試）：系列編號順序＝自然排序（hBP01 → hBP09 → hEB01 → hSD01…）；同系列依卡號、稀有度 */
/** 收卡圖的稀有度排序（使用者指定，不依 rarity-order.json）。分成四組，依稀有度排序時每組從新的一列開始：
 *  0 主推卡（oshi）：OC < OSR < OUR < SEC
 *  1 一般卡片：C < U < S < R < RR < SR < HR < UR < SEC
 *  2 應援（cheer）：SY（之後 HR）
 *  3 P：不論順序或倒序一律最後
 *  未列出的稀有度排在該組最高階之後 */
export const WANTED_OSHI_ORDER = ["OC", "OSR", "OUR", "SEC"];
export const WANTED_RARITY_ORDER = [
  "C",
  "U",
  "S",
  "R",
  "RR",
  "SR",
  "HR",
  "UR",
  "SEC",
];
export const WANTED_CHEER_ORDER = ["SY", "HR"];
/** 依稀有度排序時各組開頭的標示 */
export const WANTED_GROUP_LABELS: (string | null)[] = [
  "主推卡",
  "一般卡",
  "應援卡",
  "P卡",
];
export function wantedGroup(it: { card: Card; variant: Variant }): number {
  if (it.variant.rarity === "P") return 3;
  if (it.card.type === "oshi") return 0;
  if (it.card.type === "cheer") return 2;
  return 1;
}
export function wantedRarityRank(rarity: string, type?: string): number {
  const steps =
    type === "oshi"
      ? WANTED_OSHI_ORDER
      : type === "cheer"
        ? WANTED_CHEER_ORDER
        : WANTED_RARITY_ORDER;
  const i = steps.indexOf(rarity);
  return i >= 0 ? i : steps.length;
}

export function sortItems(
  items: Item[],
  key: SortKey,
  _order?: RarityOrder,
): Item[] {
  const rank = (it: Item) => wantedRarityRank(it.variant.rarity, it.card.type);
  const bySeries = (a: Item, b: Item) => natural(a.series, b.series);
  const byNumber = (a: Item, b: Item) =>
    natural(a.card.number, b.card.number) ||
    rank(a) - rank(b) ||
    natural(a.variant.id, b.variant.id);
  const sign = key.endsWith("desc") ? -1 : 1;
  return [...items].sort((a, b) =>
    key.startsWith("series")
      ? wantedGroup(a) - wantedGroup(b) ||
        sign * bySeries(a, b) ||
        byNumber(a, b)
      : wantedGroup(a) - wantedGroup(b) ||
        (wantedGroup(a) === 3
          ? (a.card.type === "oshi" ? 0 : 1) - (b.card.type === "oshi" ? 0 : 1) // P：主推卡的 P 在前，不分順序倒序
          : sign * (rank(a) - rank(b))) ||
        natural(a.variant.rarity, b.variant.rarity) ||
        bySeries(a, b) ||
        byNumber(a, b),
  );
}

/** 系列 → 色條顏色（依排序後出現的順序） */
export function seriesColors(items: Item[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const it of items)
    if (!m.has(it.series))
      m.set(it.series, SERIES_COLORS[m.size % SERIES_COLORS.length]);
  return m;
}

/** 色條的分段依據：依稀有度排序時以稀有度（同組內）區分，依系列編號排序時以系列區分 */
export function barKey(it: Item, key: SortKey): string {
  return key.startsWith("rarity")
    ? `${wantedGroup(it)}:${it.variant.rarity}`
    : it.series;
}
/** 色條顏色：依排序後出現順序分配 */
export function barColors(items: Item[], key: SortKey): Map<string, string> {
  const m = new Map<string, string>();
  for (const it of items) {
    const k = barKey(it, key);
    if (!m.has(k)) m.set(k, SERIES_COLORS[m.size % SERIES_COLORS.length]);
  }
  return m;
}

/** 色條分段（純函式，可測試）：同一列中相鄰且同系列的卡連成一條 */
export function barRuns(
  series: string[],
): { start: number; end: number; series: string }[] {
  const runs: { start: number; end: number; series: string }[] = [];
  series.forEach((s, i) => {
    const last = runs[runs.length - 1];
    if (last && last.series === s && last.end === i - 1) last.end = i;
    else runs.push({ start: i, end: i, series: s });
  });
  return runs;
}

/** 排成列（純函式，可測試）：每列最多 6 張；每個分組（系列，或主推卡／一般卡／應援卡／P卡）各自從新的一列開始 */
/** 分組依據：依系列編號排序時以系列分組，依稀有度排序時以主推卡／一般卡／應援卡／P卡分組 */
function groupKey(it: Item, key: SortKey): string {
  void key;
  return String(wantedGroup(it));
}

export function toRows(items: Item[], key: SortKey): Item[][] {
  const blocks: Item[][] = [];
  for (const it of items) {
    const last = blocks[blocks.length - 1];
    if (last && groupKey(last[0], key) === groupKey(it, key)) last.push(it);
    else blocks.push([it]);
  }
  const rows: Item[][] = [];
  for (const b of blocks)
    for (let i = 0; i < b.length; i += COLS) rows.push(b.slice(i, i + COLS));
  return rows;
}

/** 每一列前要顯示的分組標題（純函式，可測試）：各組第一列前顯示系列編號，或「主推卡／一般卡／應援卡／P卡」 */
export interface RowLabel {
  /** 主推卡／一般卡／應援卡／P卡 */
  group?: string;
}
export function rowLabels(rows: Item[][], key: SortKey): (RowLabel | null)[] {
  return rows.map((row, i) => {
    if (!row.length) return null;
    const prev = i > 0 ? rows[i - 1][0] : undefined;
    if (prev && groupKey(prev, key) === groupKey(row[0], key)) return null;
    return { group: WANTED_GROUP_LABELS[wantedGroup(row[0])] ?? undefined };
  });
}

/** 分成多張圖（每張最多 9 列） */
export function pages<T>(rows: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += MAX_ROWS)
    out.push(rows.slice(i, i + MAX_ROWS));
  return out.length ? out : [[]];
}

interface Props {
  cards: Card[];
  rows: Map<string, CollectionRow>;
  order: RarityOrder;
  products: Products;
  showImages: boolean;
  /** 該版本的目標數量（使用者設定或稀有度預設） */
  targetOf: (v: Variant) => number;
  onClose: () => void;
}

type Step = "pick" | "qty" | "screenshot";

export function WantedImage({
  cards,
  rows,
  order,
  showImages,
  targetOf,
  onClose,
}: Props) {
  // 候選：有想要標記的版本（選卡清單依系列編號順序）
  const items = useMemo<Item[]>(() => {
    const out: Item[] = [];
    for (const card of cards)
      for (const v of card.variants)
        if (rows.get(v.id)?.wish)
          out.push({
            card,
            variant: v,
            imageV: imageVariant(card, v, order),
            series: seriesOf(card, v),
          });
    return sortItems(out, "series-desc", order);
  }, [cards, rows, order]);

  const [step, setStep] = useState<Step>("pick");
  const [selected, setSelected] = useState<string[]>([]);
  const [qty, setQty] = useState<Record<string, number>>({});
  // 輸入中的文字（可暫時為空），離開輸入格時還原成目前張數
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [sort, setSort] = useState<SortKey>("series-asc");
  const [scope, setScope] = useState<Scope>("missing");

  // 只記住排序與顯示範圍；選了哪些卡與張數只在這次開啟期間有效，關閉視窗即清除
  useEffect(() => {
    db.kv.get(STORE_KEY).then((r) => {
      const v = r?.value as { sort?: SortKey; scope?: Scope } | undefined;
      if (v?.sort && v.sort in SORT_LABELS) setSort(v.sort);
      if (v?.scope && v.scope in SCOPE_LABELS) setScope(v.scope);
    });
  }, []);
  useEffect(() => {
    db.kv.put({ key: STORE_KEY, value: { sort, scope } });
  }, [sort, scope]);

  // 依選卡範圍顯示的候選（缺卡／無缺卡／總覽只影響顯示；輸出一律包含所有已勾選的卡）
  const shown = useMemo(
    () =>
      items.filter((it) =>
        inScope(
          scope,
          targetOf(it.variant),
          rows.get(it.variant.id)?.owned ?? 0,
        ),
      ),
    [items, scope, targetOf, rows],
  );
  const scopeCount = (sc: Scope) =>
    items.filter((it) =>
      inScope(sc, targetOf(it.variant), rows.get(it.variant.id)?.owned ?? 0),
    ).length;
  const chosen = useMemo(
    () =>
      sortItems(
        items.filter((it) => selected.includes(it.variant.id)),
        sort,
        order,
      ),
    [items, selected, sort, order],
  );
  const colors = useMemo(() => barColors(chosen, sort), [chosen, sort]);
  const byRarity = sort.startsWith("rarity");
  const allRows = toRows(chosen, sort);
  const labels = rowLabels(allRows, sort);
  const groups = pages(allRows.map((row, i) => ({ row, label: labels[i] })));
  const pageNo = (i: number) =>
    groups.length > 1 ? `（${i + 1}／${groups.length}）` : "";

  const allShownOn =
    shown.length > 0 && shown.every((it) => selected.includes(it.variant.id));
  const toggle = (id: string) =>
    setSelected((s) =>
      s.includes(id) ? s.filter((x) => x !== id) : [...s, id],
    );
  const setN = (id: string, n: number) =>
    setQty((q) => ({
      ...q,
      [id]: Math.min(MAX_QTY, Math.max(1, Math.round(n) || 1)),
    }));

  if (step === "screenshot") {
    return (
      <div
        className={`wanted-shot${byRarity ? " by-rarity" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={WANTED_TITLE}
      >
        {groups.map((g, gi) => (
          <div
            key={gi}
            className="wanted-shot-page"
            style={{ ["--cols" as string]: COLS }}
          >
            <h2>
              {WANTED_TITLE}
              {pageNo(gi)}
            </h2>
            {g.map(({ row, label }, ri) => (
              <Fragment key={ri}>
                {label?.group && (
                  <h3 className="wanted-group">{label.group}</h3>
                )}
                <div className="wanted-shot-row">
                  {row.map((it, i) => {
                    const k = barKey(it, sort);
                    const joinL =
                      !!row[i - 1] && barKey(row[i - 1], sort) === k;
                    const joinR =
                      !!row[i + 1] && barKey(row[i + 1], sort) === k;
                    return (
                      <div key={it.variant.id} className="wanted-cell">
                        <div className="wanted-cell-img">
                          <CardImage
                            card={it.card}
                            variant={it.imageV}
                            show
                            size="tile"
                          />
                          <span className="wanted-badges">
                            <span>{it.series}</span>
                            <span
                              className={
                                (qty[it.variant.id] ?? 1) >= 100 ? "n n3" : "n"
                              }
                            >
                              {qty[it.variant.id] ?? 1}
                            </span>
                          </span>
                        </div>
                        <span
                          className={`wanted-bar${joinL ? " join-l" : ""}${joinR ? " join-r" : ""}`}
                          style={{ background: colors.get(k) }}
                        />
                        {byRarity && !joinL && (
                          <span
                            className="wanted-rarity-tag"
                            style={{ borderBottomColor: colors.get(k) }}
                          >
                            {it.variant.rarity}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </Fragment>
            ))}
            <p>{WANTED_FOOTER}</p>
          </div>
        ))}
        <div className="wanted-shot-bar">
          <span>
            請截取這個畫面
            {groups.length > 1 ? `（共 ${groups.length} 張，請往下捲動）` : ""}
          </span>
          <span className="wanted-shot-btns">
            <button type="button" onClick={() => setStep("qty")}>
              返回
            </button>
            <button type="button" onClick={onClose}>
              關閉
            </button>
          </span>
        </div>
      </div>
    );
  }

  return (
    <div
      className="wanted-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="收卡圖"
    >
      <div className="wanted-panel">
        <div className="wanted-head">
          <h2>
            {step === "pick"
              ? "選擇要收的卡"
              : step === "qty"
                ? "確認張數與排序"
                : "收卡圖"}
            {
              <span className="muted small">
                （已選 {chosen.length}
                {groups.length > 1 ? `，分成 ${groups.length} 張圖` : ""}）
              </span>
            }
          </h2>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="關閉"
          >
            ✕
          </button>
        </div>

        {step === "pick" && (
          <>
            <div className="wanted-scope" role="group" aria-label="選卡範圍">
              {(Object.keys(SCOPE_LABELS) as Scope[]).map((sc) => (
                <button
                  key={sc}
                  type="button"
                  className={scope === sc ? "on" : ""}
                  aria-pressed={scope === sc}
                  onClick={() => setScope(sc)}
                >
                  {SCOPE_LABELS[sc]}（{scopeCount(sc)}）
                </button>
              ))}
            </div>
            {items.length > 0 && shown.length === 0 && (
              <p className="muted">這個範圍沒有想要的卡。</p>
            )}
            {items.length === 0 ? (
              <p className="muted">
                還沒有想要的卡。請先在卡片右上角點愛心標記。
              </p>
            ) : (
              <ul className="wanted-pick">
                {shown.map((it) => {
                  const on = selected.includes(it.variant.id);
                  return (
                    <li key={it.variant.id}>
                      <button
                        type="button"
                        className={`wanted-pick-btn${on ? " on" : ""}`}
                        aria-pressed={on}
                        onClick={() => toggle(it.variant.id)}
                      >
                        <CardImage
                          card={it.card}
                          variant={it.imageV}
                          show={showImages}
                          size="tile"
                        />
                        <span className="wanted-check" aria-hidden="true">
                          {on ? "✓" : ""}
                        </span>
                        <span className="wanted-cap">
                          {it.card.number} {it.variant.label}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="wanted-actions">
              <button
                type="button"
                onClick={() => {
                  const ids = shown.map((it) => it.variant.id);
                  setSelected((s) =>
                    allShownOn
                      ? s.filter((id) => !ids.includes(id))
                      : [...new Set([...s, ...ids])],
                  );
                }}
                disabled={!shown.length}
              >
                {allShownOn ? "全部取消" : "全選"}
              </button>
              <button
                type="button"
                className="primary"
                disabled={!chosen.length}
                onClick={() => setStep("qty")}
              >
                下一步
              </button>
            </div>
          </>
        )}

        {step === "qty" && (
          <>
            <label className="wanted-sort">
              排序
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as SortKey)}
              >
                {(Object.keys(SORT_LABELS) as SortKey[]).map((k) => (
                  <option key={k} value={k}>
                    {SORT_LABELS[k]}
                  </option>
                ))}
              </select>
            </label>
            <ul className="wanted-qty">
              {chosen.map((it) => {
                const n = qty[it.variant.id] ?? 1;
                return (
                  <li
                    key={it.variant.id}
                    style={{
                      borderLeft: `6px solid ${colors.get(barKey(it, sort))}`,
                    }}
                  >
                    <CardImage
                      card={it.card}
                      variant={it.imageV}
                      show={showImages}
                      size="thumb"
                    />
                    <span className="wanted-qty-name">
                      {it.card.number}{" "}
                      <span className="muted small">
                        {it.series !== it.card.number.split("-")[0]
                          ? `（${it.series}）`
                          : ""}
                      </span>
                      <br />
                      <span className="muted small">
                        {it.card.name.ja} {it.variant.label}
                      </span>
                    </span>
                    <span className="wanted-stepper">
                      <button
                        type="button"
                        aria-label="減少"
                        onClick={() => setN(it.variant.id, n - 1)}
                        disabled={n <= 1}
                      >
                        −
                      </button>
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={3}
                        value={draft[it.variant.id] ?? String(n)}
                        aria-label={`${it.card.number} 張數`}
                        onChange={(e) => {
                          const t = e.target.value
                            .replace(/\D/g, "")
                            .slice(0, 3);
                          setDraft((d) => ({ ...d, [it.variant.id]: t }));
                          if (Number(t) >= 1) setN(it.variant.id, Number(t));
                        }}
                        onBlur={() =>
                          setDraft((d) => {
                            const { [it.variant.id]: _, ...rest } = d;
                            return rest;
                          })
                        }
                      />
                      <button
                        type="button"
                        aria-label="增加"
                        onClick={() => setN(it.variant.id, n + 1)}
                        disabled={n >= MAX_QTY}
                      >
                        ＋
                      </button>
                    </span>
                  </li>
                );
              })}
            </ul>
            <div className="wanted-actions">
              <button type="button" onClick={() => setStep("pick")}>
                上一步
              </button>
              <button
                type="button"
                className="primary"
                disabled={!chosen.length}
                onClick={() => setStep("screenshot")}
              >
                產生收卡圖
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
