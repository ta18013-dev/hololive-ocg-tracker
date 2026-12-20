// 設定頁的「Google Sheet 同步」區塊（規劃 13）
import { useEffect, useMemo, useState } from 'react';
import type { Card } from '../../lib/types';
import { loadGis, signOut } from './googleAuth';
import { defaultChoice, resolve, type Conflict, type Pair } from './merge3';
import { sheetIdFrom, type VariantInfo } from './sheetFormat';
import { createSheet, findSheets, getMeta } from './sheetsApi';
import { refreshYuyu, yuyuSummary } from './yuyuSheet';
import { apply, listBackups, loadState, prepare, restoreBackup, summarize, unlink, type Backup, type Preview, type SyncState } from './sync';

type Step = { kind: 'idle' } | { kind: 'busy'; text: string } | { kind: 'choose' } | { kind: 'review'; preview: Preview };

const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleString('zh-TW', { hour12: false }) : '—');
const pairText = (p: Pair) => `持有 ${p.owned}／目標 ${p.target ?? '預設'}${p.wish ? '／♥' : ''}`;

export function SyncPanel({ cards }: { cards: Card[] }) {
  const info = useMemo(() => {
    const m = new Map<string, VariantInfo>();
    for (const c of cards) for (const v of c.variants) m.set(v.id, { number: c.number, name: c.name.ja, label: v.label, products: v.products });
    return m;
  }, [cards]);
  const [state, setState] = useState<SyncState>({});
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const [paste, setPaste] = useState('');
  const [backups, setBackups] = useState<Backup[]>([]);
  const [choices, setChoices] = useState<Record<string, 'local' | 'remote'>>({});

  useEffect(() => {
    loadState().then(setState);
    listBackups().then(setBackups);
    loadGis().catch(() => undefined); // 先載入，按鈕按下時才能直接跳出登入視窗
  }, []);

  const fail = (e: unknown) => {
    setMsg({ text: (e as Error).message, error: true });
    setStep({ kind: 'idle' });
  };

  async function start(sheetId?: string) {
    setMsg(null);
    try {
      let id = sheetId ?? state.sheetId;
      if (!id) {
        setStep({ kind: 'busy', text: '尋找先前建立的同步用 Sheet…' });
        const found = await findSheets();
        if (!found.length) {
          setStep({ kind: 'choose' });
          return;
        }
        id = found[0].id;
        if (found.length > 1) setMsg({ text: `找到 ${found.length} 份同步用 Sheet，使用最近修改的「${found[0].name}」。` });
      }
      setStep({ kind: 'busy', text: '讀取 Google Sheet…' });
      const preview = await prepare(id, (v) => info.has(v));
      const c: Record<string, 'local' | 'remote'> = {};
      for (const x of preview.result.conflicts) c[x.id] = defaultChoice(x);
      setChoices(c);
      setStep({ kind: 'review', preview });
    } catch (e) {
      fail(e);
    }
  }

  async function create() {
    setMsg(null);
    try {
      setStep({ kind: 'busy', text: '建立新的 Google Sheet…' });
      await start(await createSheet());
    } catch (e) {
      fail(e);
    }
  }

  async function usePasted() {
    const id = sheetIdFrom(paste);
    if (!id) {
      setMsg({ text: '看不懂這個網址，請貼上 Google Sheet 的完整網址（https://docs.google.com/spreadsheets/d/…）', error: true });
      return;
    }
    try {
      setStep({ kind: 'busy', text: '開啟 Google Sheet…' });
      await getMeta(id);
      await start(id);
    } catch (e) {
      fail(e);
    }
  }

  async function confirm(preview: Preview) {
    try {
      setStep({ kind: 'busy', text: '寫入裝置與 Google Sheet…' });
      const merged = resolve(preview.result, (c) => choices[c.id] ?? defaultChoice(c));
      const s = summarize(preview, merged);
      const next = await apply(preview, merged, (id) => info.get(id));
      setState(next);
      setBackups(await listBackups());
      const done = `同步完成：裝置更新 ${s.device.added + s.device.modified + s.device.cleared} 筆，Sheet 更新 ${s.sheet.added + s.sheet.modified + s.sheet.cleared} 筆。`;
      setMsg({ text: done });
      // 順便讀回遊々亭價格（規劃 16）；失敗不影響收藏同步
      setStep({ kind: 'busy', text: '讀取 Google Sheet 的遊々亭價格…' });
      try {
        const codes = [...new Set(cards.flatMap((c) => c.variants.flatMap((v) => v.products)))];
        const r = await refreshYuyu(cards, codes);
        if (r) setMsg({ text: `${done}${yuyuSummary(r)}。` });
      } catch (e) {
        setMsg({ text: `${done}遊々亭價格讀取失敗：${(e as Error).message}` });
      }
      setStep({ kind: 'idle' });
    } catch (e) {
      fail(e);
    }
  }

  async function restore(b: Backup) {
    if (!window.confirm(`以 ${fmt(b.at)}（${b.reason}）的備份取代目前裝置上的收藏？目前內容會先另存一份備份。`)) return;
    await restoreBackup(b);
    setBackups(await listBackups());
    setMsg({ text: '已還原。下次同步時，還原的內容會視為裝置上的修改寫入 Sheet。' });
  }

  async function doUnlink() {
    if (!window.confirm('解除與這份 Google Sheet 的連結？裝置上的收藏與 Sheet 內容都不會刪除。')) return;
    await unlink();
    signOut();
    setState({});
    setMsg({ text: '已解除連結。' });
  }

  const busy = step.kind === 'busy';
  return (
    <fieldset className="sync">
      <legend>Google Sheet 同步</legend>
      <p className="sync-status">
        {state.sheetId ? (
          <>
            已連結：
            <a href={state.url ?? `https://docs.google.com/spreadsheets/d/${state.sheetId}`} target="_blank" rel="noreferrer">
              開啟 Google Sheet
            </a>
            ｜上次同步 {fmt(state.lastSync)}
          </>
        ) : (
          '尚未連結 Google Sheet'
        )}
      </p>
      <div className="sync-actions">
        <button type="button" className="primary" disabled={busy || cards.length === 0} onClick={() => start()}>
          與 Google Sheet 同步
        </button>
        {state.sheetId && (
          <button type="button" disabled={busy} onClick={doUnlink}>
            解除連結
          </button>
        )}
      </div>
      {busy && <p className="sync-busy">{step.text}</p>}
      {msg && <p className={msg.error ? 'sync-msg error' : 'sync-msg'}>{msg.text}</p>}

      {step.kind === 'choose' && (
        <div className="sync-choose">
          <p>還沒有同步用的 Google Sheet。</p>
          <button type="button" className="primary" onClick={create}>
            建立新的 Google Sheet
          </button>
          <label>
            或貼上既有 Sheet 的網址
            <input value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" />
          </label>
          <div className="sync-actions">
            <button type="button" onClick={usePasted} disabled={!paste.trim()}>
              使用這份 Sheet
            </button>
            <button type="button" onClick={() => setStep({ kind: 'idle' })}>
              取消
            </button>
          </div>
        </div>
      )}

      {backups.length > 0 && (
        <details className="sync-backups">
          <summary>裝置上的備份（{backups.length}）</summary>
          <ul>
            {backups.map((b) => (
              <li key={b.at}>
                {fmt(b.at)}｜{b.reason}｜{b.rows.filter((r) => r.owned || r.target !== null || r.wish).length} 筆
                <button type="button" onClick={() => restore(b)}>
                  還原
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {step.kind === 'review' && (
        <Review
          preview={step.preview}
          choices={choices}
          setChoice={(id, v) => setChoices((c) => ({ ...c, [id]: v }))}
          setAll={(v) => setChoices(Object.fromEntries(step.preview.result.conflicts.map((c) => [c.id, v])))}
          info={info}
          onCancel={() => setStep({ kind: 'idle' })}
          onConfirm={() => confirm(step.preview)}
        />
      )}
    </fieldset>
  );
}

function Review(props: {
  preview: Preview;
  choices: Record<string, 'local' | 'remote'>;
  setChoice: (id: string, v: 'local' | 'remote') => void;
  setAll: (v: 'local' | 'remote') => void;
  info: Map<string, VariantInfo>;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { preview, choices, info } = props;
  const merged = resolve(preview.result, (c) => choices[c.id] ?? defaultChoice(c));
  const s = summarize(preview, merged);
  const conflicts = preview.result.conflicts;
  const nothing = s.device.added + s.device.modified + s.device.cleared + s.sheet.added + s.sheet.modified + s.sheet.cleared === 0;
  const name = (c: Conflict) => {
    const i = info.get(c.id);
    return i ? `${i.number} ${i.name} ${i.label}` : c.id;
  };
  return (
    <div className="sync-overlay" role="dialog" aria-modal="true" aria-label="同步確認">
      <div className="sync-review">
        <h2>同步確認</h2>
        {preview.firstSync && <p className="sync-note">第一次與這份 Sheet 同步：只有一邊有資料的版本直接採用；兩邊數值不同的列為衝突。</p>}
        <table>
          <thead>
            <tr>
              <th></th>
              <th>新增</th>
              <th>修改</th>
              <th>歸零</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th>裝置</th>
              <td>{s.device.added}</td>
              <td>{s.device.modified}</td>
              <td>{s.device.cleared}</td>
            </tr>
            <tr>
              <th>Sheet</th>
              <td>{s.sheet.added}</td>
              <td>{s.sheet.modified}</td>
              <td>{s.sheet.cleared}</td>
            </tr>
          </tbody>
        </table>

        {conflicts.length > 0 && (
          <section>
            <h3>衝突 {conflicts.length} 筆（兩邊都改過）</h3>
            <div className="sync-actions">
              <button type="button" onClick={() => props.setAll('local')}>
                全部用裝置
              </button>
              <button type="button" onClick={() => props.setAll('remote')}>
                全部用 Sheet
              </button>
            </div>
            <ul className="sync-conflicts">
              {conflicts.map((c) => (
                <li key={c.id}>
                  <div className="sync-cname">{name(c)}</div>
                  <label>
                    <input type="radio" name={c.id} checked={choices[c.id] === 'local'} onChange={() => props.setChoice(c.id, 'local')} />
                    裝置：{pairText(c.local)}
                  </label>
                  <label>
                    <input type="radio" name={c.id} checked={choices[c.id] === 'remote'} onChange={() => props.setChoice(c.id, 'remote')} />
                    Sheet：{pairText(c.remote)}
                  </label>
                </li>
              ))}
            </ul>
          </section>
        )}

        {preview.skipped.length > 0 && (
          <details>
            <summary>略過 {preview.skipped.length} 列</summary>
            <ul className="sync-skipped">
              {preview.skipped.map((k) => (
                <li key={`${k.row}-${k.variantId}`}>
                  第 {k.row} 列 {k.variantId}：{k.reason}
                </li>
              ))}
            </ul>
          </details>
        )}

        <p className="sync-note">{nothing ? '兩邊內容相同，按「確認」只會更新 Sheet 的格式。' : '確認前會先在裝置上備份目前的收藏。'}</p>
        <div className="sync-actions end">
          <button type="button" onClick={props.onCancel}>
            取消
          </button>
          <button type="button" className="primary" onClick={props.onConfirm}>
            確認
          </button>
        </div>
      </div>
    </div>
  );
}
