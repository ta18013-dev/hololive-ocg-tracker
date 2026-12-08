import { db } from './db';
import type { CardSet, DataIndex, Labels, PriceFile, Products, RarityOrder, TargetDefaults, Talents } from './types';

const base = import.meta.env.BASE_URL;

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(base + path, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

export interface RefData {
  labels: Labels;
  talents: Talents;
  products: Products;
  rarity: RarityOrder;
  targets: TargetDefaults;
}

export const loadIndex = () => getJson<DataIndex>('data/index.json');
export const loadSet = (file: string) => getJson<CardSet>('data/' + file);
export async function loadRefs(): Promise<RefData> {
  const [labels, talents, products, rarity, targets] = await Promise.all([
    getJson<Labels>('data/labels.json'),
    getJson<Talents>('data/talents.json'),
    getJson<Products>('data/products.json').catch(() => ({}) as Products),
    getJson<RarityOrder>('data/rarity-order.json'),
    getJson<TargetDefaults>('data/target-defaults.json')
  ]);
  return { labels, talents, products, rarity, targets };
}

/** 讀取價格檔；成功就存進 IndexedDB，失敗（離線等）則退回上次存的版本。 */
export async function loadPrices(game: string): Promise<{ file: PriceFile | null; fromCache: boolean }> {
  try {
    const file = await getJson<PriceFile>(`data/prices/${game}.json`);
    await db.kv.put({ key: `prices:${game}`, value: file });
    return { file, fromCache: false };
  } catch {
    const cached = await db.kv.get(`prices:${game}`);
    return { file: (cached?.value as PriceFile | undefined) ?? null, fromCache: Boolean(cached) };
  }
}
