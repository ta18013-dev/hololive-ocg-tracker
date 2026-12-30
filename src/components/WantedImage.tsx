// 收卡圖（規劃 17）：從想要的卡片中選取 → 填張數、選排序 → 輸出成圖片（PNG）
// v0.9.1：一張圖固定橫 6 張、最多直 9 列（54 張），超過時分成多張；卡圖右下角「系列編號」與「張數」兩個黑底方框；
// 卡圖下方以色條標示系列（同系列同色）；可依系列編號或稀有度的順序／倒序排列。
import { useEffect, useMemo, useState } from "react";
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
export const WANTED_RARITY_ORDER = ["C", "U", "S", "R", "RR", "SR", "HR", "UR", "SEC"];
export const WANTED_CHEER_ORDER = ["SY", "HR"];
export const WANTED_GROUP_LABELS = ["主推卡", "一般卡片", "應援", "P"];
export function wantedGroup(it: { card: Card; variant: Variant }): number {
  if (it.variant.rarity === "P") return 3;
  if (it.card.type === "oshi") return 0;
  if (it.card.type === "cheer") return 2;
  return 1;
}
export function wantedRarityRank(rarity: string, type?: string): number {
  const steps =
    type === "oshi" ? WANTED_OSHI_ORDER : type === "cheer" ? WANTED_CHEER_ORDER : WANTED_RARITY_ORDER;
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
      ? sign * bySeries(a, b) || byNumber(a, b)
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

/** 色條分段（純函式，可測試）：同一列中相鄰且同系列的卡連成一條 */
export function barRuns(series: string[]): { start: number; end: number; series: string }[] {
  const runs: { start: number; end: number; series: string }[] = [];
  series.forEach((s, i) => {
    const last = runs[runs.length - 1];
    if (last && last.series === s && last.end === i - 1) last.end = i;
    else runs.push({ start: i, end: i, series: s });
  });
  return runs;
}

/** 排成列（純函式，可測試）：每列最多 6 張；依稀有度排序時，主推卡／一般卡片／應援／P 各自從新的一列開始 */
export function toRows(items: Item[], key: SortKey): Item[][] {
  const blocks: Item[][] = [];
  for (const it of items) {
    const last = blocks[blocks.length - 1];
    if (last && (key.startsWith("series") || wantedGroup(last[0]) === wantedGroup(it))) last.push(it);
    else blocks.push([it]);
  }
  const rows: Item[][] = [];
  for (const b of blocks) for (let i = 0; i < b.length; i += COLS) rows.push(b.slice(i, i + COLS));
  return rows;
}

/** 分成多張圖（每張最多 9 列） */
export function pages<T>(rows: T[][]): T[][][] {
  const out: T[][][] = [];
  for (let i = 0; i < rows.length; i += MAX_ROWS) out.push(rows.slice(i, i + MAX_ROWS));
  return out.length ? out : [[]];
}

/** 版面（寬 1440 px，固定 6 欄）：純函式，可測試。rowLens＝每列張數；不滿 6 張的列置中 */
export function layout(rowLens: number[]) {
  const W = 1440;
  const pad = 40;
  const gap = 20;
  const titleH = 140;
  const footerH = 110;
  const barGap = 8;
  const barH = 10;
  const cw = Math.floor((W - pad * 2 - gap * (COLS - 1)) / COLS);
  const ch = Math.round((cw * 88) / 63);
  const cellH = ch + barGap + barH;
  const rowsN = Math.max(1, rowLens.length);
  const H = titleH + rowsN * cellH + (rowsN - 1) * gap + footerH;
  const cells = rowLens.flatMap((n, r) => {
    const offset = Math.round(((COLS - n) * (cw + gap)) / 2);
    return Array.from({ length: n }, (_, c) => ({
      x: pad + offset + c * (cw + gap),
      y: titleH + r * (cellH + gap),
      w: cw,
      h: ch,
    }));
  });
  return { W, H, cols: COLS, cw, ch, barGap, barH, titleH, footerH, cells };
}

/** 以允許跨網域讀取的方式載入卡圖；官方伺服器不允許時回傳 null */
function loadCors(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.referrerPolicy = "no-referrer";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    // 與一般顯示用的快取分開（快取中的一般圖片不能用於輸出）
    img.src = url + (url.includes("?") ? "&" : "?") + "cors=1";
  });
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const FONT =
  '"Noto Sans TC", "Noto Sans JP", "PingFang TC", "Microsoft JhengHei", system-ui, sans-serif';

/** 畫出一張收卡圖；任何一張卡圖無法以跨網域方式載入時回傳 null（改用截圖模式） */
async function drawPage(
  rows: Item[][],
  qty: Record<string, number>,
  colors: Map<string, string>,
  pageNo: string,
): Promise<Blob | null> {
  const L = layout(rows.map((r) => r.length));
  const items = rows.flat();
  const imgs = await Promise.all(
    items.map((it) =>
      it.imageV.imageUrl ? loadCors(it.imageV.imageUrl) : Promise.resolve(null),
    ),
  );
  if (items.some((it, i) => it.imageV.imageUrl && !imgs[i])) return null;
  const c = document.createElement("canvas");
  c.width = L.W;
  c.height = L.H;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, L.W, L.H);
  ctx.fillStyle = "#1b1b22";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `700 62px ${FONT}`;
  ctx.fillText(WANTED_TITLE + pageNo, L.W / 2, L.titleH / 2 + 4);
  items.forEach((it, i) => {
    const { x, y, w, h } = L.cells[i];
    ctx.save();
    roundRect(ctx, x, y, w, h, Math.round(w * 0.045));
    ctx.clip();
    const img = imgs[i];
    if (img) ctx.drawImage(img, x, y, w, h);
    else {
      ctx.fillStyle = "#d9d9e0";
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = "#555";
      ctx.font = `600 ${Math.round(w * 0.11)}px ${FONT}`;
      ctx.fillText(it.card.number, x + w / 2, y + h / 2);
    }
    ctx.restore();
    // 右下角：［系列編號］［張數］兩個黑底方框
    const bh = Math.round(w * 0.2);
    const m = Math.round(w * 0.035);
    const sp = Math.round(w * 0.025);
    const n = String(qty[it.variant.id] ?? 1);
    ctx.font = `700 ${Math.round(bh * 0.68)}px ${FONT}`;
    const qw = Math.max(bh, Math.round(ctx.measureText(n).width + bh * 0.5));
    const qx = x + w - m - qw;
    const by = y + h - m - bh;
    ctx.font = `700 ${Math.round(bh * 0.5)}px ${FONT}`;
    const sw = Math.min(
      w - 2 * m - qw - sp,
      Math.round(ctx.measureText(it.series).width + bh * 0.45),
    );
    const sx = qx - sp - sw;
    ctx.fillStyle = "rgba(0,0,0,0.88)";
    roundRect(ctx, sx, by, sw, bh, Math.round(bh * 0.18));
    ctx.fill();
    roundRect(ctx, qx, by, qw, bh, Math.round(bh * 0.18));
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.fillText(it.series, sx + sw / 2, by + bh / 2 + 1, sw - 6);
    ctx.font = `700 ${Math.round(bh * 0.68)}px ${FONT}`;
    ctx.fillText(n, qx + qw / 2, by + bh / 2 + 1);
  });
  // 卡圖下方：系列色條（同一列相鄰的同系列卡連成一條）
  let base = 0;
  for (const row of rows) {
    for (const run of barRuns(row.map((it) => it.series))) {
    const a = L.cells[base + run.start];
    const b = L.cells[base + run.end];
    ctx.fillStyle = colors.get(run.series) ?? "#888";
    roundRect(
      ctx,
      a.x,
      a.y + a.h + L.barGap,
      b.x + b.w - a.x,
      L.barH,
      L.barH / 2,
    );
    ctx.fill();
    }
    base += row.length;
  }
  ctx.fillStyle = "#1b1b22";
  ctx.font = `600 40px ${FONT}`;
  ctx.fillText(WANTED_FOOTER, L.W / 2, L.H - L.footerH / 2);
  try {
    return await new Promise<Blob | null>((resolve) =>
      c.toBlob(resolve, "image/png"),
    );
  } catch {
    return null; // 畫布被視為不安全（不允許跨網域讀取）
  }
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

type Step = "pick" | "qty" | "preview" | "screenshot";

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
  const [sort, setSort] = useState<SortKey>("series-asc");
  const [scope, setScope] = useState<Scope>("missing");
  const [busy, setBusy] = useState(false);
  const [pngs, setPngs] = useState<{ blob: Blob; url: string; name: string }[]>(
    [],
  );

  // 上次的選取、張數與排序（存在裝置上）
  useEffect(() => {
    db.kv.get(STORE_KEY).then((r) => {
      const v = r?.value as
        | {
            selected?: string[];
            qty?: Record<string, number>;
            sort?: SortKey;
            scope?: Scope;
          }
        | undefined;
      if (v?.selected)
        setSelected(
          v.selected.filter((id) => items.some((it) => it.variant.id === id)),
        );
      if (v?.qty) setQty(v.qty);
      if (v?.sort && v.sort in SORT_LABELS) setSort(v.sort);
      if (v?.scope && v.scope in SCOPE_LABELS) setScope(v.scope);
    });
  }, [items]);
  const save = () =>
    db.kv.put({ key: STORE_KEY, value: { selected, qty, sort, scope } });
  useEffect(
    () => () => {
      for (const p of pngs) URL.revokeObjectURL(p.url);
    },
    [pngs],
  );

  // 依選卡範圍顯示的候選；只有範圍內且已勾選的卡會放進收卡圖
  const shown = useMemo(
    () =>
      items.filter((it) =>
        inScope(scope, targetOf(it.variant), rows.get(it.variant.id)?.owned ?? 0),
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
        shown.filter((it) => selected.includes(it.variant.id)),
        sort,
        order,
      ),
    [shown, selected, sort, order],
  );
  const colors = useMemo(() => seriesColors(chosen), [chosen]);
  const groups = pages(toRows(chosen, sort));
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
      [id]: Math.min(99, Math.max(1, Math.round(n) || 1)),
    }));

  const day = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const generate = async () => {
    setBusy(true);
    await save();
    const out: { blob: Blob; url: string; name: string }[] = [];
    for (let i = 0; i < groups.length; i++) {
      const blob = await drawPage(groups[i], qty, colors, pageNo(i));
      if (!blob) {
        setBusy(false);
        setStep("screenshot");
        return;
      }
      out.push({
        blob,
        url: URL.createObjectURL(blob),
        name:
          groups.length > 1
            ? `wanted-${day}-${i + 1}.png`
            : `wanted-${day}.png`,
      });
    }
    setBusy(false);
    setPngs(out);
    setStep("preview");
  };

  const download = () => {
    pngs.forEach((p, i) =>
      setTimeout(() => {
        const a = document.createElement("a");
        a.href = p.url;
        a.download = p.name;
        a.click();
      }, i * 400),
    );
  };
  const files = pngs.map(
    (p) => new File([p.blob], p.name, { type: "image/png" }),
  );
  const canShare =
    files.length > 0 &&
    typeof navigator.canShare === "function" &&
    navigator.canShare({ files });
  const share = async () => {
    try {
      await navigator.share({ files, title: WANTED_TITLE });
    } catch {
      /* 使用者取消分享 */
    }
  };

  if (step === "screenshot") {
    return (
      <div
        className="wanted-shot"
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
            {g.map((row, ri) => (
              <div key={ri} className="wanted-shot-row">
                {row.map((it, i) => {
                  const joinL = row[i - 1]?.series === it.series;
                  const joinR = row[i + 1]?.series === it.series;
                  return (
                    <div key={it.variant.id} className="wanted-cell">
                      <div className="wanted-cell-img">
                        <CardImage card={it.card} variant={it.imageV} show size="tile" />
                        <span className="wanted-badges">
                          <span>{it.series}</span>
                          <span className="n">{qty[it.variant.id] ?? 1}</span>
                        </span>
                      </div>
                      <span
                        className={`wanted-bar${joinL ? " join-l" : ""}${joinR ? " join-r" : ""}`}
                        style={{ background: colors.get(it.series) }}
                      />
                    </div>
                  );
                })}
              </div>
            ))}
            <p>{WANTED_FOOTER}</p>
          </div>
        ))}
        <div className="wanted-shot-bar">
          <span>
            官方卡圖不允許直接輸出成檔案，請截取這個畫面
            {groups.length > 1 ? `（共 ${groups.length} 張）` : ""}
          </span>
          <button type="button" onClick={() => setStep("qty")}>
            返回
          </button>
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
            {step !== "preview" && (
              <span className="muted small">
                （已選 {chosen.length}
                {groups.length > 1 ? `，分成 ${groups.length} 張圖` : ""}
                ）
              </span>
            )}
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
                    style={{ borderLeft: `6px solid ${colors.get(it.series)}` }}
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
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={99}
                        value={n}
                        aria-label={`${it.card.number} 張數`}
                        onChange={(e) =>
                          setN(it.variant.id, Number(e.target.value))
                        }
                      />
                      <button
                        type="button"
                        aria-label="增加"
                        onClick={() => setN(it.variant.id, n + 1)}
                        disabled={n >= 99}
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
                disabled={busy || !chosen.length}
                onClick={generate}
              >
                {busy ? "產生中…" : "產生圖片"}
              </button>
            </div>
          </>
        )}

        {step === "preview" && pngs.length > 0 && (
          <>
            <div className="wanted-previews">
              {pngs.map((p) => (
                <img
                  key={p.url}
                  className="wanted-preview"
                  src={p.url}
                  alt={WANTED_TITLE}
                />
              ))}
            </div>
            <div className="wanted-actions">
              <button type="button" onClick={() => setStep("qty")}>
                上一步
              </button>
              {canShare && (
                <button type="button" onClick={share}>
                  分享
                </button>
              )}
              <button type="button" className="primary" onClick={download}>
                下載{pngs.length > 1 ? `（${pngs.length} 張）` : ""}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
