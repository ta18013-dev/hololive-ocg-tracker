import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, setRow, type RowPatch } from './lib/db';
import { fetchLiveFx } from './lib/refresh';
import { WantedImage } from './components/WantedImage';
import { getToken } from './features/sync/googleAuth';
import { loadState } from './features/sync/sync';
import { loadYuyu, refreshYuyu, YUYU_EVENT, yuyuSummary, type YuyuPrices } from './features/sync/yuyuSheet';
import { loadIndex, loadPrices, loadRefs, loadSet, type RefData } from './lib/data';
import { useSettings } from './lib/settings';
import { entryToTwd, effectiveRate, fmtDate, isStale, ntd, priceModeLabel, shopLabel } from './lib/price';
import { exportCsv, exportJson, importJson } from './lib/exportImport';
import type { Card, CardSet, CollectionRow, DataIndex, PriceEntry, PriceFile, Variant } from './lib/types';
import { activeCount, emptyFilter, matchCard, type FilterState } from './lib/shared/filter';
import { defaultTarget, displayVariant, imageVariant, missingCount } from './lib/shared/rarity';
import { orderCards } from './lib/shared/order';
import { latestBooster } from './lib/shared/products';
import { CardTile } from './components/CardTile';
import { DetailPanel } from './components/DetailPanel';
import { FilterPanel } from './components/FilterPanel';
import { SettingsPanel } from './components/SettingsPanel';

// 鏡頭讀卡：進入掃描畫面才載入（掃描規劃 7.2）
const ScanPage = lazy(() => import('./features/scan/ScanPage'));

const EMPTY: CollectionRow[] = [];
const PAGE = 120;

export function App() {
  const [index, setIndex] = useState<DataIndex | null>(null);
  const [refs, setRefs] = useState<RefData | null>(null);
  const [sets, setSets] = useState<CardSet[]>([]);
  const [priceFile, setPriceFile] = useState<PriceFile | null>(null);
  const [priceFromCache, setPriceFromCache] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [settings, updateSettings] = useSettings();
  const [showSettings, setShowSettings] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [filter, setFilter] = useState<FilterState>(() => emptyFilter(settings.searchTextDefault));
  const [detail, setDetail] = useState<Card | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [scanning, setScanning] = useState(false);
  const [showWanted, setShowWanted] = useState(false);
  /** 按鈕即時取得的匯率（與價格檔的匯率取較新者） */
  const [liveFx, setLiveFx] = useState<PriceFile['fx'] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => {
    db.kv.get('fx:live').then((r) => r && setLiveFx(r.value as PriceFile['fx']));
  }, []);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    Promise.all([loadIndex(), loadRefs()])
      .then(([i, r]) => {
        setIndex(i);
        setRefs(r);
      })
      .catch((e) => setError(`讀不到資料：${e.message}`));
  }, []);

  useEffect(() => {
    const game = index?.games[0];
    if (!game) return;
    Promise.all(game.sets.map((s) => loadSet(s.file)))
      .then(setSets)
      .catch((e) => setError(`讀取卡表失敗：${e.message}`));
    loadPrices(game.id).then(({ file, fromCache }) => {
      setPriceFile(file);
      setPriceFromCache(fromCache);
    });
  }, [index]);

  const rowList = useLiveQuery(() => db.collection.toArray(), [], EMPTY);
  const rows = useMemo(() => new Map(rowList.map((r) => [r.variantId, r])), [rowList]);
  const fx = liveFx && (!priceFile || liveFx.fetchedAt > priceFile.fx.fetchedAt) ? liveFx : priceFile?.fx;
  const rate = effectiveRate(settings, fx?.JPYTWD);

  /** 單一按鈕：匯率（open.er-api.com）＋從同步用 Google Sheet 讀回遊々亭價格（規劃 16） */
  const refreshPrices = async () => {
    if (refreshing) return;
    setRefreshing(true);
    const msgs: string[] = [];
    const sheetLinked = !!(await loadState()).sheetId;
    // 先取得 Google 權杖：必須在按鈕事件中盡早呼叫，登入視窗才不會被瀏覽器擋住
    const token = sheetLinked ? getToken().catch((e: Error) => e) : null;
    try {
      const f = await fetchLiveFx();
      await db.kv.put({ key: 'fx:live', value: f });
      setLiveFx(f);
      msgs.push(`匯率已更新：1 JPY = ${f.JPYTWD} TWD`);
    } catch (e) {
      msgs.push(`匯率更新失敗：${(e as Error).message}`);
    }
    if (!token) {
      msgs.push('遊々亭價格：請先到設定頁連結 Google Sheet（與 Google Sheet 同步）');
    } else {
      setToast([...msgs, '讀取 Google Sheet 的遊々亭價格…'].join('；'));
      try {
        const t = await token;
        if (t instanceof Error) throw t;
        const r = await refreshYuyu(allCards, [...new Set(allCards.flatMap((c) => c.variants.flatMap((v) => v.products)))]);
        if (r) msgs.push(yuyuSummary(r));
      } catch (e) {
        msgs.push(`遊々亭價格讀取失敗：${(e as Error).message}`);
      }
    }
    setToast(msgs.join('；'));
    setRefreshing(false);
  };

  // 遊々亭價格（Google Sheet 讀回，存在裝置上）；同步完成或按鈕更新後重新載入
  const [yuyu, setYuyu] = useState<YuyuPrices | null>(null);
  useEffect(() => {
    const load = () => loadYuyu().then(setYuyu);
    load();
    window.addEventListener(YUYU_EVENT, load);
    return () => window.removeEventListener(YUYU_EVENT, load);
  }, []);

  // 有 Google Sheet 讀回的遊々亭價格時，以它取代網站價格檔中的遊々亭價格；其他來源（牌塔）照舊
  const prices = useMemo(() => {
    const base = priceFile?.prices ?? {};
    if (!yuyu) return base;
    const out: Record<string, PriceEntry[]> = {};
    for (const [id, list] of Object.entries(base)) {
      const rest = list.filter((e) => e.shop !== 'yuyu-tei');
      if (rest.length) out[id] = rest;
    }
    for (const [id, list] of Object.entries(yuyu.prices)) out[id] = [...list, ...(out[id] ?? [])];
    return out;
  }, [priceFile, yuyu]);
  const allCards = useMemo(() => sets.flatMap((s) => s.cards), [sets]);

  const targetOf = useCallback(
    (v: Variant) => rows.get(v.id)?.target ?? (refs ? defaultTarget(refs.targets, v.rarity, settings.targetOverrides) : 1),
    [rows, refs, settings.targetOverrides]
  );

  // 篩選＋每張卡的顯示版本（勾選的稀有度、收錄商品會限制顯示版本）
  const visible = useMemo(() => {
    if (!refs) return [];
    // 稀有度、收錄商品、只看缺卡、只看想要都以「版本」判斷（AND），再從符合的版本中取顯示版本（規劃 14.2）
    const keep = (v: Variant) =>
      (!filter.rarities.length || filter.rarities.includes(v.rarity)) &&
      (!filter.products.length || v.products.some((p) => filter.products.includes(p))) &&
      (!filter.onlyMissing || missingCount(targetOf(v), rows.get(v.id)?.owned ?? 0) > 0) &&
      (!filter.onlyWish || !!rows.get(v.id)?.wish);
    const out: { card: Card; variant: Variant }[] = [];
    for (const card of allCards) {
      if (!matchCard(card, filter, refs.talents)) continue;
      const variant = displayVariant(card, refs.rarity, keep);
      if (!variant) continue;
      out.push({ card, variant });
    }
    return orderCards(out, refs.products, filter.products);
  }, [allCards, filter, refs, rows, targetOf]);

  // 剛開啟時預設：最新的ブースターパック＋只看想要＋只看缺卡（只套用一次；「清除全部」後顯示全部，規劃 14.2）
  const defaulted = useRef(false);
  useEffect(() => {
    if (defaulted.current || !refs || sets.length === 0) return;
    defaulted.current = true;
    const used = new Set(allCards.flatMap((c) => c.variants.flatMap((v) => v.products)));
    const latest = latestBooster(refs.products, used);
    setFilter((f) => ({ ...f, onlyWish: true, onlyMissing: true, ...(latest && !f.products.length ? { products: [latest] } : {}) }));
  }, [refs, sets, allCards]);

  useEffect(() => setLimit(PAGE), [filter]);

  // 統計：以每張卡「顯示版本」（不套篩選）的持有數是否達目標為準（規劃 10.6）
  const stats = useMemo(() => {
    let done = 0, ownedTotal = 0, missingTotal = 0, valueTwd = 0;
    if (!refs) return { done, total: 0, ownedTotal, missingTotal, valueTwd };
    for (const card of allCards) {
      const dv = displayVariant(card, refs.rarity);
      if (dv) {
        const m = missingCount(targetOf(dv), rows.get(dv.id)?.owned ?? 0);
        if (m === 0) done++;
        missingTotal += m;
      }
      for (const v of card.variants) {
        const owned = rows.get(v.id)?.owned ?? 0;
        if (!owned) continue;
        ownedTotal += owned;
        const entries = prices[v.id] ?? [];
        const live = entries.filter((e) => e.inStock);
        const twd = (live.length ? live : entries).map((e) => entryToTwd(e, rate)).filter((n): n is number => n != null);
        if (twd.length) valueTwd += owned * Math.min(...twd);
      }
    }
    return { done, total: allCards.length, ownedTotal, missingTotal, valueTwd };
  }, [allCards, refs, rows, prices, rate, targetOf]);

  const onOwned = useCallback((variantId: string, n: number) => setRow(variantId, { owned: n }), []);
  const onChange = useCallback((variantId: string, patch: RowPatch) => setRow(variantId, patch), []);
  const onWish = useCallback((variantId: string, wish: boolean) => setRow(variantId, { wish }), []);
  const closeDetail = useCallback(() => setDetail(null), []);

  const infoOf = (variantId: string) => {
    for (const card of allCards) {
      const v = card.variants.find((x) => x.id === variantId);
      if (v) return { number: card.number, name: card.name.ja, label: v.label, target: refs ? defaultTarget(refs.targets, v.rarity, settings.targetOverrides) : 1 };
    }
    return { number: '', name: '', label: '', target: 1 };
  };

  async function onImport(file: File | undefined) {
    if (!file) return;
    try {
      setToast(`已匯入並合併 ${await importJson(file)} 筆收藏資料`);
    } catch (e) {
      setToast(`匯入失敗：${(e as Error).message}`);
    }
    if (fileRef.current) fileRef.current.value = '';
  }

  const isSample = sets.some((s) => s._sample);
  const nActive = activeCount(filter);

  return (
    <div className="app">
      <header className="topbar">
        <div className="title">
          <h1>hololive OCG 收藏紀錄</h1>
          <div className="actions">
            <button type="button" className="scan-btn" onClick={() => setScanning(true)} disabled={!refs || allCards.length === 0}>
              📷 掃描
            </button>
            <button type="button" onClick={() => setShowWanted(true)} disabled={!refs || allCards.length === 0}>
              🖼 收卡圖
            </button>
            <button type="button" onClick={() => setShowSettings((v) => !v)} aria-expanded={showSettings}>
              設定
            </button>
            <button type="button" onClick={() => exportJson()}>匯出備份</button>
            <button type="button" onClick={() => exportCsv(infoOf)}>匯出 CSV</button>
            <button type="button" onClick={() => fileRef.current?.click()}>匯入</button>
            <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => onImport(e.target.files?.[0])} />
          </div>
        </div>
        <dl className="stats">
          <div>
            <dt>已達目標</dt>
            <dd>
              {stats.done}
              <small> / {stats.total}</small>
            </dd>
          </div>
          <div>
            <dt>持有總數</dt>
            <dd>{stats.ownedTotal}</dd>
          </div>
          <div>
            <dt>還缺張數</dt>
            <dd>{stats.missingTotal}</dd>
          </div>
          <div>
            <dt>估值（各版本最低價）</dt>
            <dd>{rate || stats.valueTwd ? ntd(stats.valueTwd) : '—'}</dd>
          </div>
        </dl>
        {priceFile && (
          <ul className="sources" aria-label="價格來源狀態">
            {yuyu && (
              <li className={`chip ${yuyu.series.some((x) => !x.ok) ? 'partial' : 'ok'}${isStale(yuyu.readAt, settings.staleDays) ? ' stale' : ''}`}>
                遊々亭：最後讀取 {fmtDate(yuyu.readAt)}（經 Google Sheet，{Object.keys(yuyu.prices).length} 個版本）
              </li>
            )}
            {Object.entries(priceFile.sources).filter(([id]) => !(yuyu && id === 'yuyu-tei')).map(([id, s]) => {
              const stale = s.lastSuccessAt ? isStale(s.lastSuccessAt, settings.staleDays) : true;
              return (
                <li key={id} className={`chip ${s.status}${stale ? ' stale' : ''}`}>
                  {shopLabel[id] ?? id}：{s.lastSuccessAt ? `最後更新 ${fmtDate(s.lastSuccessAt)}` : '尚未成功更新'}
                  {s.status === 'failed' && '（最近一次抓取失敗，顯示舊資料）'}
                  {s.status === 'manual' && '（手動維護）'}
                  {stale && s.status !== 'failed' && '（可能過期）'}
                </li>
              );
            })}
            <li className="chip">
              價格：{priceModeLabel(settings)}｜1 JPY = {rate ?? '—'} TWD
              {settings.fxMode === 'manual' ? '（手動）' : fx ? `（${fx.source}，${fmtDate(fx.fetchedAt)}）` : ''}
            </li>
            <li>
              <button type="button" className="refresh-btn" onClick={refreshPrices} disabled={refreshing} aria-busy={refreshing}>
                {refreshing ? '更新中…' : '🔄 更新價格與匯率'}
              </button>
            </li>
          </ul>
        )}
        {priceFromCache && <p className="notice">目前離線，顯示的是上次載入的價格。</p>}
        {isSample && <p className="notice">目前是示範資料（SAMPLE-xxx，非真實卡片）。執行 npm run fetch-official 等指令建立真實卡表後即會取代。</p>}
        {toast && (
          <p className="notice" role="status" onClick={() => setToast(null)}>
            {toast}
          </p>
        )}
      </header>

      {showSettings && refs && <SettingsPanel settings={settings} update={updateSettings} snapshotRate={fx?.JPYTWD} refs={refs} cards={allCards} />}

      <div className="layout">
        {refs && (
          <FilterPanel
            refs={refs}
            cards={allCards}
            filter={filter}
            setFilter={setFilter}
            resultCount={visible.length}
            searchTextDefault={settings.searchTextDefault}
            open={filterOpen}
            onClose={() => setFilterOpen(false)}
          />
        )}
        <main>
          <div className="toolbar">
            <button type="button" className="filter-toggle" onClick={() => setFilterOpen(true)}>
              篩選{nActive > 0 && <span className="badge">{nActive}</span>}
            </button>
            <input
              type="search"
              className="quick-search"
              placeholder="搜尋卡號、卡名、藝人"
              value={filter.keyword}
              onChange={(e) => setFilter({ ...filter, keyword: e.target.value })}
              aria-label="快速搜尋"
            />
            <span className="muted count">{visible.length} 張</span>
          </div>
          {error && <p className="notice error">{error}</p>}
          {!error && !refs && <p className="muted">載入卡表中…</p>}
          {refs && visible.length === 0 && sets.length > 0 && <p className="muted">沒有符合條件的卡片。清除篩選看看。</p>}
          <div className="grid">
            {visible.slice(0, limit).map(({ card, variant }) => (
              <CardTile
                key={card.number}
                card={card}
                variant={variant}
                imageV={imageVariant(card, variant, refs!.rarity)}
                owned={rows.get(variant.id)?.owned ?? 0}
                wish={!!rows.get(variant.id)?.wish}
                target={targetOf(variant)}
                yuyu={prices[variant.id]?.find((e) => e.shop === 'yuyu-tei')}
                settings={settings}
                rate={rate}
                onOwned={onOwned}
                onWish={onWish}
                onOpen={setDetail}
              />
            ))}
          </div>
          {visible.length > limit && (
            <button type="button" className="more-btn" onClick={() => setLimit((n) => n + PAGE)}>
              顯示更多（還有 {visible.length - limit} 張）
            </button>
          )}
          <p className="footnote muted">非官方粉絲工具，僅供個人使用｜卡圖與卡名 © COVER</p>
        </main>
      </div>

      {detail && refs && (
        <DetailPanel card={detail} refs={refs} rows={rows} prices={prices} settings={settings} rate={rate} onChange={onChange} onClose={closeDetail} />
      )}
      {filterOpen && <div className="sheet-backdrop" onClick={() => setFilterOpen(false)} />}
      {showWanted && refs && (
        <WantedImage cards={allCards} rows={rows} order={refs.rarity} products={refs.products} showImages={settings.showImages} targetOf={targetOf} onClose={() => setShowWanted(false)} />
      )}
      {scanning && refs && (
        <Suspense fallback={<div className="scan"><p className="scan-loading">載入掃描功能中…</p></div>}>
          <ScanPage cards={allCards} refs={refs} rows={rows} settings={settings} onClose={() => setScanning(false)} />
        </Suspense>
      )}
    </div>
  );
}
