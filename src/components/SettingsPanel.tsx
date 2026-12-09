import type { RefData } from '../lib/data';
import type { Card, Settings } from '../lib/types';
import { SyncPanel } from '../features/sync/SyncPanel';
import { defaultTarget } from '../lib/shared/rarity';

interface Props {
  settings: Settings;
  update: (p: Partial<Settings>) => void;
  snapshotRate: number | undefined;
  refs: RefData;
  cards: Card[];
}

export function SettingsPanel({ settings, update, snapshotRate, refs, cards }: Props) {
  const rarities = [...new Set([...Object.values(refs.rarity.tables).flatMap((t) => t.flat()), ...refs.rarity.untiered])];
  return (
    <section className="panel" aria-label="設定">
      <SyncPanel cards={cards} />
      <label>
        價格顯示方式
        <select value={settings.priceMode} onChange={(e) => update({ priceMode: e.target.value as Settings['priceMode'] })}>
          <option value="jpy">日幣價</option>
          <option value="divided">日幣 ÷ N</option>
          <option value="twd">台幣（依匯率換算）</option>
        </select>
      </label>
      <label>
        N（日幣 ÷ N）
        <select value={settings.divisor} onChange={(e) => update({ divisor: Number(e.target.value) as Settings['divisor'] })}>
          {[4, 5, 6, 7].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <label>
        匯率來源
        <select value={settings.fxMode} onChange={(e) => update({ fxMode: e.target.value as Settings['fxMode'] })}>
          <option value="snapshot">價格檔記錄的匯率{snapshotRate ? `（${snapshotRate}）` : ''}</option>
          <option value="manual">手動輸入</option>
        </select>
      </label>
      {settings.fxMode === 'manual' && (
        <label>
          1 日幣 = ? 台幣
          <input type="number" step="0.0001" min="0" value={settings.manualRate} onChange={(e) => update({ manualRate: Number(e.target.value) })} />
        </label>
      )}
      <label>
        幾天沒更新就標示過期
        <input type="number" min="1" max="365" value={settings.staleDays} onChange={(e) => update({ staleDays: Math.max(1, Number(e.target.value) || 14) })} />
      </label>
      <label className="check">
        <input type="checkbox" checked={settings.searchTextDefault} onChange={(e) => update({ searchTextDefault: e.target.checked })} />
        「同時搜尋卡片敘述」預設開啟
      </label>
      <label className="check">
        <input type="checkbox" checked={settings.showImages} onChange={(e) => update({ showImages: e.target.checked })} />
        顯示卡圖（官方圖片網址）
      </label>
      <label className="check">
        <input type="checkbox" checked={settings.scanTorchDefault} onChange={(e) => update({ scanTorchDefault: e.target.checked })} />
        鏡頭讀卡：開啟時打開補光燈（帶卡套容易反光，建議關閉）
      </label>
      <label className="check">
        <input type="checkbox" checked={settings.scanDiagnostics} onChange={(e) => update({ scanDiagnostics: e.target.checked })} />
        鏡頭讀卡：顯示掃描診斷資訊
      </label>
      <fieldset className="targets">
        <legend>預設目標數量（依稀有度；個別版本可在詳細面板覆寫）</legend>
        {rarities.map((r) => (
          <label key={r}>
            {r}
            <input
              type="number"
              min="0"
              max="99"
              inputMode="numeric"
              value={defaultTarget(refs.targets, r, settings.targetOverrides)}
              onChange={(e) => {
                const n = Math.max(0, Math.floor(Number(e.target.value) || 0));
                const base = defaultTarget(refs.targets, r);
                const next = { ...settings.targetOverrides };
                if (n === base) delete next[r];
                else next[r] = n;
                update({ targetOverrides: next });
              }}
            />
          </label>
        ))}
        <button type="button" onClick={() => update({ targetOverrides: {} })} disabled={Object.keys(settings.targetOverrides).length === 0}>
          全部改回預設
        </button>
      </fieldset>
    </section>
  );
}
