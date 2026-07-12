# Lumenkin: The Gilded Passage（微光旅團·鎏金秘徑）

原創的**群體引導解謎遊戲**（Lemmings 風格致敬）。在時限內分配八種限量技能，帶領會自行前進的微光旅人穿越可破壞地形與機械危害，救出指定比例的隊伍。

**線上遊玩**：https://captain-balung.github.io/lumenkin/

## 開始遊玩
1. 桌面版 Chromium／Edge／Firefox。
2. 開 https://captain-balung.github.io/lumenkin/ ，或直接雙擊 `index.html`。
3. 不需安裝、不需建置、不連線、不需伺服器（classic scripts＋Canvas 2D＋本地 PNG，支援 `file://`）。
4. 想先看美術可開 `preview.html`。

## 操作
- 先選技能，再點場上的微光旅人；數字鍵 `1`–`8` 快選技能。
- 拖曳畫面、滑鼠滾輪、方向鍵或 `A`／`D` 移動鏡頭；`Home` 回起點。
- `+`／`-` 調入口釋放速率、`Space` 暫停、`N` 全員核爆確認。
- 倒數結束前達到 HUD 顯示的救援人數即過關；過關解鎖下一關並保存最佳紀錄。

八種技能：攀爬者、飄降者、爆破者、阻擋者、搭橋者、橫鑿者、斜掘者、直掘者。攀爬與飄降是永久能力；其餘會即時改變角色行動或地形。鋼材不可破壞。

## 內容
- **100 個關卡**（canonical JSON），分 10 章、25 種手工拓撲原型。
- 四個原創主題各 25 關：月根庭園、燼璃鑄坊、潮晶洞窟、星庫宮殿。
- 固定 50 tick deterministic simulation、可破壞 terrain mask、七類致命危害、暫停、釋放速率、核爆、迷你地圖。
- 純程式化 Web Audio（無音檔）；不支援時安全靜默降級。
- `localStorage` 保存解鎖進度、最佳紀錄、設定與進行中快照（含 checksum 與損壞／quota 安全處理）。
- **108 張 PNG**（9 概念錨點＋99 runtime）；正式素材皆為 raster——**不使用 pixel art、SVG 或原版 Lemmings 素材**。

## 架構
```
index.html / styles.css     入口與 UI
preview.html                素材畫廊
assets/                     108 張 PNG（概念／選單／角色／危害／UI／四主題地形／FX）
levels/                     100 份 canonical 關卡＋直開 bundle
src/core, src/simulation    決定性核心、技能、危害、地形、快照
src/presentation, src/ui    Canvas renderer、介面與輸入
src/generated               供 file:// 直開的關卡／asset manifest bundle
```
- 無執行期網路、fetch、ES module 或外部遊戲資產。

## 原創與授權
世界、主角、介面與素材均為本作原創「鎏金植物鐘庭」方向；未使用原版 Lemmings（DMA Design／Psygnosis／Sony 商標）之美術、音樂、關卡或角色。

程式、原創角色、關卡與美術素材**保留所有權利（All Rights Reserved）**，詳見 [LICENSE](LICENSE)。歡迎遊玩；未經書面授權請勿再散布、商用或抽取素材作資源包。
