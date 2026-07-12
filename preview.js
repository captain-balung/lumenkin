(function () {
  "use strict";

  var manifest = window.LUMENKIN_ASSET_MANIFEST;
  var gallery = document.getElementById("gallery");
  var filters = document.getElementById("filters");
  var search = document.getElementById("search");
  var resultLine = document.getElementById("result-line");
  var summary = document.getElementById("summary");
  var empty = document.getElementById("empty");
  var activeDirectory = "all";
  var animations = [];
  var directoryOrder = ["concept", "menu", "lemming", "hazards", "ui", "terrain", "fx"];

  if (!manifest || !Array.isArray(manifest.assets)) {
    resultLine.textContent = "無法載入 assets manifest。請先執行 scripts/build_raster_assets.py。";
    return;
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KiB";
    return (bytes / 1024 / 1024).toFixed(2) + " MiB";
  }

  function directoryOf(asset) {
    return asset.path.split("/")[1] || "root";
  }

  function makeElement(name, className, text) {
    var element = document.createElement(name);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function renderSummary() {
    var values = [
      manifest.counts.total + " 張 PNG",
      manifest.counts.runtime + " 張 runtime",
      manifest.counts.concept + " 張 concept",
      formatBytes(manifest.bytes.total),
      "fixed seed " + manifest.buildSeed
    ];
    values.forEach(function (value) { summary.appendChild(makeElement("span", "", value)); });
  }

  function setFilter(directory) {
    activeDirectory = directory;
    Array.prototype.forEach.call(filters.querySelectorAll("button"), function (button) {
      button.setAttribute("aria-pressed", button.dataset.directory === directory ? "true" : "false");
    });
    renderGallery();
  }

  function renderFilters() {
    var choices = ["all"].concat(directoryOrder.filter(function (directory) {
      return manifest.assets.some(function (asset) { return directoryOf(asset) === directory; });
    }));
    choices.forEach(function (directory) {
      var count = directory === "all" ? manifest.assets.length : manifest.assets.filter(function (asset) { return directoryOf(asset) === directory; }).length;
      var button = makeElement("button", "", (directory === "all" ? "全部" : directory) + " · " + count);
      button.type = "button";
      button.dataset.directory = directory;
      button.setAttribute("aria-pressed", directory === activeDirectory ? "true" : "false");
      button.addEventListener("click", function () { setFilter(directory); });
      filters.appendChild(button);
    });
  }

  function animationVisual(asset, openLink) {
    var wrapper = makeElement("div", "asset-card__visual");
    var canvas = document.createElement("canvas");
    canvas.width = asset.animation.frameWidth;
    canvas.height = asset.animation.frameHeight;
    canvas.setAttribute("aria-label", asset.id + " 動畫預覽");
    var image = new Image();
    var record = { asset: asset, canvas: canvas, image: image, loaded: false };
    image.addEventListener("load", function () { record.loaded = true; });
    image.src = asset.path;
    animations.push(record);
    wrapper.appendChild(canvas);
    wrapper.appendChild(openLink);
    return wrapper;
  }

  function imageVisual(asset, openLink) {
    var wrapper = makeElement("div", "asset-card__visual");
    var image = document.createElement("img");
    image.src = asset.path;
    image.alt = asset.purpose;
    image.loading = "lazy";
    image.decoding = "async";
    wrapper.appendChild(image);
    wrapper.appendChild(openLink);
    return wrapper;
  }

  function metadataRow(list, label, value) {
    list.appendChild(makeElement("dt", "", label));
    list.appendChild(makeElement("dd", "", value));
  }

  function assetCard(asset) {
    var directory = directoryOf(asset);
    var wide = directory === "concept" || asset.category.indexOf("background") >= 0;
    var card = makeElement("article", "asset-card" + (wide ? " asset-card--wide" : ""));
    var openLink = makeElement("a", "asset-card__open", "查看 " + asset.id + " 原圖");
    openLink.href = asset.path;
    openLink.target = "_blank";
    openLink.rel = "noopener";
    card.appendChild(asset.animation ? animationVisual(asset, openLink) : imageVisual(asset, openLink));

    var body = makeElement("div", "asset-card__body");
    var topLine = makeElement("div", "asset-card__topline");
    topLine.appendChild(makeElement("h2", "", asset.id));
    topLine.appendChild(makeElement("span", "badge", directory));
    body.appendChild(topLine);
    body.appendChild(makeElement("p", "", asset.purpose));

    var details = document.createElement("dl");
    metadataRow(details, "尺寸", asset.width + " × " + asset.height + " · " + asset.mode);
    metadataRow(details, "體積", formatBytes(asset.bytes));
    metadataRow(details, "分類", asset.category);
    metadataRow(details, "來源", asset.origin);
    if (asset.theme) metadataRow(details, "主題", asset.theme);
    if (asset.animation) metadataRow(details, "動畫", asset.animation.frames + " frames · " + asset.animation.fps + " fps");
    metadataRow(details, "SHA", asset.sha256.slice(0, 16) + "…");
    body.appendChild(details);
    card.appendChild(body);
    return card;
  }

  function renderGallery() {
    animations = [];
    gallery.replaceChildren();
    var query = search.value.trim().toLocaleLowerCase();
    var selected = manifest.assets.filter(function (asset) {
      if (activeDirectory !== "all" && directoryOf(asset) !== activeDirectory) return false;
      if (!query) return true;
      return [asset.id, asset.path, asset.category, asset.theme || "", asset.purpose].join(" ").toLocaleLowerCase().indexOf(query) >= 0;
    });
    selected.forEach(function (asset) { gallery.appendChild(assetCard(asset)); });
    empty.hidden = selected.length !== 0;
    resultLine.textContent = "顯示 " + selected.length + " / " + manifest.assets.length + " 張素材";
  }

  function animate(time) {
    animations.forEach(function (record) {
      if (!record.loaded) return;
      var meta = record.asset.animation;
      var frame = Math.floor(time / 1000 * meta.fps) % meta.frames;
      var sx = frame % meta.columns * meta.frameWidth;
      var sy = Math.floor(frame / meta.columns) * meta.frameHeight;
      var context = record.canvas.getContext("2d");
      context.clearRect(0, 0, record.canvas.width, record.canvas.height);
      context.drawImage(record.image, sx, sy, meta.frameWidth, meta.frameHeight, 0, 0, record.canvas.width, record.canvas.height);
    });
    window.requestAnimationFrame(animate);
  }

  search.addEventListener("input", renderGallery);
  renderSummary();
  renderFilters();
  renderGallery();
  window.requestAnimationFrame(animate);
}());
