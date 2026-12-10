// ---- 卡牌資料（public/data/cards/...）----
export type MainType = 'holomem' | 'buzz' | 'oshi' | 'support' | 'cheer';
export type SupportSubtype = 'staff' | 'item' | 'tool' | 'event' | 'fan';
export type ColorCode = 'white' | 'green' | 'red' | 'blue' | 'purple' | 'yellow' | 'none';
export type BloomLevel = 'Debut' | '1st' | '2nd' | 'Spot';

export interface Variant {
  /** 穩定 ID：<卡號>:<稀有度>[:<圖檔尾碼>]。建立後不可更改，收藏紀錄以它為鍵 */
  id: string;
  label: string;
  rarity: string;
  /** 官方圖檔尾碼（02、03…代表另一款圖） */
  suffix?: string;
  /** 官方卡片頁 ID（?id=） */
  officialId?: string;
  /** 官方卡圖網址（卡圖不放 repository，見規劃 12.1） */
  imageUrl?: string;
  illustrator?: string;
  /** 此版本收錄於哪些商品代碼（同卡面再收錄＝同一版本，見規劃 10.6） */
  products: string[];
}
export interface Card {
  number: string;
  name: { ja: string; en?: string };
  type?: MainType;
  subtype?: SupportSubtype;
  limited?: boolean;
  /** 對不上對照表時保留官方原文 */
  typeRaw?: string;
  colors?: ColorCode[];
  bloomLevel?: BloomLevel;
  hp?: number;
  /** 官方 tag，含 #，例：['#JP', '#4期生'] */
  tags?: string[];
  /** 符合 talents.json 的分部 id（jp / en / id） */
  branches?: string[];
  /** 符合 talents.json 的團體 id（gen-4、regloss…） */
  groups?: string[];
  /** 藝人（卡名）：僅 holomem / buzz / oshi */
  artist?: string;
  /** 敘述中〈〉提到的卡名 */
  mentions?: string[];
  text?: string;
  variants: Variant[];
}
export interface CardSet {
  game: string;
  set: string;
  setName: string;
  _sample?: boolean;
  cards: Card[];
}
export interface DataIndex {
  dataVersion: string;
  games: { id: string; name: string; sets: { id: string; name: string; file: string }[] }[];
}

// ---- 參考資料（public/data/*.json）----
export interface Label {
  ja?: string;
  en?: string;
  source?: string;
}
export interface Labels {
  cardType: Record<string, Label>;
  color: Record<string, Label>;
  bloom: Record<string, Label>;
  productCategory: Record<string, Label>;
}
export interface Product {
  name: string;
  nameEn?: string;
  category: 'booster' | 'deck' | 'other';
  subcategory?: string;
  officialCategory?: string;
  releaseDate: string | null;
}
export type Products = Record<string, Product>;
export interface Member {
  ja: string;
  en: string;
}
export interface TalentGroup {
  id: string;
  label: Label;
  tags: string[];
  members: Member[];
}
export interface Branch {
  id: string;
  label: Label;
  tag: string;
  groups: TalentGroup[];
}
export interface Talents {
  branches: Branch[];
  topGroups: TalentGroup[];
}
export type RarityStep = string | string[];
export interface RarityOrder {
  tables: Record<string, RarityStep[]>;
  untiered: string[];
  typeToTable: Record<string, string>;
  /** 卡圖共用：key 的稀有度顯示 value 稀有度的圖（例：S → C／U／R） */
  sharedImage?: Record<string, string[]>;
}
export interface TargetDefaults {
  default: number;
  byRarity: Record<string, number>;
}

// ---- 價格（public/data/prices/<game>.json）----
export interface PriceEntry {
  shop: string;
  currency: 'JPY' | 'TWD';
  /** 最後一次確認的價格（缺貨時保留舊價格） */
  price: number | null;
  inStock: boolean;
  /** 該價格最後一次被確認的時間 */
  fetchedAt: string;
  /** 最後一次看到這筆商品的時間（缺貨時可能比 fetchedAt 新） */
  checkedAt?: string;
  url?: string;
}
export type SourceStatus = 'ok' | 'partial' | 'failed' | 'manual';
export interface PriceFile {
  generatedAt: string;
  _sample?: boolean;
  fx: { JPYTWD: number; source: string; fetchedAt: string };
  sources: Record<string, { lastSuccessAt: string | null; lastAttemptAt: string; status: SourceStatus }>;
  prices: Record<string, PriceEntry[]>;
}

// ---- 使用者資料（IndexedDB）----
export interface CollectionRow {
  variantId: string;
  owned: number;
  /** 目標數量；null＝使用稀有度預設（規劃 10.5） */
  target: number | null;
  /** 想要標記（規劃 14.3）；舊資料沒有此欄位＝false */
  wish?: boolean;
  updatedAt: string;
}
export type PriceMode = 'jpy' | 'divided' | 'twd';
export interface Settings {
  priceMode: PriceMode;
  divisor: 4 | 5 | 6 | 7;
  fxMode: 'snapshot' | 'manual';
  manualRate: number;
  staleDays: number;
  /** 「同時搜尋卡片敘述」預設值 */
  searchTextDefault: boolean;
  showImages: boolean;
  /** 使用者調整過的預設目標（依稀有度）；未列出者用 target-defaults.json */
  targetOverrides: Record<string, number>;
  /** 鏡頭讀卡：顯示診斷資訊（掃描規劃 4.6） */
  scanDiagnostics: boolean;
  /** 鏡頭讀卡：開啟時補光燈預設狀態 */
  scanTorchDefault: boolean;
}
