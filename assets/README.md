# Lumenkin 美術設定與素材總覽

## 定案美術基準

「鎏金植物鐘庭」：華麗歐式繪本插畫與珠寶色機械花園融合。深孔雀藍、祖母綠、莓果紅、月光青與古金形成主色；材質強調手繪石材、蝕刻黃銅、琺瑯、絲絨、發光花粉與柔霧景深。

微光旅人是原創的圓耳小生物，穿短斗篷、佩戴種子燈，不使用任何既有 Lemmings 角色外觀。輪廓在遊戲縮放下必須清楚；八種技能以不同工具、姿勢和輪廓辨識，不只依賴顏色。

## 硬限制

- 正式檔只使用 PNG raster；禁止 SVG、inline SVG、SVG data URI。
- 禁止 pixel art、像素化縮放及單色線稿充數。
- 生成圖不得含文字、浮水印、品牌、第三方角色或商標。
- 遊戲載入成品全部納入 Git；高解析中間稿可不納入。
- 每張正式素材都要進入 manifest，記錄尺寸、用途、來源與 SHA-256。

## 目錄

- `concept/`：主角、世界、UI 與光影 art bible。
- `menu/`：主選單、關卡選擇與載入背景。
- `lemming/`：微光旅人各狀態／技能 sprite sheet。
- `hazards/`：陷阱、液體與致命機關。
- `ui/`：HUD、技能圖示、按鈕與面板。
- `terrain/`：可破壞地形、入口出口及至少三種主題。
- `fx/`：挖掘、搭橋、爆破、救出與身亡特效。

## 生成式 concept anchors

| 檔案 | 用途 |
|---|---|
| `concept/art-bible-key-art.png` | 全作世界、光影、色票與主選單構圖基準 |
| `concept/character-turnaround.png` | 微光旅人正面、側面、背面與表情一致性 |
| `concept/character-actions.png` | 行走、墜落、飄降、攀爬、擋路、搭橋、三種挖掘、倒數、出口與身亡姿勢 |
| `concept/ui-styleboard.png` | 鎏金琺瑯 HUD、技能徽章、計時、救援率、迷你地圖與按鈕狀態 |
| `concept/hazard-styleboard.png` | 壓碎、火焰、尖刺、獸夾、水、岩漿、深淵、鋸片與蒸汽危害 |
| `concept/world-moonroot.png` | 月根溫室主題 |
| `concept/world-emberglass.png` | 鎏銅熔爐主題 |
| `concept/world-tidecrystal.png` | 潮晶洞窟主題 |
| `concept/world-starvault.png` | 星穹書庫主題 |

九張 concept source 均由 built-in image generation 產生並已複製進 workspace，合計 `27,067,711 bytes`（約 25.81 MiB）。它們是視覺優先的高品質基準；實際遊戲另載入由確定性 raster builder 產生的壓縮 derivatives。

## Runtime 素材清單

| 目錄 | PNG 數 | Bytes | 內容 |
|---|---:|---:|---|
| `menu/` | 11 | 5,424,278 | 三張 1280×720 背景、標題、四態按鈕、三態關卡節點 |
| `lemming/` | 18 | 3,685,213 | 移動、八技能、出口與四種身亡 sprite sheets |
| `hazards/` | 11 | 1,945,250 | 七類危害、動畫機關、警告圖集與深淵 vignette |
| `ui/` | 11 | 1,271,692 | HUD、toolbar、dialog、minimap、gauge、cursor 與 icon atlases |
| `terrain/` | 37 | 12,665,719 | 四主題遠中景、材質、裝飾、入口出口與 builder bricks |
| `fx/` | 11 | 1,037,916 | 指派、碎屑、搭橋、爆破、救出與身亡效果 |
| **runtime 合計** | **99** | **26,030,068** | 遊戲實際載入素材 |
| **concept＋runtime** | **108** | **53,097,779** | Git 內完整 raster 美術 |

四套場景為 Moonroot、Emberglass、Tidecrystal 與 Starvault；每套都有 1280×720 遠景與中景、512×512 seamless 可破壞／鋼材質、surface cap、裝飾、decals，以及入口與出口動畫。

## Sprite 與圖集規格

- 角色 sheets：每格 `160×160`；每動作 6–12 幀、8–12 fps，manifest 記錄 grid、loop 與腳底 anchor。遊戲繪製時保留平滑縮放。
- 危害 sheets：一般每格 `256×256`，水／岩漿表面每格 `256×128`；8–12 幀、8–14 fps。
- 入口／出口：每格 `256×320`，8 幀、10 fps、`4×2` grid。
- FX：每格 `192×192`，8 幀、16 fps、`4×2` grid。
- 技能圖集：`2048×256` 單列，八格依序為 `climber, floater, bomber, blocker, builder, basher, miner, digger`。
- 控制圖集：`1024×512`、`4×2`；危害警告圖集同為 `1024×512`、`4×2`。

所有逐檔尺寸、動畫 metadata、用途、來源與 SHA-256 以 `manifest.json` 為準；供 `file://` 使用的 classic-script mirror 是 `../src/generated/assets-manifest.js`。

## 可重建性與來源

- Builder：`../scripts/build_raster_assets.py`（Pillow＋NumPy，固定 seed `731905`）。
- 重建後 aggregate SHA-256：`5dbeb1ff6ea2840c49c3b62ddb72b724b29c692462e760145f178a82a9935d67`。
- 來源鏈：`provenance.json`；生成提示文字：`prompt-log.json`。
- 驗證：`node ../tests/validate-assets.js`；會核對 108 張 PNG、manifest、體積預算及 SVG／pixel-art 禁令。
- 審查畫廊：直接開啟 `../preview.html`，可依目錄／類型搜尋並播放 sprite sheets。

Stage A 已自我定案並完成；遊戲不會載入 concept anchors，只使用 99 張受預算控制的 runtime PNG。
