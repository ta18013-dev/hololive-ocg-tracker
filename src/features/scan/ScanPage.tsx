// 鏡頭讀卡：下緣模式（掃描規劃 v0.7：S1＋S2）
// 流程：自動擷取（或手動擷取）→ 浮窗（卡號、卡圖、版本、數量）→ 確認／重新掃描 → 移開換下一張
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RefData } from '../../lib/data';
import type { Card, CollectionRow, Settings, Variant } from '../../lib/types';
import { imageVariant } from '../../lib/shared/rarity';
import { CardImage } from '../../components/CardImage';
import { CountInput } from '../../components/CountInput';
import { scanConfig as cfg } from './config';
import { openCamera, type Camera } from './camera';
import { downsample, meanDiff, sharpness, toGray, videoRectToPhoto, viewRectToImage, type Rect } from './frame';
import { getOcr, prepareStrip, recognizeLine } from './ocr';
import { buildNumberIndex, candidates, parseLine, type ParsedLine } from './parseLine';
import { addScan, clearSession, loadSession, undoScan, type ScanEntry } from './scanLog';
import { diagText, emptyDiag, type Diagnostics } from './diagnostics';

interface Props {
  cards: Card[];
  refs: RefData;
  rows: Map<string, CollectionRow>;
  settings: Settings;
  onClose: () => void;
}

type Popup =
  | { kind: 'found'; card: Card; rarity?: string; cands: Variant[]; selected: string; qty: number; alternates?: string[] }
  | { kind: 'failed' };

const MODE_KEY = 'scan:captureMode';
const THUMB_W = 320;

/** 對位框在預覽畫面中的位置（比例）：水平置中、略低於畫面中央 */
function stripView(viewW: number, viewH: number): Rect {
  const w = cfg.stripWidthRatio;
  const hPx = viewW * w * cfg.stripAspect;
  const h = hPx / viewH;
  return { x: (1 - w) / 2, y: 0.42, w, h };
}

export default function ScanPage({ cards, refs, rows, settings, onClose }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraRef = useRef<Camera | null>(null);
  const [status, setStatus] = useState<'starting' | 'loading' | 'scanning' | 'popup' | 'error'>('starting');
  const [error, setError] = useState('');
  const [ocrProgress, setOcrProgress] = useState(0);
  const [popup, setPopup] = useState<Popup | null>(null);
  const [session, setSession] = useState<ScanEntry[]>([]);
  const [showLog, setShowLog] = useState(false);
  const [torch, setTorch] = useState(false);
  const [zoom, setZoom] = useState<number | null>(null);
  const [hint, setHint] = useState(false);
  const [notice, setNotice] = useState('');
  const [diag, setDiag] = useState<Diagnostics>(emptyDiag);
  const [busyManual, setBusyManual] = useState(false);

  const index = useMemo(() => buildNumberIndex(cards), [cards]);

  // 偵測迴圈的狀態（不觸發重繪）
  const loop = useRef({
    running: false,
    busy: false,
    prevThumb: null as Uint8Array | null,
    prevSmall: null as Uint8Array | null,
    lastTryAt: Date.now(),
    stable: 0,
    lastKey: '',
    lastRarity: undefined as string | undefined,
    agree: 0,
    failures: 0,
    lastSeenAt: Date.now(),
    awaitRemoval: null as Uint8Array | null,
    // 取像方式每次開啟掃描都重新判斷（v0.6.2：不再記住升級結果，避免卡在拍照模式）
    mode: null as 'preview' | 'photo' | null
  });
  useEffect(() => {
    try {
      localStorage.removeItem(MODE_KEY);
    } catch {
      /* 無法存取時略過 */
    }
  }, []);

  const updDiag = (p: Partial<Diagnostics>) => setDiag((d) => ({ ...d, ...p }));

  // ---- 開啟相機與載入 OCR ----
  useEffect(() => {
    let cancelled = false;
    document.body.classList.add('modal-open');
    loadSession().then(setSession);
    (async () => {
      try {
        const cam = await openCamera();
        if (cancelled) return cam.stop();
        cameraRef.current = cam;
        const v = videoRef.current!;
        v.srcObject = cam.stream;
        await v.play();
        updDiag({ camera: `${cam.info.width}×${cam.info.height}${cam.info.photo ? '，可拍全解析度照片' : ''}${cam.info.torch ? '，有補光燈' : ''}` });
        if (cam.info.zoom) {
          const z = Math.min(cam.info.zoom.max, Math.max(cam.info.zoom.min, cfg.defaultZoom));
          await cam.setZoom(z).catch(() => undefined);
          setZoom(z);
          updDiag({ zoom: `${z}x（${cam.info.zoom.min}–${cam.info.zoom.max}）` });
        }
        if (settings.scanTorchDefault && cam.info.torch) {
          await cam.setTorch(true).catch(() => undefined);
          setTorch(true);
        }
        setStatus('loading');
        await getOcr((p) => setOcrProgress(p));
        if (cancelled) return;
        loop.current.running = true;
        loop.current.lastSeenAt = Date.now();
        setStatus('scanning');
      } catch (e) {
        const err = e as DOMException;
        setError(
          err?.name === 'NotAllowedError'
            ? '沒有相機權限。請在瀏覽器網址列左側的設定中允許使用相機後重新開啟。'
            : `無法開啟相機或載入辨識引擎：${err?.message ?? e}`
        );
        setStatus('error');
      }
    })();
    return () => {
      cancelled = true;
      loop.current.running = false;
      cameraRef.current?.stop();
      document.body.classList.remove('modal-open');
    };
  }, []);

  /** 對位框在影片像素中的位置 */
  const stripRect = (): Rect | null => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return null;
    return viewRectToImage(stripView(v.clientWidth, v.clientHeight), v.clientWidth, v.clientHeight, v.videoWidth, v.videoHeight);
  };

  /** 取對位框的縮圖（灰階），用於穩定判斷與清晰度 */
  const thumbCanvas = useRef<HTMLCanvasElement | null>(null);
  const grabThumb = (r: Rect): { g: Uint8Array; w: number; h: number } | null => {
    const v = videoRef.current;
    if (!v) return null;
    const c = (thumbCanvas.current ??= document.createElement('canvas'));
    const w = THUMB_W;
    const h = Math.max(4, Math.round((r.h / r.w) * w));
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(v, r.x, r.y, r.w, r.h, 0, 0, w, h);
    return { g: toGray(ctx.getImageData(0, 0, w, h).data, w, h), w, h };
  };

  /** 估算文字高度並決定取像方式（掃描規劃 4.1） */
  const decideMode = (r: Rect): 'preview' | 'photo' => {
    const est = r.h * cfg.stripTextRatio;
    const canPhoto = Boolean(cameraRef.current?.info.photo);
    let mode = loop.current.mode ?? (est < cfg.minTextPx && canPhoto ? 'photo' : 'preview');
    if (mode === 'photo' && !canPhoto) mode = 'preview';
    loop.current.mode = mode;
    updDiag({ estTextPx: est, mode });
    return mode;
  };

  /** 最近一次辨識的原始影像（未處理），供診斷「儲存影像」使用 */
  const rawRef = useRef<HTMLCanvasElement | null>(null);
  const keepRaw = (src: CanvasImageSource, r: Rect) => {
    if (!settings.scanDiagnostics) return;
    const c = (rawRef.current ??= document.createElement('canvas'));
    c.width = Math.max(1, Math.round(r.w));
    c.height = Math.max(1, Math.round(r.h));
    c.getContext('2d')!.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
  };
  const saveRaw = () => {
    const c = rawRef.current;
    if (!c) {
      setNotice('還沒有辨識過的影像');
      return;
    }
    c.toBlob((b) => {
      if (!b) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(b);
      a.download = `scan-strip-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      setNotice('已儲存最近一次辨識的影像');
    }, 'image/png');
  };

  /** 執行一次辨識（自動或手動） */
  const recognize = async (r: Rect, mode: 'preview' | 'photo', thorough: boolean): Promise<ParsedLine> => {
    const t0 = performance.now();
    const v = videoRef.current!;
    let src: CanvasImageSource = v;
    let rect = r;
    let textPx = r.h * cfg.stripTextRatio;
    if (mode === 'photo') {
      const bmp = await cameraRef.current?.takePhoto();
      if (bmp) {
        rect = videoRectToPhoto(r, v.videoWidth, v.videoHeight, bmp.width, bmp.height);
        textPx = rect.h * cfg.stripTextRatio;
        src = bmp;
      }
    }
    keepRaw(src, rect);
    // 分成右段、左段各自辨識（v0.6.3）：減少繪師名等雜訊，單行模式較準
    const hw = rect.w * cfg.halfWidthRatio;
    const parts: Rect[] = [
      { x: rect.x + rect.w - hw, y: rect.y, w: hw, h: rect.h },
      { x: rect.x, y: rect.y, w: hw, h: rect.h }
    ];
    const texts: string[] = [];
    let parsed: ParsedLine = {};
    for (const part of parts) {
      const t = await recognizeLine(prepareStrip(src, part, textPx, cfg.ocrTextPx));
      texts.push(t);
      parsed = parseLine(t, index, cfg.maxEditDistance);
      if (parsed.number) break;
    }
    let text = texts.join(' ｜ ');
    if (!parsed.number && thorough) {
      // 手動擷取：整行改用稀疏文字模式再試一次
      const canvas = prepareStrip(src, rect, textPx, cfg.ocrTextPx);
      const w = await getOcr();
      const { PSM } = await import('tesseract.js');
      await w.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
      const { data } = await w.recognize(canvas);
      await w.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE });
      const t = data.text.replace(/\s+/g, ' ').trim();
      text += ` ｜ ${t}`;
      parsed = parseLine(t, index, cfg.maxEditDistance);
    }
    if (src instanceof ImageBitmap) src.close();
    updDiag({
      lastText: text,
      lastResult: parsed.number ? `${parsed.number} ${parsed.rarity ?? '（稀有度未讀到）'}` : '讀不到卡號',
      lastMs: Math.round(performance.now() - t0)
    });
    return parsed;
  };

  const openPopup = (p: ParsedLine) => {
    const card = index.byNumber.get((p.number ?? p.alternates![0]).toUpperCase())!;
    const cands = candidates(card, p.rarity);
    loop.current.running = false;
    videoRef.current?.pause();
    setPopup({ kind: 'found', card, rarity: p.rarity, cands, selected: cands[0].id, qty: 1, alternates: p.number ? undefined : p.alternates });
    setStatus('popup');
    setDiag((d) => ({ ...d, success: d.success + 1 }));
  };

  // ---- 自動擷取迴圈 ----
  useEffect(() => {
    if (status !== 'scanning') return;
    let timer = 0;
    const tick = async () => {
      const L = loop.current;
      if (!L.running) return;
      if (!L.busy) {
        L.busy = true;
        try {
          const r = stripRect();
          const t = r && grabThumb(r);
          if (r && t) {
            const sharp = sharpness(t.g, t.w, t.h);
            updDiag({ sharpness: sharp });
            // 確認後：等卡片移開（畫面與確認當下差異夠大）才接受下一張
            if (L.awaitRemoval) {
              if (meanDiff(t.g, L.awaitRemoval) > cfg.removedDiff) {
                L.awaitRemoval = null;
                setNotice('');
              }
            } else {
              // 穩定判斷用小縮圖（容忍手持輕微晃動）；一直不穩定時也定期強制辨識（v0.6.4）
              const small = downsample(t.g, t.w, t.h, cfg.stableThumbW).g;
              const diff = L.prevSmall ? meanDiff(small, L.prevSmall) : 255;
              L.prevSmall = small;
              updDiag({ diff: Math.min(diff, 255) });
              L.stable = diff < cfg.stableDiff ? L.stable + 1 : 0;
              const overdue = Date.now() - L.lastTryAt > cfg.forceAfterMs;
              if ((L.stable >= cfg.stableFrames || overdue) && sharp >= cfg.minSharpness) {
                L.lastTryAt = Date.now();
                const mode = decideMode(r);
                setDiag((d) => ({ ...d, autoTries: d.autoTries + 1 }));
                const p = await recognize(r, mode, false);
                if (!L.running) return;
                if (p.number) {
                  // 只比卡號：稀有度字小，常常這次讀到、下次沒讀到，不應讓計數重來
                  const key = p.number;
                  if (key !== L.lastKey) L.lastRarity = undefined;
                  L.agree = key === L.lastKey ? L.agree + 1 : 1;
                  L.lastKey = key;
                  if (p.rarity) L.lastRarity = p.rarity;
                  L.failures = 0;
                  L.lastSeenAt = Date.now();
                  // 卡號完全相符且有稀有度佐證：一次就跳出浮窗（仍需按確認）
                  const confident = cfg.acceptConfidentAtOnce && p.distance === 0 && !!p.rarity;
                  if (L.agree >= cfg.agreeCount || confident) {
                    L.agree = 0;
                    L.lastKey = '';
                    openPopup({ ...p, rarity: p.rarity ?? L.lastRarity });
                    L.lastRarity = undefined;
                    return;
                  }
                } else {
                  L.agree = 0;
                  L.lastKey = '';
                  L.failures++;
                  setDiag((d) => ({ ...d, fail: d.fail + 1 }));
                  // 連續讀不到且預覽畫面的字偏小時，才改用全解析度照片（只在本次掃描有效）
                  const est = r.h * cfg.stripTextRatio;
                  if (L.failures >= cfg.escalateAfterFailures && L.mode === 'preview' && est < cfg.escalateBelowTextPx && cameraRef.current?.info.photo) {
                    L.mode = 'photo';
                    L.failures = 0;
                    updDiag({ mode: 'photo' });
                  }
                }
              }
            }
            L.prevThumb = t.g;
            setHint(Date.now() - L.lastSeenAt > cfg.hintAfterMs && !L.awaitRemoval);
          }
        } catch (e) {
          updDiag({ lastResult: `錯誤：${(e as Error).message}` });
        } finally {
          L.busy = false;
        }
      }
      if (L.running) timer = window.setTimeout(tick, cfg.intervalMs);
    };
    timer = window.setTimeout(tick, cfg.intervalMs);
    return () => window.clearTimeout(timer);
  }, [status]);

  // ---- 操作 ----
  const resume = useCallback((awaitRemoval: boolean) => {
    const L = loop.current;
    const r = stripRect();
    L.awaitRemoval = awaitRemoval && r ? grabThumb(r)?.g ?? null : null;
    L.prevThumb = null;
    L.stable = 0;
    L.agree = 0;
    L.lastKey = '';
    L.lastSeenAt = Date.now();
    L.running = true;
    setPopup(null);
    setHint(false);
    setNotice(awaitRemoval ? '已加入，請換下一張' : '');
    videoRef.current?.play().catch(() => undefined);
    setStatus('scanning');
  }, []);

  const manualCapture = async () => {
    if (busyManual || status !== 'scanning') return;
    setBusyManual(true);
    const L = loop.current;
    L.running = false;
    try {
      while (L.busy) await new Promise((r) => setTimeout(r, 50));
      const r = stripRect();
      if (!r) return;
      const mode = cameraRef.current?.info.photo ? 'photo' : 'preview';
      updDiag({ estTextPx: r.h * cfg.stripTextRatio });
      const p = await recognize(r, mode, true);
      if (p.number || p.alternates?.length) openPopup(p);
      else {
        videoRef.current?.pause();
        setPopup({ kind: 'failed' });
        setStatus('popup');
        setDiag((d) => ({ ...d, fail: d.fail + 1 }));
      }
    } finally {
      setBusyManual(false);
    }
  };

  const confirm = async () => {
    if (!popup || popup.kind !== 'found') return;
    const v = popup.cands.find((x) => x.id === popup.selected)!;
    setSession(await addScan({ variantId: v.id, number: popup.card.number, label: v.label, qty: popup.qty }, session));
    resume(true);
  };

  const toggleTorch = async () => {
    const cam = cameraRef.current;
    if (!cam) return;
    await cam.setTorch(!torch).catch(() => undefined);
    setTorch(!torch);
  };

  const changeZoom = async (z: number) => {
    setZoom(z);
    await cameraRef.current?.setZoom(z).catch(() => undefined);
    updDiag({ zoom: `${z}x` });
  };

  const total = session.reduce((n, e) => n + e.qty, 0);
  const cam = cameraRef.current;
  const found = popup?.kind === 'found' ? popup : null;
  const selectedVariant = found ? found.cands.find((x) => x.id === found.selected)! : null;
  const owned = selectedVariant ? rows.get(selectedVariant.id)?.owned ?? 0 : 0;

  return (
    <div className="scan" role="dialog" aria-modal="true" aria-label="鏡頭讀卡">
      <video ref={videoRef} className="scan-video" playsInline muted />

      <div className="scan-top">
        <button type="button" onClick={onClose} aria-label="關閉掃描">
          ✕
        </button>
        <span className="scan-mode">下緣模式</span>
        <button type="button" onClick={() => setShowLog((v) => !v)} aria-expanded={showLog}>
          本次 {total} 張
        </button>
        {cam?.info.torch && (
          <button type="button" aria-pressed={torch} onClick={toggleTorch} aria-label="補光燈">
            ⚡
          </button>
        )}
      </div>

      {status !== 'error' && (
        <div className="scan-guide" aria-hidden="true">
          <div className="scan-strip" style={{ top: '42%', width: `${cfg.stripWidthRatio * 100}%`, aspectRatio: `${1 / cfg.stripAspect}` }} />
        </div>
      )}

      <div className="scan-bottom">
        {status === 'starting' && <p>開啟相機中…</p>}
        {status === 'loading' && <p>載入辨識引擎中… {Math.round(ocrProgress * 100)}%（第一次使用需下載約 7 MB）</p>}
        {status === 'scanning' && (
          <p>
            {notice ||
              (hint ? '讀不到卡號：靠近一點、稍微傾斜卡片減少卡套反光，或按「手動擷取」' : '把卡片最下緣的卡號那一行對準框內，保持不動')}
          </p>
        )}
        {status === 'error' && <p className="scan-error">{error}</p>}
        {cam?.info.zoom && zoom !== null && status !== 'error' && (
          <label className="scan-zoom">
            變焦
            <input
              type="range"
              min={cam.info.zoom.min}
              max={Math.min(cam.info.zoom.max, 8)}
              step={cam.info.zoom.step}
              value={zoom}
              onChange={(e) => changeZoom(Number(e.target.value))}
            />
            <span>{zoom.toFixed(1)}x</span>
          </label>
        )}
        {status !== 'error' && (
          <button type="button" className="scan-shutter" onClick={manualCapture} disabled={status !== 'scanning' || busyManual}>
            {busyManual ? '辨識中…' : '手動擷取'}
          </button>
        )}
      </div>

      {showLog && (
        <div className="scan-log" aria-label="本次掃描紀錄">
          <div className="scan-log-head">
            <strong>本次掃描（{total} 張）</strong>
            <button type="button" disabled={!session.length} onClick={async () => setSession(await undoScan(session))}>
              復原上一筆
            </button>
            <button
              type="button"
              disabled={!session.length}
              onClick={async () => {
                await clearSession();
                setSession([]);
              }}
              title="只清除紀錄，不改變持有數"
            >
              清除紀錄
            </button>
          </div>
          <ul>
            {[...session].reverse().map((e, i) => (
              <li key={e.at + e.variantId}>
                <span>
                  {e.number} {e.label} ×{e.qty}
                </span>
                <button type="button" onClick={async () => setSession(await undoScan(session, session.length - 1 - i))}>
                  復原
                </button>
              </li>
            ))}
            {!session.length && <li className="muted">尚無紀錄</li>}
          </ul>
        </div>
      )}

      {settings.scanDiagnostics && !showLog && (
        <div className="scan-diag">
          <pre>{diagText(diag)}</pre>
          <button type="button" onClick={() => navigator.clipboard?.writeText(diagText(diag)).then(() => setNotice('已複製診斷資料'))}>
            複製診斷資料
          </button>
          <button type="button" onClick={saveRaw}>
            儲存影像
          </button>
        </div>
      )}

      {popup && (
        <div className="scan-popup-backdrop">
          <section className="scan-popup" role="alertdialog" aria-label={popup.kind === 'found' ? '辨識結果' : '讀不到卡號'}>
            {popup.kind === 'failed' ? (
              <>
                <h2>讀不到卡號</h2>
                <ul className="scan-tips">
                  <li>把卡片最下緣的卡號那一行對準框內</li>
                  <li>靠近一點，或調整變焦</li>
                  <li>稍微傾斜卡片，避開卡套反光</li>
                  <li>反光嚴重時關閉補光燈</li>
                </ul>
                <div className="scan-actions">
                  <button type="button" className="primary" onClick={() => resume(false)}>
                    重新掃描
                  </button>
                </div>
              </>
            ) : (
              selectedVariant && (
                <>
                  <CardImage card={popup.card} variant={imageVariant(popup.card, selectedVariant, refs.rarity)} show={settings.showImages} size="large" />
                  <div className="scan-result">
                    <div className="scan-number">{popup.card.number}</div>
                    {popup.alternates && (
                      <div className="scan-versions" role="group" aria-label="卡號候選">
                        <span className="muted small">卡號無法確定，請選擇：</span>
                        {popup.alternates.map((n) => (
                          <button
                            key={n}
                            type="button"
                            className="chip-btn small"
                            aria-pressed={n === popup.card.number}
                            onClick={() => {
                              const card = index.byNumber.get(n.toUpperCase())!;
                              const cands = candidates(card, undefined);
                              setPopup({ ...popup, card, rarity: undefined, cands, selected: cands[0].id });
                            }}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                    )}
                    <div>
                      {popup.card.name.ja}　<strong>{selectedVariant.label}</strong>
                    </div>
                    {popup.cands.length > 1 && (
                      <div className="scan-versions" role="group" aria-label="其他版本">
                        <span className="muted small">{popup.rarity ? '其他版本：' : '稀有度未讀到，請選擇版本：'}</span>
                        {popup.cands.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            className="chip-btn small"
                            aria-pressed={c.id === popup.selected}
                            onClick={() => setPopup({ ...popup, selected: c.id })}
                          >
                            {c.label}
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="scan-qty">
                      <span>增加</span>
                      <CountInput value={popup.qty} onChange={(n) => setPopup({ ...popup, qty: Math.max(1, Math.min(99, n)) })} label="本次增加數量" />
                    </div>
                    <div className="muted">
                      持有 {owned} → <strong className="owned-next">{owned + popup.qty}</strong>
                    </div>
                  </div>
                  <div className="scan-actions">
                    <button type="button" onClick={() => resume(false)}>
                      重新掃描
                    </button>
                    <button type="button" className="primary" onClick={confirm}>
                      確認
                    </button>
                  </div>
                </>
              )
            )}
          </section>
        </div>
      )}
    </div>
  );
}
