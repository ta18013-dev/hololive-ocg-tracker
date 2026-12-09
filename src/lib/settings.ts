import { useEffect, useState } from 'react';
import type { Settings } from './types';

const KEY = 'tracker-settings-v2';
export const defaultSettings: Settings = {
  priceMode: 'jpy',
  divisor: 5,
  fxMode: 'snapshot',
  manualRate: 0.21,
  staleDays: 14,
  searchTextDefault: false,
  showImages: true,
  targetOverrides: {},
  scanDiagnostics: false,
  scanTorchDefault: false
};

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY) ?? localStorage.getItem('tracker-settings-v1');
    return raw ? { ...defaultSettings, ...JSON.parse(raw) } : defaultSettings;
  } catch {
    return defaultSettings;
  }
}

export function useSettings(): [Settings, (patch: Partial<Settings>) => void] {
  const [s, setS] = useState<Settings>(load);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(s));
    } catch {
      /* 儲存失敗時仍使用記憶體內的設定 */
    }
  }, [s]);
  return [s, (patch) => setS((cur) => ({ ...cur, ...patch }))];
}
