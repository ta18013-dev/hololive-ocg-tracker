# hololive OCG 收藏紀錄（台灣／日本價格）

純靜態、免伺服器的 hololive OFFICIAL CARD GAME 收藏紀錄工具，電腦與手機（Android 優先）共用同一個網址。
仿 HoloHoard 的暗色介面，每個卡號一個格子，記錄各版本的持有數與目標數，並顯示遊々亭（日本）價格。
完整需求與規劃見 [docs/PLAN.md](docs/PLAN.md)（與 claude.ai 專案中的 card-tracker-plan.md 同步）。

> 非官方粉絲工具，僅供個人使用；卡圖與卡名 © COVER。卡圖不放進 repository，直接顯示官方圖片網址（規劃 12.1、12.2）。

## 快速開始

```bash
npm install
npm run dev        # 開發伺服器
npm run build      # 型別檢查 + 建置到 dist/
npm run validate   # 驗證卡表、參考資料與價格
npm test           # 解析器與共用邏輯的測試（目前 32 項）
```

## 已完成（v0.3，對應規劃 v3.8）

**畫面**
- 格狀卡片（手機 2 欄，寬度增加自動加欄）：每個卡號只顯示一張「顯示版本」（依種類對應的稀有度階級取最低階；P 無階級，最後才顯示）
- 每格：卡圖（或文字佔位卡）、「缺 N」（目標 − 持有，不可編輯）、持有數（只接受整數）、遊々亭價格（日幣／日幣 ÷ N／台幣三選一）、牌塔預留空位
- 點開卡片：詳細面板列出所有版本，可編輯持有數與目標數（可改回稀有度預設）、收錄商品與發售日、繪師、各店價格、官方頁連結
- 篩選（手機為底部抽屜、電腦為側欄）：
  - 所屬團體下拉式階層選單：JP／EN／ID → 團體 → 成員，ReGLOSS／FLOW GLOW／アソビ★まわり隊！與分部同層；各層獨立勾選、可搜尋成員
  - カードタイプ（サポート可展開子種類；LIMITED 為縮小範圍）、Bloomレベル、色（正向列舉＋AND，勾選時不含支援卡）、レアリティ（一般／推し／エール／P 分組）、收錄商品（補充包常規／特殊、預組、其他）、tag、只看缺卡、同時搜尋卡片敘述
- 畫面文字一律「日文 (英文)」，英文依官方英文版卡表與英文版藝人頁（`labels.json`、`talents.json`）
- 設定：價格顯示方式、N、匯率、過期天數、依稀有度的預設目標（C/U/R/RR 為 5，其餘 1）、顯示卡圖開關
- 收藏存於 IndexedDB；匯出／匯入 JSON（依 updatedAt 合併，可讀舊版 wanted 欄位）、匯出 CSV；舊版資料庫自動升級（wanted → target）
- PWA：卡表與價格「網路優先」，官方卡圖看過即快取（離線可看）；`noindex` 避免被搜尋引擎收錄

**資料**
- 官方單張卡片頁解析：種類／子種類／LIMITED、能力テキスト、〈〉提及、顏色、Bloom、HP、tag、多筆收錄商品（含發售日）、繪師
- 官方卡表首頁解析：41 個商品的代碼、名稱、官方分類、發售日 → `products.json`（分類規則 `product-categories.json`、英文名 `products-en.json`）
- 參考資料：`rarity-order.json`（一般／推し（OC＝OSR）／エール 三張表＋P）、`target-defaults.json`、`talents.json`（18 團體、73 位成員）、`labels.json`

## 建立真實卡表與價格（流程）

```bash
# 0. 商品清單（41 個商品；新商品發售後重跑）
npm run fetch-products

# 1. 抓官方卡表（逐一商品）→ public/data/official-raw/<商品>.json
npm run fetch-official -- hBP01 hBP02 hBP03 hBP04 hBP05 hBP06 hBP07 hBP08 hBP09 hEB01 hSD01 hYS01 hPR   # 依需要增加

# 2. 抓每張卡的種類／tag／顏色／敘述（增量，已抓過的不重抓；先試跑 --limit 20）
npm run fetch-details -- --limit 20

# 3. 彙整成卡表 → public/data/cards/hololive-ocg/<卡號前綴>.json，並更新 index.json
npm run build-cards
npm run validate

# 4. 更新價格（遊々亭自動 + 牌塔 CSV）
npm run prices -- --dry    # 先看摘要與「略過」清單
npm run prices
```

`build-cards` 會列出需要處理的警告：未對照的カードタイプ／顏色／Bloom、像團體但不在 `talents.json` 的 tag、不在名單的藝人、`products.json` 沒有的商品代碼。

重點規則：
- **一張卡只出現在卡號前綴的系列檔**：hBP01-072 在 hBP09 以異圖再收錄，仍屬於 hBP01，是它底下的另一個版本（`hBP01-072:C:02`）。
- **版本 ID**：`<卡號>:<稀有度>[:<圖檔尾碼>]`，建立後不可更改。尾碼來自官方圖檔名（`hBP03-051_C_02.png` → `02`）。
- **同卡面再收錄＝同一版本**：官方同一個 ID 出現在多個商品時，只在 `products` 多記一筆，持有數與目標數合併計算。
- **遊々亭對應**：`scripts/lib/resolve-variant.ts`；對不上的一律列在「略過」清單，不亂猜。

## 尚未完成／待驗證

| 項目 | 狀態 | 下一步 |
|---|---|---|
| 官方卡表／卡片頁連線抓取 | 解析器已用存檔頁面測過（含 4 種支援卡）；實際連線尚未測試 | 先 `npm run fetch-official -- hBP09`、`npm run fetch-details -- --limit 20` 試跑 |
| 卡圖網址 | 存檔頁面的圖片是相對路徑，無法得知官方實際網址；連線抓取時會記錄 `imageUrl` | 試跑後確認 `imageUrl` 有值、網頁能顯示（官方是否擋外部引用） |
| 鏡頭辨識（規劃第 11 節） | 未實作 | M5 |
| Google Drive 同步 | `src/lib/gdrive.ts` 只有介面 | 建立 OAuth 用戶端 ID 後實作 |
| 英文名稱每週檢查（`check-en-labels`） | 未實作；英文名目前手動維護在 `labels.json`、`products-en.json` | 之後加入排程 |
| 英文卡名 | 未實作（規劃列為 M6） | — |
| 匯率自動更新 | 讀環境變數 `FX_JPYTWD` 或沿用舊值 | 選定匯率來源後串接 |
| 牌塔價格 | 格子保留空位；手動 CSV `public/data/prices/ruten-manual.csv` | 資料來源確定後填入 |

## 資料怎麼更新

- **新商品**：`npm run fetch-products` → `npm run fetch-official -- <代碼>` → `npm run fetch-details` → `npm run build-cards` → `npm run validate` → 推送。
- **成員異動**：編輯 `public/data/talents.json`（新成員、畢業）。
- **英文名稱**：`public/data/labels.json`（種類、顏色、分類）、`public/data/products-en.json`（商品）。
- **預設目標數量**：`public/data/target-defaults.json`（或在網頁設定中個人調整）。
- 目前 `public/data` 內的 `SAMPLE-xxx` 是示範資料（虛構卡片）；執行 `build-cards` 後索引會改指向真實卡表，`sample01.json` 可刪除。

## 部署（GitHub Pages，只供自己使用）

1. 建立 GitHub repository，推送此專案到 `main`。
2. Settings → Pages → Source 選「GitHub Actions」。
3. 推送後 `deploy.yml` 會自動驗證、測試、建置並發佈；手機與電腦開同一個網址（Android Chrome 可「安裝應用程式」）。
4. `update-prices.yml` 每週一自動更新價格；也可在 Actions 頁手動執行。
5. 不分享網址；GitHub Pages 的網址任何人知道都能開，若要限定只有自己能開，可改用 Cloudflare Pages + Cloudflare Access。

## 注意

- 抓取任何網站前，先確認其 robots.txt 與使用條款，並保持低頻率。
- 卡圖與卡名版權屬 COVER；本專案不內含卡圖，只引用官方圖片網址。
