/** MapLibre + DOM snapshot of StorymapCanvas layout tokens (not React, not a Pages quirk). */

import { publicBasemapTiles, publicVectorBasemapStyleUrl } from "@/lib/static-site-export/public-basemaps";

export function staticExportViewerJs(): string {
  const js = `
(function () {
  var pubEl = document.getElementById("publication");
  if (!pubEl) return;
  var pub = JSON.parse(pubEl.textContent || "{}");
  var typeScale = 1;
  var TILES = ${JSON.stringify(publicBasemapTiles())};
  var OFM = {
    positron: ${JSON.stringify(publicVectorBasemapStyleUrl("positron"))},
    "dark-matter": ${JSON.stringify(publicVectorBasemapStyleUrl("dark-matter"))}
  };
  var cartoKey = String((pub.basemap && pub.basemap.cartoApiKey) || "").trim();
  var CARTO = {
    positron: "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json",
    "dark-matter": "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json"
  };
  function vectorStyleUrl(id) {
    if (id === "satellite" || id === "terrain") return null;
    if (cartoKey) {
      var base = CARTO[id] || CARTO.positron;
      return base + (base.indexOf("?") >= 0 ? "&" : "?") + "key=" + encodeURIComponent(cartoKey);
    }
    return OFM[id] || OFM.positron;
  }
  function normalizeBasemap(id) {
    var raw = String(id || "positron").toLowerCase();
    if (raw.indexOf("satellite") >= 0) return "satellite";
    if (raw.indexOf("terrain") >= 0) return "terrain";
    if (raw.indexOf("dark") >= 0) return "dark-matter";
    return "positron";
  }
  function tileUrl(id) {
    var raw = normalizeBasemap(id);
    return TILES[raw];
  }
  function emphasizeAdminBoundaries(map) {
    if (map.getLayer("boundary_state")) {
      try {
        map.setPaintProperty("boundary_state", "line-dasharray", [1, 0]);
        map.setPaintProperty("boundary_state", "line-width", ["interpolate", ["linear"], ["zoom"], 3, 0.35, 5, 0.5, 12, 0.75]);
      } catch (e) {}
    }
    if (!map.getLayer("boundary_3")) return;
    try {
      map.setFilter("boundary_3", ["all",
        [">=", ["get", "admin_level"], 3],
        ["<=", ["get", "admin_level"], 4],
        ["!=", ["get", "maritime"], 1],
        ["!=", ["get", "disputed"], 1],
        ["!", ["has", "claimed_by"]]
      ]);
      map.setLayerZoomRange("boundary_3", 3, 24);
      map.setPaintProperty("boundary_3", "line-color", "#5c5c5c");
      map.setPaintProperty("boundary_3", "line-opacity", 1);
      map.setPaintProperty("boundary_3", "line-dasharray", [1, 0]);
      map.setPaintProperty("boundary_3", "line-width", ["interpolate", ["linear"], ["zoom"], 3, 0.35, 5, 0.5, 8, 0.6, 11, 0.7]);
      if (map.getLayer("boundary_2")) {
        map.setPaintProperty("boundary_2", "line-color", "#404040");
        map.setPaintProperty("boundary_2", "line-opacity", 1);
        map.setPaintProperty("boundary_2", "line-dasharray", [1, 0]);
        map.setPaintProperty("boundary_2", "line-width", ["interpolate", ["linear"], ["zoom"], 2, 0.45, 5, 0.65, 12, 1]);
      }
      if (!map.getLayer("boundary_county")) {
        map.addLayer({
          id: "boundary_county",
          type: "line",
          source: "openmaptiles",
          "source-layer": "boundary",
          minzoom: 8,
          filter: ["all",
            [">=", ["get", "admin_level"], 5],
            ["<=", ["get", "admin_level"], 6],
            ["!=", ["get", "maritime"], 1],
            ["!=", ["get", "disputed"], 1],
            ["!", ["has", "claimed_by"]]
          ],
          paint: {
            "line-color": "hsl(0,0%,62%)",
            "line-dasharray": [1, 0],
            "line-width": ["interpolate", ["linear"], ["zoom"], 8, 0.35, 11, 0.5]
          }
        }, map.getLayer("boundary_2") ? "boundary_2" : undefined);
      }
    } catch (e) {}
  }
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
  function nlHtml(s) {
    return esc(s).replace(/\\n/g, "<br/>").replace(/\\u2028/g, "<br/>");
  }
  function cssEsc(s) {
    return esc(s).replace(/'/g, "\\\\'");
  }
  function textWithRuns(content, runs) {
    content = String(content || "");
    if (!runs || !runs.length) return esc(content).replace(/\\n/g, "<br/>").replace(/\\u2028/g, "<br/>");
    var seenCiteIds = {};
    var pts = { 0: true };
    pts[content.length] = true;
    runs.forEach(function (r) {
      if (r.start > 0 && r.start < content.length) pts[r.start] = true;
      if (r.end > 0 && r.end < content.length) pts[r.end] = true;
    });
    var sorted = Object.keys(pts).map(Number).sort(function (a, b) { return a - b; });
    var html = "";
    for (var i = 0; i < sorted.length - 1; i++) {
      var a = sorted[i], b = sorted[i + 1];
      var slice = content.slice(a, b);
      var run = (runs || []).find(function (r) { return a >= r.start && a < r.end; });
      var inner = esc(slice).replace(/\\n/g, "<br/>").replace(/\\u2028/g, "<br/>");
      if (!run) { html += inner; continue; }
      var role = run.citationRole || "";
      var isQuote = role === "quote";
      var isPara = role === "paraphrase";
      var isEntry = role === "entry";
      var isCsv = Boolean(run.csvSourceId);
      var isMark = Boolean(run.citationId) && !isQuote && !isPara && !isEntry && !isCsv;
      if (!isMark && role === "mark") isMark = true;
      var isFn = isMark && /^\\d+$/.test(slice);
      var cls = [];
      if (isCsv) cls.push("csv-chip");
      else if (isQuote) cls.push("cite-quote");
      else if (isPara) cls.push("cite-paraphrase");
      else if (isMark) cls.push("cite-mark");
      if (isFn) cls.push("fn");
      if (!isCsv && run.href && !isQuote && !isPara && !isEntry && !isMark) cls.push("link");
      if (isEntry && (run.underline || run.href)) cls.push("link");
      var style = "";
      if (run.fontSize) {
        var pt = Number(run.fontSize) * typeScale;
        if (isFinite(pt) && pt > 0) style += "font-size:" + (Math.round(pt * 10) / 10) + "pt;";
      }
      if (run.color && !isQuote && !isPara && !isMark && !isCsv) style += "color:" + esc(run.color) + ";";
      if (run.fontWeight) style += "font-weight:" + esc(run.fontWeight) + ";";
      if (run.fontStyle && !isQuote && !isPara) style += "font-style:" + esc(run.fontStyle) + ";";
      if (run.underline && !isQuote && !isPara && !isFn && !isCsv) style += "text-decoration:underline;";
      if (run.highlight && run.highlight !== "#ffffff") style += "background:" + esc(run.highlight) + ";";
      var hrefVal = "";
      if (isCsv && run.href) hrefVal = String(run.href);
      else if (isMark && run.href && String(run.href).indexOf("#sm-cite-") === 0) hrefVal = String(run.href);
      else if (isMark && run.citationId) hrefVal = "#sm-cite-" + esc(run.citationId);
      else if (run.href && !isQuote && !isPara && !isCsv) hrefVal = String(run.href);
      var tag = hrefVal ? "a" : "span";
      var href = hrefVal
        ? ' href="' + esc(hrefVal) + '"' + (hrefVal.charAt(0) === "#" ? "" : (isCsv ? " download" : ' target="_blank" rel="noopener"'))
        : "";
      var idAttr = "";
      if (isEntry && run.citationId && !seenCiteIds[run.citationId]) {
        seenCiteIds[run.citationId] = true;
        idAttr = ' id="sm-cite-' + esc(run.citationId) + '"';
      }
      html += "<" + tag + href + idAttr + (cls.length ? ' class="' + cls.join(" ") + '"' : "") +
        (style ? ' style="' + style + '"' : "") + ">" + inner + "</" + tag + ">";
    }
    return html;
  }
  function humanizeField(name) {
    var raw = String(name || "").replace(/^b_/i, "");
    raw = raw.replace(/[_-]+/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2").trim();
    if (!raw) return String(name || "");
    return raw.replace(/\\b\\w/g, function (c) { return c.toUpperCase(); });
  }
  function inspectEntries(props, fieldKeys) {
    var out = [];
    if (!props && !(fieldKeys && fieldKeys.length)) return out;
    var keys = fieldKeys && fieldKeys.length ? fieldKeys.slice() : Object.keys(props || {});
    var seen = {};
    keys.forEach(function (k) { seen[k] = true; });
    Object.keys(props || {}).forEach(function (k) {
      if (!seen[k]) keys.push(k);
    });
    keys.forEach(function (k) {
      if (!k || k.indexOf("__") === 0) return;
      var v = props ? props[k] : undefined;
      var text = (v == null || v === "") ? "—" : String(v);
      out.push({ key: k, label: humanizeField(k), value: text, empty: v == null || v === "" });
    });
    var nameRe = /(name|title|facility|plant|site|label)$/i;
    out.sort(function (a, b) {
      var an = nameRe.test(a.key) ? 0 : 1;
      var bn = nameRe.test(b.key) ? 0 : 1;
      if (an !== bn) return an - bn;
      return 0;
    });
    return out;
  }
  function inspectTitle(entries, fallback) {
    var hit = entries.find(function (e) {
      return !e.empty && /(name|title|facility|plant|site|label)$/i.test(e.key);
    });
    return (hit && hit.value) || fallback || "Feature";
  }
  // Keep in lockstep with apps/web/src/lib/inspect-field-value.ts
  function toSafeHttpUrl(raw) {
    var t = String(raw || "").trim();
    if (!t) return null;
    var withProto = /^https?:\\/\\//i.test(t) ? t : /^www\\./i.test(t) ? "https://" + t : "";
    if (!withProto) return null;
    try {
      var u = new URL(withProto);
      if (u.protocol !== "http:" && u.protocol !== "https:") return null;
      return u.href;
    } catch (err) {
      return null;
    }
  }
  function parseInspectLine(line) {
    var parts = [];
    var re = /https?:\\/\\/[^\\s<>"']+|www\\.[^\\s<>"']+/gi;
    var last = 0;
    var m;
    while ((m = re.exec(line))) {
      if (m.index > last) parts.push({ kind: "text", text: line.slice(last, m.index) });
      var token = m[0];
      var trail = "";
      var tm = token.match(/[.,;:!?)\\]]+$/);
      if (tm) { trail = tm[0]; token = token.slice(0, -trail.length); }
      var href = toSafeHttpUrl(token);
      if (href) {
        parts.push({ kind: "url", text: token, href: href });
        if (trail) parts.push({ kind: "text", text: trail });
      } else {
        parts.push({ kind: "text", text: m[0] });
      }
      last = m.index + m[0].length;
    }
    if (last < line.length) parts.push({ kind: "text", text: line.slice(last) });
    return parts;
  }
  function parseInspectValue(raw) {
    if (raw == null || raw === "") {
      return { empty: true, hasUrl: false, multiline: false, lines: [], raw: "" };
    }
    var text = String(raw);
    var lines = text.split(/\\r\\n|\\n|\\u2028/).map(parseInspectLine);
    var hasUrl = lines.some(function (line) {
      return line.some(function (p) { return p.kind === "url"; });
    });
    return { empty: false, hasUrl: hasUrl, multiline: lines.length > 1, lines: lines, raw: text };
  }
  function inspectValueHtml(raw) {
    var view = parseInspectValue(raw);
    if (view.empty) return '<span class="map-inspect-v-text">—</span>';
    var linesHtml = view.lines.map(function (parts) {
      var inner = parts.length
        ? parts.map(function (p) {
            if (p.kind === "url") {
              return '<a class="map-inspect-link" href="' + esc(p.href) +
                '" target="_blank" rel="noopener noreferrer">' + esc(p.text) + "</a>";
            }
            return esc(p.text);
          }).join("")
        : "&nbsp;";
      return '<span class="map-inspect-line">' + inner + "</span>";
    }).join("");
    var copyBtn = view.hasUrl
      ? ""
      : '<button type="button" class="map-inspect-copy" data-copy="' +
        encodeURIComponent(view.raw) +
        '" title="Copy value" aria-label="Copy value">' +
        '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 16 16" aria-hidden="true"><rect x="5.5" y="5" width="8" height="9" rx="1.2"/><path d="M3.5 11V4.2A1.7 1.7 0 0 1 5.2 2.5H10"/></svg>' +
        "</button>";
    return '<span class="map-inspect-v">' + linesHtml + "</span>" + copyBtn;
  }
  function bindInspectActions(body) {
    if (!body) return;
    Array.prototype.forEach.call(body.querySelectorAll(".map-inspect-copy"), function (btn) {
      btn.addEventListener("click", function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        var t = "";
        try { t = decodeURIComponent(btn.getAttribute("data-copy") || ""); } catch (err) {}
        if (!t) return;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(t);
        }
      });
    });
    Array.prototype.forEach.call(body.querySelectorAll(".map-inspect-link"), function (a) {
      a.addEventListener("click", function (ev) { ev.stopPropagation(); });
    });
  }
  // Keep in lockstep with apps/web/src/lib/feature-card-template.ts
  function fieldNameMatches(name, pattern) {
    var n = String(name);
    var p = String(pattern || "");
    if (p.indexOf("*") < 0 && p.indexOf("?") < 0) return n === p;
    var i = 0, j = 0, star = -1, mark = -1;
    while (i < n.length) {
      if (j < p.length && (p.charAt(j) === "?" || p.charAt(j) === n.charAt(i))) {
        i++; j++;
      } else if (j < p.length && p.charAt(j) === "*") {
        star = j; mark = i; j++;
      } else if (star >= 0) {
        j = star + 1; mark++; i = mark;
      } else return false;
    }
    while (j < p.length && p.charAt(j) === "*") j++;
    return j === p.length;
  }
  function cardUnitSuffix(units) {
    if (!units) return "";
    return String(units).charAt(0) === "%" ? String(units) : " " + units;
  }
  function formatCardValue(value, spec) {
    if (value == null || value === "") return "—";
    var format = (spec && spec.format) || "raw";
    if (format === "raw") return String(value);
    var n = typeof value === "number" ? value : Number(String(value).trim());
    if (!isFinite(n)) return String(value);
    var decimals = spec && spec.decimals != null ? spec.decimals : (format === "integer" || format === "percent" ? 0 : 2);
    var shown = format === "percent" ? n * 100 : n;
    var suffix = format === "percent"
      ? (spec && spec.units ? cardUnitSuffix(spec.units) : "%")
      : cardUnitSuffix(spec && spec.units);
    return shown.toLocaleString(undefined, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    }) + suffix;
  }
  function humanizeCardField(name) {
    var raw = String(name || "").replace(/^b_/i, "").replace(/[_-]+/g, " ").trim();
    if (!raw) return String(name || "");
    return raw.replace(/\\b\\w/g, function (c) { return c.toUpperCase(); });
  }
  function cardLabel(key, spec) {
    if (spec && spec.label && !spec.pattern) return spec.label;
    if (spec && spec.label) return String(spec.label).split("{field}").join(humanizeCardField(key));
    return humanizeCardField(key);
  }
  function expandCardItems(items, props) {
    var keys = Object.keys(props || {}).filter(function (k) { return k && k.indexOf("__") !== 0; });
    var out = [];
    var seen = {};
    (items || []).forEach(function (spec) {
      if (!spec) return;
      var matched = [];
      if (spec.pattern) {
        keys.forEach(function (k) { if (fieldNameMatches(k, spec.pattern)) matched.push(k); });
      } else if (spec.field && Object.prototype.hasOwnProperty.call(props, spec.field)) {
        matched.push(spec.field);
      }
      matched.forEach(function (k) {
        if (seen[k]) return;
        seen[k] = true;
        out.push({ key: k, spec: spec });
      });
    });
    return out;
  }
  function fillCardText(text, props) {
    return String(text || "").replace(/\\{([A-Za-z0-9_]+)\\}/g, function (token, name) {
      if (!props || !Object.prototype.hasOwnProperty.call(props, name)) return "—";
      var value = props[name];
      return value == null || value === "" ? "—" : String(value);
    });
  }
  function cardBarGeom(value, scale, min, max) {
    if (scale === "symmetric") {
      var extent = Math.max(Math.abs(min), Math.abs(max), Math.abs(value), 1e-9);
      var half = Math.max(-1, Math.min(1, value / extent)) * 0.5;
      if (half >= 0) return { start: 0.5, width: half };
      return { start: 0.5 + half, width: -half };
    }
    var span = max - min;
    var t = span === 0 ? 0 : (value - min) / span;
    return { start: 0, width: Math.max(0, Math.min(1, t)) };
  }
  function renderCardTemplate(template, props, layerTitle) {
    if (!template || !Array.isArray(template.blocks)) return null;
    if (!template.blocks.length && !template.headerField && !template.subheaderField) return null;
    var header = template.headerField ? props[template.headerField] : null;
    var title = header != null && String(header).trim() ? String(header) : (layerTitle || "Feature");
    var subRaw = template.subheaderField ? props[template.subheaderField] : null;
    var sub = subRaw != null && String(subRaw).trim() ? String(subRaw) : "";
    var html = "";
    template.blocks.forEach(function (block) {
      if (!block) return;
      if (block.type === "fields") {
        expandCardItems(block.items, props).forEach(function (row) {
          html += '<div class="map-inspect-row"><span class="map-inspect-k">' + esc(cardLabel(row.key, row.spec)) +
            '</span><span class="map-inspect-v"><span class="map-inspect-line">' +
            esc(formatCardValue(props[row.key], row.spec)) + "</span></span></div>";
        });
      } else if (block.type === "bars") {
        var barRows = expandCardItems(block.items, props);
        var dataExtent = 1e-9;
        barRows.forEach(function (row) {
          var v = typeof props[row.key] === "number" ? props[row.key] : Number(String(props[row.key] == null ? "" : props[row.key]).trim());
          if (isFinite(v)) dataExtent = Math.max(dataExtent, Math.abs(v));
        });
        var sym = block.scale === "symmetric";
        var lo = sym ? (block.min == null ? -dataExtent : Number(block.min)) : (block.min == null ? 0 : Number(block.min));
        var hi = sym ? (block.max == null ? dataExtent : Number(block.max)) : (block.max == null ? 100 : Number(block.max));
        barRows.forEach(function (row) {
          var n = typeof props[row.key] === "number" ? props[row.key] : Number(String(props[row.key] == null ? "" : props[row.key]).trim());
          var geom = isFinite(n) ? cardBarGeom(n, sym ? "symmetric" : "fixed", lo, hi) : { start: 0, width: 0 };
          var shown = row.spec && row.spec.format
            ? formatCardValue(props[row.key], row.spec)
            : formatCardValue(props[row.key], { format: "number", decimals: row.spec && row.spec.decimals != null ? row.spec.decimals : 0, units: row.spec && row.spec.units });
          html += '<div class="map-inspect-bar-row"><span class="map-inspect-k">' + esc(cardLabel(row.key, row.spec)) +
            '</span><span class="map-inspect-bar' + (sym ? " is-sym" : "") +
            '"><span class="map-inspect-bar-fill" style="left:' + (geom.start * 100) + '%;width:' + (geom.width * 100) +
            '%"></span></span><span class="map-inspect-bar-n">' + esc(shown) + "</span></div>";
        });
      } else if (block.type === "list") {
        var raw = props[block.field] == null ? "" : String(props[block.field]);
        var parts = raw.split(block.delimiter || ",").map(function (part) { return part.trim(); }).filter(Boolean);
        if (!parts.length) return;
        html += '<p class="map-inspect-k">' + esc(block.label || humanizeCardField(block.field)) + '</p><ul class="map-inspect-list">' +
          parts.map(function (part) { return "<li>" + esc(part) + "</li>"; }).join("") + "</ul>";
      } else if (block.type === "text" && block.text) {
        html += '<p class="map-inspect-text">' + esc(fillCardText(block.text, props)) + "</p>";
      }
    });
    return { title: title, subheader: sub, html: html || '<p class="map-inspect-v-text">No matching fields</p>' };
  }
  function setInspectCard(card, layerTitle, props, fieldKeys, template) {
    if (!card) return;
    var drawn = renderCardTemplate(template, props || {}, layerTitle);
    if (drawn) {
      var titleEl = card.querySelector(".map-inspect-title");
      var layerEl = card.querySelector(".map-inspect-layer");
      var body = card.querySelector(".map-inspect-body");
      if (titleEl) titleEl.textContent = drawn.title;
      if (layerEl) {
        var under = drawn.subheader || (drawn.title === layerTitle ? "" : layerTitle) || "";
        layerEl.textContent = under;
        layerEl.hidden = !under;
      }
      if (body) body.innerHTML = drawn.html;
      card.hidden = false;
      return;
    }
    var entries = inspectEntries(props, fieldKeys);
    var titleEl = card.querySelector(".map-inspect-title");
    var layerEl = card.querySelector(".map-inspect-layer");
    var body = card.querySelector(".map-inspect-body");
    if (titleEl) titleEl.textContent = inspectTitle(entries, layerTitle);
    if (layerEl) {
      layerEl.textContent = layerTitle || "";
      layerEl.hidden = !layerTitle;
    }
    if (body) {
      if (!entries.length) {
        body.innerHTML = '<p class="map-inspect-v-text">No attributes</p>';
      } else {
        body.innerHTML = entries.map(function (e) {
          var view = parseInspectValue(e.empty ? "" : e.value);
          var rowCls = "map-inspect-row" + (view.multiline || view.hasUrl ? " is-multi" : "");
          return '<div class="' + rowCls + '"><span class="map-inspect-k">' + esc(e.label) +
            "</span>" + inspectValueHtml(e.empty ? "" : e.value) + "</div>";
        }).join("");
        bindInspectActions(body);
      }
    }
    card.hidden = false;
  }
  // Below this width the feature table and the map key would cover each other,
  // so opening one closes the other.
  function tooNarrowForBoth(shell) {
    return !!shell && shell.clientWidth < 620;
  }
  function closeLegendFor(card) {
    var shell = card && card.parentNode;
    if (!tooNarrowForBoth(shell)) return;
    var open = shell.querySelector(".map-legend-wrap.open .map-legend-btn");
    if (open) open.click();
  }
  function hideInspectCard(card) {
    if (card) card.hidden = true;
  }
  function lookupOverlayProps(ov, hit) {
    var props = (hit && hit.properties) || {};
    var feats = (ov && ov.data && ov.data.features) || [];
    var idx = props.__i;
    if (idx == null && hit && hit.id != null) idx = hit.id;
    idx = Number(idx);
    if (isFinite(idx) && feats[idx] && feats[idx].properties) {
      return feats[idx].properties;
    }
    if (hit && hit.id != null) {
      for (var i = 0; i < feats.length; i++) {
        if (feats[i].id === hit.id && feats[i].properties) return feats[i].properties;
      }
    }
    return props;
  }
  function pickExportFeature(map, point, overlays) {
    var pad = 8;
    for (var i = (overlays || []).length - 1; i >= 0; i--) {
      var ov = overlays[i];
      if (!ov || ov.visible === false || ov.kind === "markers") continue;
      var sid = "ov-" + i;
      var poly = [];
      if (map.getLayer(sid + "-fill")) poly.push(sid + "-fill");
      if (map.getLayer(sid + "-line")) poly.push(sid + "-line");
      if (poly.length) {
        var hits = map.queryRenderedFeatures(point, { layers: poly });
        if (hits.length) {
          return { overlay: ov, properties: lookupOverlayProps(ov, hits[0]) };
        }
      }
      if (map.getLayer(sid + "-pt")) {
        var box = [[point.x - pad, point.y - pad], [point.x + pad, point.y + pad]];
        // The dot under the pointer wins; the margin only helps with near misses.
        var ph = map.queryRenderedFeatures(point, { layers: [sid + "-pt"] });
        if (!ph.length) ph = map.queryRenderedFeatures(box, { layers: [sid + "-pt"] });
        if (ph.length) {
          return { overlay: ov, properties: lookupOverlayProps(ov, ph[0]) };
        }
      }
    }
    return null;
  }
  function overlayPaint(ov) {
    var color = ov.color || "#0f766e";
    var p = ov.paint || {};
    return {
      fill: p.fill || { "fill-color": color, "fill-opacity": 0.35 },
      line: p.line || { "line-color": color, "line-width": 1.5 },
      circle: p.circle || { "circle-color": color, "circle-radius": 5 },
      silhouette: p.silhouette || null
    };
  }
  function addSmoothGlow(map, sourceId, spec) {
    var paths = { lines: [], shapes: [], points: [] };
    var dirty = true;
    var key = "";
    var rev = 0;
    var gpu = null;
    var mask = document.createElement("canvas").getContext("2d");
    var out = document.createElement("canvas").getContext("2d");
    function tol(zoom) {
      var px = zoom < 8 ? 3.2 : zoom < 12 ? 2 : 1.15;
      return (360 / (256 * Math.pow(2, zoom))) * px;
    }
    function pushPt(flat, lng, lat, limit, cosLat) {
      if (!isFinite(lng) || !isFinite(lat)) return;
      var n = flat.length;
      if (n < 2) { flat.push(lng, lat); return; }
      var dx = (lng - flat[n - 2]) / Math.max(cosLat, 0.2);
      var dy = lat - flat[n - 1];
      if (dx * dx + dy * dy >= limit * limit) flat.push(lng, lat);
    }
    function buildFlat(coords, limit, close) {
      if (!coords || coords.length < 2) return null;
      var flat = [];
      var lat0 = Number(coords[0] && coords[0][1]);
      var cosLat = Math.cos(((isFinite(lat0) ? lat0 : 0) * Math.PI) / 180);
      for (var i = 0; i < coords.length; i++) {
        pushPt(flat, Number(coords[i][0]), Number(coords[i][1]), limit, cosLat);
        if (flat.length > 20000) break;
      }
      if (flat.length < 4) return null;
      if (close && (flat[flat.length - 2] !== flat[0] || flat[flat.length - 1] !== flat[1])) {
        flat.push(flat[0], flat[1]);
      }
      return flat;
    }
    function addLine(coords, limit) {
      var flat = buildFlat(coords, limit, false);
      if (flat) paths.lines.push(flat);
    }
    function addShape(rings, limit) {
      var shape = [];
      (rings || []).forEach(function (ring) {
        var flat = buildFlat(ring, limit, true);
        if (flat) shape.push(flat);
      });
      if (shape.length) paths.shapes.push(shape);
    }
    function walk(geom, limit) {
      if (!geom || paths.lines.length + paths.shapes.length > 8000) return;
      var t = geom.type;
      var c = geom.coordinates;
      if (t === "Point") paths.points.push(Number(c[0]), Number(c[1]));
      else if (t === "MultiPoint") c.forEach(function (p) { paths.points.push(Number(p[0]), Number(p[1])); });
      else if (t === "LineString") addLine(c, limit);
      else if (t === "MultiLineString") c.forEach(function (line) { addLine(line, limit); });
      else if (t === "Polygon") addShape(c, limit);
      else if (t === "MultiPolygon") c.forEach(function (poly) { addShape(poly, limit); });
      else if (t === "GeometryCollection") (geom.geometries || []).forEach(function (g) { walk(g, limit); });
    }
    function refresh() {
      dirty = false;
      rev += 1;
      paths = { lines: [], shapes: [], points: [] };
      var features = [];
      try { features = map.querySourceFeatures(sourceId) || []; } catch (e) { features = []; }
      var limit = tol(map.getZoom());
      var seen = {};
      features.forEach(function (f) {
        if (f.id != null && seen[String(f.id)]) return;
        if (f.id != null) seen[String(f.id)] = 1;
        walk(f.geometry, limit);
      });
    }
    map.on("sourcedata", function (e) { if (e.sourceId === sourceId) dirty = true; });
    map.addLayer({
      id: sourceId + "-glow",
      type: "custom",
      renderingMode: "2d",
      render: function (gl) {
        if (!spec || spec.opacity <= 0 || !mask || !out) return;
        var zoom = map.getZoom();
        var bucket = Math.round(zoom * 2) / 2;
        if (dirty || refresh.bucket !== bucket) {
          refresh.bucket = bucket;
          refresh();
        }
        var cssW = gl.canvas.clientWidth || gl.canvas.width;
        var cssH = gl.canvas.clientHeight || gl.canvas.height;
        if (cssW < 2 || cssH < 2) return;
        var dpr = gl.canvas.width / cssW;
        var center = map.getCenter();
        var stamp = [cssW, cssH, zoom.toFixed(3), center.lng.toFixed(4), center.lat.toFixed(4), rev, paths.lines.length, paths.shapes.length, paths.points.length, spec.opacity, spec.spread, spec.blur, spec.color].join(":");
        if (stamp !== key) {
          key = stamp;
          var t = Math.max(0, Math.min(1, (zoom - 5) / 11));
          var reach = Math.max(4, spec.spread) * (1 - t * 0.08);
          var core = reach * 2;
          var feather = Math.max(3, Math.min(8, spec.blur * (1 + t * 0.2)));
          var w = Math.max(1, Math.round(cssW * dpr));
          var h = Math.max(1, Math.round(cssH * dpr));
          mask.canvas.width = w; mask.canvas.height = h;
          out.canvas.width = w; out.canvas.height = h;
          mask.setTransform(dpr, 0, 0, dpr, 0, 0);
          mask.clearRect(0, 0, cssW, cssH);
          mask.lineCap = "round"; mask.lineJoin = "round";
          mask.strokeStyle = "#fff"; mask.fillStyle = "#fff"; mask.lineWidth = core;
          function trace(path, flat) {
            var started = false;
            for (var i = 0; i < flat.length; i += 2) {
              var pt = map.project([flat[i], flat[i + 1]]);
              if (!started) { path.moveTo(pt.x, pt.y); started = true; }
              else path.lineTo(pt.x, pt.y);
            }
          }
          if (spec.lines !== false) {
            var stroke = new Path2D();
            paths.lines.forEach(function (flat) { trace(stroke, flat); });
            paths.shapes.forEach(function (rings) {
              rings.forEach(function (flat) { trace(stroke, flat); });
            });
            mask.stroke(stroke);
            mask.globalCompositeOperation = "destination-out";
            paths.shapes.forEach(function (rings) {
              var fill = new Path2D();
              rings.forEach(function (flat) { trace(fill, flat); });
              mask.fill(fill, "evenodd");
            });
            mask.globalCompositeOperation = "source-over";
          }
          if (spec.points) {
            var radius = (spec.pointRadius || 5) + reach;
            var dots = [];
            mask.beginPath();
            for (var p = 0; p < paths.points.length; p += 2) {
              var dot = map.project([paths.points[p], paths.points[p + 1]]);
              dots.push(dot);
              mask.moveTo(dot.x + radius, dot.y);
              mask.arc(dot.x, dot.y, radius, 0, Math.PI * 2);
            }
            mask.fill();
            var inner = spec.pointRadius || 5;
            if (inner > 0 && dots.length) {
              mask.globalCompositeOperation = "destination-out";
              mask.beginPath();
              dots.forEach(function (dot) {
                mask.moveTo(dot.x + inner, dot.y);
                mask.arc(dot.x, dot.y, inner, 0, Math.PI * 2);
              });
              mask.fill();
              mask.globalCompositeOperation = "source-over";
            }
          }
          out.setTransform(dpr, 0, 0, dpr, 0, 0);
          out.clearRect(0, 0, cssW, cssH);
          out.save();
          out.filter = "blur(" + feather + "px)";
          out.drawImage(mask.canvas, 0, 0, cssW, cssH);
          out.filter = "none";
          out.globalCompositeOperation = "source-in";
          out.globalAlpha = spec.opacity;
          out.fillStyle = spec.color || "#93c5fd";
          out.fillRect(0, 0, cssW, cssH);
          out.restore();
        }
        if (!gpu) {
          var is2 = typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext;
          var vsSrc = is2
            ? "#version 300 es\\nin vec2 a_pos;in vec2 a_uv;out vec2 v_uv;void main(){v_uv=a_uv;gl_Position=vec4(a_pos,0.0,1.0);}"
            : "attribute vec2 a_pos;attribute vec2 a_uv;varying vec2 v_uv;void main(){v_uv=a_uv;gl_Position=vec4(a_pos,0.0,1.0);}";
          var fsSrc = is2
            ? "#version 300 es\\nprecision mediump float;uniform sampler2D u_tex;in vec2 v_uv;out vec4 fragColor;void main(){vec4 c=texture(u_tex,v_uv);fragColor=vec4(c.rgb*c.a,c.a);}"
            : "precision mediump float;uniform sampler2D u_tex;varying vec2 v_uv;void main(){vec4 c=texture2D(u_tex,v_uv);gl_FragColor=vec4(c.rgb*c.a,c.a);}";
          var vs = gl.createShader(gl.VERTEX_SHADER);
          var fs = gl.createShader(gl.FRAGMENT_SHADER);
          gl.shaderSource(vs, vsSrc); gl.compileShader(vs);
          gl.shaderSource(fs, fsSrc); gl.compileShader(fs);
          var prog = gl.createProgram();
          gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
          if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
          var buf = gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER, buf);
          gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,0,0, 1,-1,1,0, -1,1,0,1, 1,1,1,1]), gl.STATIC_DRAW);
          var tex = gl.createTexture();
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          var vao = null;
          if (is2) {
            vao = gl.createVertexArray();
            gl.bindVertexArray(vao);
            var p0 = gl.getAttribLocation(prog, "a_pos");
            var u0 = gl.getAttribLocation(prog, "a_uv");
            gl.enableVertexAttribArray(p0); gl.enableVertexAttribArray(u0);
            gl.vertexAttribPointer(p0, 2, gl.FLOAT, false, 16, 0);
            gl.vertexAttribPointer(u0, 2, gl.FLOAT, false, 16, 8);
            gl.bindVertexArray(null);
          }
          gpu = { prog: prog, buf: buf, tex: tex, vao: vao, is2: is2 };
        }
        var depth = gl.isEnabled(gl.DEPTH_TEST);
        gl.disable(gl.DEPTH_TEST);
        gl.bindTexture(gl.TEXTURE_2D, gpu.tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, out.canvas);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
        gl.useProgram(gpu.prog);
        if (gpu.is2 && gpu.vao) gl.bindVertexArray(gpu.vao);
        else {
          gl.bindBuffer(gl.ARRAY_BUFFER, gpu.buf);
          var loc = gl.getAttribLocation(gpu.prog, "a_pos");
          var uv = gl.getAttribLocation(gpu.prog, "a_uv");
          gl.enableVertexAttribArray(loc); gl.enableVertexAttribArray(uv);
          gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 16, 0);
          gl.vertexAttribPointer(uv, 2, gl.FLOAT, false, 16, 8);
        }
        gl.uniform1i(gl.getUniformLocation(gpu.prog, "u_tex"), 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        if (gpu.is2) gl.bindVertexArray(null);
        if (depth) gl.enable(gl.DEPTH_TEST);
      }
    });
  }
  function layerZoom(ov) {
    var spec = {};
    if (typeof ov.vectorMinZoom === "number") spec.minzoom = ov.vectorMinZoom;
    if (typeof ov.vectorMaxZoom === "number") spec.maxzoom = ov.vectorMaxZoom;
    return spec;
  }

  function overlayBounds(overlays) {
    var b = new window.maplibregl.LngLatBounds();
    function reach(c) {
      if (!Array.isArray(c)) return;
      if (typeof c[0] === "number") b.extend([c[0], c[1]]);
      else c.forEach(reach);
    }
    try {
      (overlays || []).forEach(function (ov) {
        (ov && ov.data && ov.data.features || []).forEach(function (f) {
          var g = f.geometry;
          if (!g) return;
          (g.type === "GeometryCollection" ? g.geometries || [] : [g]).forEach(function (part) {
            reach(part.coordinates);
          });
        });
      });
    } catch (e) { return null; }
    return b.isEmpty() ? null : b;
  }
  function mountMap(el, spec) {
    if (!window.maplibregl || !el) return;
    var labels = spec.showLabels !== false;
    var id = normalizeBasemap(spec.basemap);
    var vectorStyle = vectorStyleUrl(id);
    var style = vectorStyle || {
      version: 8,
      sources: {
        basemap: {
          type: "raster",
          tiles: [tileUrl(id)],
          tileSize: 256,
          attribution: ""
        }
      },
      layers: [{ id: "basemap", type: "raster", source: "basemap" }]
    };
    var whole = spec.fit ? overlayBounds(spec.overlays) : null;
    var fitOptions = { padding: 32, maxZoom: 12, duration: 0 };
    // Starting on the data avoids a first look at the whole country.
    var map = new window.maplibregl.Map({
      container: el,
      bounds: whole || undefined,
      fitBoundsOptions: fitOptions,
      style: style,
      center: spec.center || [-98, 39],
      zoom: spec.zoom == null ? 3 : spec.zoom,
      attributionControl: false
    });
    map.addControl(new window.maplibregl.NavigationControl({ showCompass: false }), "top-right");
    if (spec.scaleBar) {
      map.addControl(new window.maplibregl.ScaleControl({ unit: "imperial" }), "bottom-right");
    }
    // A page opened in a background tab or a hidden frame has no size to fit to yet.
    if (whole && (el.clientWidth < 80 || el.clientHeight < 80)) {
      map.once("resize", function () { map.fitBounds(whole, fitOptions); });
    }
    if (el.parentNode) el.parentNode._giMap = map;
    fillMapLegend(el, spec.overlays);
    map.on("load", function () {
      if (vectorStyle) emphasizeAdminBoundaries(map);
      if (vectorStyle && labels === false) {
        (map.getStyle().layers || []).forEach(function (layer) {
          if (layer.type === "symbol") {
            try { map.setLayoutProperty(layer.id, "visibility", "none"); } catch (e) {}
          }
        });
      }
      // Place names stay readable above the data, as they do in the app.
      var firstLabel = vectorStyle
        ? (map.getStyle().layers || []).find(function (l) { return l.type === "symbol"; })
        : null;
      var labelId = firstLabel ? firstLabel.id : undefined;
      (spec.overlays || []).forEach(function (ov, idx) {
        if (!ov || ov.visible === false) return;
        var sid = "ov-" + idx;
        var tiles = ov.rasterTiles || (ov.imageServiceUrl ? [ov.imageServiceUrl] : null);
        if (tiles && tiles.length && (ov.kind === "image" || ov.kind === "raster")) {
          var opacity = ov.style && typeof ov.style.opacityMultiplier === "number"
            ? ov.style.opacityMultiplier
            : 0.85;
          map.addSource(sid, { type: "raster", tiles: tiles, tileSize: 256 });
          map.addLayer({
            id: sid + "-raster",
            type: "raster",
            source: sid,
            layout: { visibility: "visible" },
            paint: {
              "raster-opacity": opacity,
              "raster-resampling": ov.kind === "image" ? "linear" : "nearest"
            }
          }, labelId);
          return;
        }
        var vectorTiles = ov.vectorTiles;
        var packedCount = ov.data && ov.data.features ? ov.data.features.length : 0;
        if (vectorTiles && vectorTiles.length && !packedCount) {
          var vectorPaint = overlayPaint(ov);
          var minZoom = typeof ov.vectorMinZoom === "number" ? ov.vectorMinZoom : 0;
          var maxZoom = typeof ov.vectorMaxZoom === "number" ? ov.vectorMaxZoom : 24;
          var geometry = ov.vectorGeometry || "polygon";
          map.addSource(sid, {
            type: "vector",
            tiles: vectorTiles,
            minzoom: minZoom,
            maxzoom: 22
          });
          if (geometry === "polygon" || geometry === "mixed") {
            map.addLayer({
              id: sid + "-fill",
              type: "fill",
              source: sid,
              "source-layer": "features",
              minzoom: minZoom,
              maxzoom: maxZoom,
              filter: ["==", ["geometry-type"], "Polygon"],
              paint: vectorPaint.fill
            }, labelId);
          }
          if (geometry !== "point") {
            map.addLayer({
              id: sid + "-line",
              type: "line",
              source: sid,
              "source-layer": "features",
              minzoom: minZoom,
              maxzoom: maxZoom,
              paint: vectorPaint.line
            }, labelId);
          }
          if (geometry === "point" || geometry === "mixed") {
            map.addLayer({
              id: sid + "-pt",
              type: "circle",
              source: sid,
              "source-layer": "features",
              minzoom: minZoom,
              maxzoom: maxZoom,
              filter: ["==", ["geometry-type"], "Point"],
              paint: vectorPaint.circle
            }, labelId);
          }
          return;
        }
        if (!ov.data) return;
        var paints = overlayPaint(ov);
        try {
          map.addSource(sid, { type: "geojson", data: ov.data, promoteId: "__i" });
        } catch (err) {
          map.addSource(sid, { type: "geojson", data: ov.data });
        }
        if (paints.silhouette && paints.silhouette.opacity > 0) {
          addSmoothGlow(map, sid, paints.silhouette);
        }
        var zoom = layerZoom(ov);
        map.addLayer(Object.assign({
          id: sid + "-fill",
          type: "fill",
          source: sid,
          filter: ["==", ["geometry-type"], "Polygon"],
          paint: paints.fill
        }, zoom), labelId);
        map.addLayer(Object.assign({
          id: sid + "-line",
          type: "line",
          source: sid,
          layout: ov.lineSortKey ? { "line-sort-key": ov.lineSortKey } : {},
          paint: paints.line
        }, zoom), labelId);
        map.addLayer(Object.assign({
          id: sid + "-pt",
          type: "circle",
          source: sid,
          filter: ["==", ["geometry-type"], "Point"],
          layout: ov.pointSortKey ? { "circle-sort-key": ov.pointSortKey } : {},
          paint: paints.circle
        }, zoom), labelId);
        if (map.getLayer(sid + "-glow") && (zoom.minzoom != null || zoom.maxzoom != null)) {
          map.setLayerZoomRange(
            sid + "-glow",
            zoom.minzoom != null ? zoom.minzoom : 0,
            zoom.maxzoom != null ? zoom.maxzoom : 24
          );
        }
      });
    });
    var card = el.parentNode && el.parentNode.querySelector
      ? el.parentNode.querySelector(".map-inspect")
      : null;
    map.on("click", function (e) {
      var hit = pickExportFeature(map, e.point, spec.overlays || []);
      if (!hit) {
        hideInspectCard(card);
        return;
      }
      var title = (hit.overlay && (hit.overlay.title || hit.overlay.layerTitle)) || "Layer";
      var template = hit.overlay && (hit.overlay.cardTemplate || (hit.overlay.inspect && hit.overlay.inspect.cardTemplate));
      setInspectCard(card, title, hit.properties, hit.overlay && hit.overlay.fieldKeys, template);
      closeLegendFor(card);
    });
  }
  function overlaysForMap(board, mapId, visibleLayerIds) {
    var ovs = (board && board.overlays) || [];
    var gj = (board && board.geojsonByLayer) || {};
    var map = ((board && board.maps) || []).find(function (m) { return m.id === mapId; });
    var out = ovs.filter(function (ov) { return !ov.mapBlockId || ov.mapBlockId === mapId; });
    if (map && map.stack) {
      var vis = {};
      if (visibleLayerIds != null) {
        var allowed = {};
        (visibleLayerIds || []).forEach(function (id) { allowed[id] = true; });
        map.stack.forEach(function (e) {
          vis[e.projectLayerId] = !!allowed[e.projectLayerId];
        });
      } else {
        map.stack.forEach(function (e) { vis[e.projectLayerId] = true; });
      }
      out = out.filter(function (ov) {
        if (!ov.projectLayerId || vis[ov.projectLayerId] == null) return true;
        return vis[ov.projectLayerId] !== false;
      });
      map.stack.forEach(function (e) {
        if (vis[e.projectLayerId] === false) return;
        var data = gj[e.projectLayerId];
        if (!data) return;
        if (out.some(function (ov) { return ov.projectLayerId === e.projectLayerId; })) return;
        out.push({ data: data, color: "#0f766e", visible: true, projectLayerId: e.projectLayerId });
      });
    }
    return out;
  }
  function mapElAttrs(embedRef) {
    var mapId = (embedRef && embedRef.blockId) || "";
    var vis = embedRef && embedRef.visibleLayerIds != null ? embedRef.visibleLayerIds : null;
    return 'class="sm-map" data-map-id="' + esc(mapId) + '" data-camera="' +
      esc(JSON.stringify((embedRef && embedRef.camera) || null)) +
      '" data-visible-layers="' + esc(JSON.stringify(vis)) + '"';
  }
  function mapCreditText(id) {
    var raw = normalizeBasemap(id);
    if (raw === "satellite" || raw === "terrain") return "© Esri · © Earthstar Geographics";
    return cartoKey ? "© CARTO · © OpenStreetMap" : "© OpenFreeMap · © OpenStreetMap";
  }
  function mapShellHtml(innerAttrs, basemap, extraClass, aspect) {
    var ar = aspect && isFinite(aspect) && aspect > 0
      ? ' style="aspect-ratio:' + aspect + '"'
      : "";
    return '<div class="map-shell' + (extraClass ? " " + extraClass : "") + '"' + ar + '><div ' + innerAttrs + "></div>" +
      '<div class="map-inspect" hidden>' +
        '<div class="map-inspect-head">' +
          '<div class="map-inspect-head-text">' +
            '<p class="map-inspect-title"></p>' +
            '<p class="map-inspect-layer"></p>' +
          "</div>" +
          '<button type="button" class="map-inspect-close" aria-label="Close details">&times;</button>' +
        "</div>" +
        '<div class="map-inspect-body"></div>' +
      "</div>" +
      '<div class="map-credit">' +
        '<div class="map-legend-wrap">' +
          '<div class="map-legend-panel" hidden></div>' +
          '<button type="button" class="map-legend-btn" aria-label="Legend" title="Legend" aria-expanded="false">' +
            '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2 2 7l10 5 10-5-10-5Z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/></svg>' +
          "</button>" +
        "</div>" +
        '<button type="button" class="map-credit-btn" aria-label="Map credits" title="Credits" aria-expanded="false">' +
          '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>' +
        "</button>" +
        '<p class="map-credit-text">' + esc(mapCreditText(basemap)) + "</p>" +
      "</div></div>";
  }
  function bindMapCredits(root) {
    Array.prototype.forEach.call(root.querySelectorAll(".map-credit-btn"), function (btn) {
      btn.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        var wrap = btn.parentNode;
        var on = wrap.classList.toggle("open");
        btn.setAttribute("aria-expanded", on ? "true" : "false");
      });
    });
    Array.prototype.forEach.call(root.querySelectorAll(".map-legend-btn"), function (btn) {
      btn.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        var wrap = btn.parentNode;
        var on = wrap.classList.toggle("open");
        btn.setAttribute("aria-expanded", on ? "true" : "false");
        var panel = wrap.querySelector(".map-legend-panel");
        if (panel) {
          if (on) panel.removeAttribute("hidden");
          else panel.setAttribute("hidden", "");
        }
        var shell = btn.closest(".map-shell");
        if (on && tooNarrowForBoth(shell)) hideInspectCard(shell.querySelector(".map-inspect"));
      });
    });
    Array.prototype.forEach.call(root.querySelectorAll(".map-inspect-close"), function (btn) {
      btn.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        var card = btn.closest ? btn.closest(".map-inspect") : btn.parentNode && btn.parentNode.parentNode;
        if (card) card.hidden = true;
      });
    });
  }
  function fillMapLegend(el, overlays) {
    var shell = el && el.parentNode;
    var panel = shell && shell.querySelector(".map-legend-panel");
    if (!panel) return;
    var rows = "";
    // Overlays are listed bottom first; the legend reads top layer first.
    (overlays || []).map(function (ov, idx) { return { ov: ov, idx: idx }; }).reverse().forEach(function (entry) {
      var ov = entry.ov;
      var idx = entry.idx;
      if (!ov || ov.visible === false || ov.kind === "markers") return;
      var toggle = ' data-ov="' + idx + '" data-on="1" style="cursor:pointer"';
      var legend = ov.legend;
      var title = (legend && (legend.layerTitle || legend.title)) || ov.title || ov.projectLayerId || "Layer";
      if (legend && legend.kind === "bivariate" && legend.colors && legend.colors.length) {
        var cx = legend.classesX || 3;
        var cy = legend.classesY || Math.ceil(legend.colors.length / cx);
        var sw = "";
        // Colors run low to high, so the highest row is drawn first.
        for (var y = cy - 1; y >= 0; y--) {
          for (var x = 0; x < cx; x++) {
            sw += '<span class="map-legend-cell" style="background:' + esc(legend.colors[y * cx + x] || "#ccc") + '"></span>';
          }
        }
        rows +=
          '<div class="map-legend-group"' + toggle + '><div class="map-legend-label">' + esc(title) +
          '</div><div class="map-legend-axis">\u2191 ' + esc(legend.fieldY || "") +
          '</div><div class="map-legend-bi" style="grid-template-columns:repeat(' +
          cx +
          ',14px)">' +
          sw +
          '</div><div class="map-legend-axis">' + esc(legend.fieldX || "") + " \u2192</div></div>";
        return;
      }
      if (legend && legend.kind === "list" && legend.items && legend.items.length) {
        if (legend.items.length === 1 && !legend.sizes) {
          rows +=
            '<div class="map-legend-row"' + toggle + '><span class="map-legend-swatch" style="background:' +
            esc(legend.items[0].color) +
            '"></span><span class="map-legend-label">' +
            esc(legend.items[0].label || title) +
            "</span></div>";
          return;
        }
        rows += '<div class="map-legend-group"' + toggle + '><div class="map-legend-label">' + esc(title) + "</div>";
        legend.items.forEach(function (it) {
          rows +=
            '<div class="map-legend-row"><span class="map-legend-swatch" style="background:' +
            esc(it.color) +
            '"></span><span class="map-legend-item">' +
            esc(it.label) +
            "</span></div>";
        });
        if (legend.sizes && legend.sizes.length) {
          var widest = 2 * Math.max.apply(null, legend.sizes.map(function (s) { return s.radius; }));
          rows += '<div class="map-legend-axis">' + esc(legend.sizesTitle || "") + "</div>";
          legend.sizes.forEach(function (s) {
            rows +=
              '<div class="map-legend-row"><span class="map-legend-size" style="width:' + widest +
              'px"><i style="width:' + s.radius * 2 + "px;height:" + s.radius * 2 +
              'px"></i></span><span class="map-legend-item">' + esc(s.label) + "</span></div>";
          });
        }
        rows += "</div>";
        return;
      }
      var color =
        (ov.style && ov.style.simple && (ov.style.simple.fillColor || ov.style.simple.strokeColor)) ||
        ov.color ||
        "#0f766e";
      rows +=
        '<div class="map-legend-row"' + toggle + '><span class="map-legend-swatch" style="background:' +
        esc(color) +
        '"></span><span class="map-legend-label">' +
        esc(title) +
        "</span></div>";
    });
    panel.innerHTML = rows || "<p>No visible layers</p>";
    Array.prototype.forEach.call(panel.querySelectorAll("[data-ov]"), function (row) {
      row.addEventListener("click", function () {
        var map = shell && shell._giMap;
        if (!map) return;
        var idx = row.getAttribute("data-ov");
        var on = row.getAttribute("data-on") !== "1";
        row.setAttribute("data-on", on ? "1" : "0");
        row.style.opacity = on ? "1" : "0.45";
        ["-raster", "-fill", "-line", "-pt"].forEach(function (suffix) {
          var id = "ov-" + idx + suffix;
          if (map.getLayer(id)) {
            map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
          }
        });
      });
    });
  }
  function basemapFor(board, mapId) {
    var mb = ((board && board.maps) || []).find(function (m) { return m.id === mapId; }) || {};
    return mb.basemap ? normalizeBasemap(mb.basemap) : "positron";
  }
  function renderMapPage(root, doc) {
    var mb = doc.mapBlock || {};
    root.innerHTML = '<div class="viewport"><div class="map-page"><header><h1>' + esc(doc.title || "Map") + "</h1>" +
      (doc.description ? "<p>" + esc(doc.description) + "</p>" : "") + "</header>" +
      mapShellHtml('id="main-map" class="full-map"', normalizeBasemap(mb.basemap)) + "</div></div>";
    bindMapCredits(root);
    // The map is the whole page here, so its key starts open where there is room.
    if (window.innerWidth >= 640) root.querySelector(".map-legend-btn").click();
    root.querySelector(".map-credit-btn").click();
    mountMap(document.getElementById("main-map"), {
      scaleBar: true,
      basemap: normalizeBasemap(mb.basemap),
      showLabels: doc.showMapLabels,
      overlays: doc.overlays || [],
      center: doc.camera && doc.camera.center,
      zoom: doc.camera && doc.camera.zoom,
      fit: !(doc.camera && doc.camera.center)
    });
  }
  function cssAttr(dict) {
    if (!dict) return "";
    var parts = [];
    for (var k in dict) {
      if (!Object.prototype.hasOwnProperty.call(dict, k)) continue;
      var v = dict[k];
      if (v == null || v === "") continue;
      parts.push(k + ":" + String(v).replace(/"/g, "'"));
    }
    return parts.join(";");
  }
  function faceStyle(chrome, blockId, which) {
    var faces = (chrome && chrome.faces) || {};
    return cssAttr(faces[blockId] && faces[blockId][which]);
  }
  function titleHtml(block, chrome) {
    if (block.titleVisible === false || !block.title) return "";
    var st = faceStyle(chrome, block.id, "title");
    return "<h2" + (st ? ' style="' + st + '"' : "") + ">" + esc(block.title) + "</h2>";
  }
  function lineKind(line) {
    if (/^[-*•]\\s/.test(line)) return "bullet";
    if (/^\\d+\\.\\s/.test(line)) return "number";
    return "";
  }
  function sliceRuns(runs, start, end) {
    if (!runs || !runs.length) return [];
    var out = [];
    runs.forEach(function (r) {
      var a = Math.max(r.start, start);
      var b = Math.min(r.end, end);
      if (b > a) out.push(Object.assign({}, r, { start: a - start, end: b - start }));
    });
    return out;
  }
  function bodyFlowHtml(content, runs, skipEmpty) {
    content = String(content || "");
    var lines = content.split("\\n");
    var html = "";
    var offset = 0;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (skipEmpty && !line) {
        offset += 1;
        continue;
      }
      var kind = lineKind(line);
      var cls = "p" + (kind ? " li " + kind : "");
      var lineRuns = sliceRuns(runs, offset, offset + line.length);
      for (var j = 0; j < lineRuns.length; j++) {
        var face = lineRuns[j].role;
        if (lineRuns[j].citationRole === "mark") continue;
        if (face === "heading") { cls += " h"; break; }
        if (face === "subheading") { cls += " sh"; break; }
      }
      var inner = line ? textWithRuns(line, lineRuns) : "<br/>";
      html += '<div class="' + cls + '">' + inner + "</div>";
      offset += line.length + 1;
    }
    return html;
  }
  function bodyHtml(block, chrome) {
    if (!block.body) return "";
    var st = faceStyle(chrome, block.id, "body");
    return '<div class="body"' + (st ? ' style="' + st + '"' : "") + ">" +
      bodyFlowHtml(block.body, block.styleRuns, block.kind === "credits") + "</div>";
  }
  function capHtml(block) {
    var text = block.caption && block.caption.visible !== false && block.caption.text
      ? esc(block.caption.text) : "";
    var mark = "";
    if (block.citationId && block.citationMark && block.citationMarkVisible !== false) {
      var citeJump = block.citationAnchorId || block.citationId;
      mark = (text ? " " : "") + '<a class="cite-mark" href="#sm-cite-' +
        esc(citeJump) + '">' + esc(block.citationMark) + "</a>";
    }
    if (!text && !mark) return "";
    return '<p class="cap">' + text + mark + "</p>";
  }
  function mediaUrl(block) {
    return block.media && block.media.url ? block.media.url : "";
  }
  function mediaFrameHtml(block) {
    var url = mediaUrl(block);
    if (!url) return "";
    var crop = block.media && block.media.crop;
    var active = crop && (crop.w < 0.999 || crop.h < 0.999 || crop.x > 0.001 || crop.y > 0.001);
    if (active && crop.w > 0 && crop.h > 0) {
      var ratio = Number(crop.ratio);
      if (!isFinite(ratio) || ratio <= 0) ratio = crop.w / crop.h;
      var left = (-crop.x / crop.w) * 100;
      var top = (-crop.y / crop.h) * 100;
      var iw = 100 / crop.w;
      var ih = 100 / crop.h;
      return '<div class="media-crop" style="aspect-ratio:' + ratio + '"><img src="' +
        esc(url) + '" alt="" decoding="async" style="width:' + iw + '%;height:' + ih + '%;left:' +
        left + '%;top:' + top + '%"/></div>';
    }
    return '<img class="media" src="' + esc(url) + '" alt="" decoding="async"/>';
  }
  function bindCiteJumps(root) {
    root.addEventListener("click", function (e) {
      var a = e.target.closest && e.target.closest("a.cite-mark, a[href^='#sm-cite-']");
      if (!a) return;
      var href = a.getAttribute("href") || "";
      if (href.charAt(0) !== "#") return;
      var el = document.getElementById(href.slice(1));
      if (!el) {
        el = document.getElementById("credits");
        if (!el) return;
      }
      e.preventDefault();
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }
  function bindMediaLightbox(root) {
    var box = document.createElement("div");
    box.className = "sm-lightbox";
    box.hidden = true;
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.innerHTML = '<div class="sm-lightbox-blur"></div><div class="sm-lightbox-stage"></div>';
    document.body.appendChild(box);
    var stage = box.querySelector(".sm-lightbox-stage");
    function close() {
      box.hidden = true;
      if (stage) stage.innerHTML = "";
    }
    box.addEventListener("click", close);
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !box.hidden) close();
    });
    root.addEventListener("click", function (e) {
      var crop = e.target.closest && e.target.closest(".media-crop");
      var img = e.target.closest && e.target.closest("img.media");
      if (!crop && !img) return;
      e.preventDefault();
      e.stopPropagation();
      var srcImg = crop ? crop.querySelector("img") : img;
      if (!srcImg || !srcImg.src || !stage) return;
      stage.innerHTML = "";
      if (crop) {
        var clone = crop.cloneNode(true);
        clone.className = "sm-lightbox-crop";
        var ratio = crop.style.aspectRatio || "";
        if (ratio) {
          clone.style.aspectRatio = ratio;
          clone.style.width = "min(96vw, calc(92vh * " + ratio + "))";
          clone.style.height = "min(92vh, calc(96vw / " + ratio + "))";
        }
        var cimg = clone.querySelector("img");
        if (cimg) {
          cimg.removeAttribute("width");
          cimg.removeAttribute("height");
          cimg.decoding = "async";
        }
        stage.appendChild(clone);
      } else {
        var out = document.createElement("img");
        out.src = srcImg.currentSrc || srcImg.src;
        out.alt = srcImg.alt || "";
        out.decoding = "async";
        out.draggable = false;
        stage.appendChild(out);
      }
      box.hidden = false;
    });
  }
  function coverHtml(block, chrome, board) {
    var c = (chrome && chrome.cover) || {};
    var layout = c.layout || "full-bleed";
    var align = c.align || "center";
    var title = c.title || block.title || "";
    var sub = c.showSubtitle === false ? "" : (c.subtitle || block.body || "");
    var author = c.showAuthor === false ? "" : (c.author || "");
    var dateText = "";
    if (c.showDate !== false) {
      // Pack always sets dateMode fixed + dateLabel. Legacy zips that still
      // say "today" keep the old live clock for one release.
      if (c.dateMode === "today" && !c.dateLabel) {
        try {
          dateText = new Date().toLocaleDateString("en-US", {
            year: "numeric",
            month: "long",
            day: "numeric"
          });
        } catch (e) {
          dateText = "";
        }
      } else {
        dateText = c.dateLabel || "";
      }
    }
    var media = c.mediaUrl || mediaUrl(block);
    var onPhoto = c.onPhoto !== false && Boolean(media);
    var showPanel = typeof c.showTitlePanel === "boolean"
      ? c.showTitlePanel
      : (onPhoto && layout !== "transparent") || (layout === "overlay" && !media);
    var cardCls = "cover-card" + (showPanel ? " panel" : "");
    var cardCss = {};
    var box = c.panelBox || {};
    if (box.width) cardCss.width = box.width;
    if (box.minWidth) cardCss["min-width"] = box.minWidth;
    if (box.maxWidth) cardCss["max-width"] = box.maxWidth;
    cardCss["margin-top"] = (box.marginTop != null ? box.marginTop : 28) + "px";
    cardCss["margin-bottom"] = (box.marginBottom != null ? box.marginBottom : 28) + "px";
    if (box.marginLeft) cardCss["margin-left"] = box.marginLeft;
    if (box.marginRight) cardCss["margin-right"] = box.marginRight;
    if (showPanel) cardCss.background = c.panelFill || "rgba(18,58,84,0.82)";
    var titleSt = cssAttr(c.titleFace);
    var subSt = cssAttr(c.subtitleFace);
    var authorSt = cssAttr(c.authorFace);
    var dateSt = cssAttr(c.dateFace);
    var card = '<div class="' + cardCls + '" style="' + cssAttr(cardCss) + '"><h1' +
      (titleSt ? ' style="' + titleSt + '"' : "") + ">" + nlHtml(title) + "</h1>" +
      (sub ? '<p class="cover-sub"' + (subSt ? ' style="' + subSt + '"' : "") + ">" + nlHtml(sub) + "</p>" : "") +
      (c.showAuthor !== false && author ? '<p class="cover-author"' + (authorSt ? ' style="' + authorSt + '"' : "") + ">" + esc(author) + "</p>" : "") +
      (c.showDate !== false && dateText ? '<p class="cover-date"' + (dateSt ? ' style="' + dateSt + '"' : "") + ">" + esc(dateText) + "</p>" : "") + "</div>";
    var stack = '<div class="cover-stack align-' + esc(align) + '">' + card + "</div>";
    if ((layout === "split-media" || layout === "split-text") && media) {
      var pane = '<div class="cover-split-media"><div class="cover-bg" style="background-image:url(\\'' + cssEsc(media) + '\\')"></div></div>';
      var inner = layout === "split-media" ? pane + stack : stack + pane;
      return '<section class="cover split">' + inner + "</section>";
    }
    var bg = media
      ? '<div class="cover-bg" style="background-image:url(\\'' + cssEsc(media) + '\\')"></div>'
      : "";
    var scrim = "";
    if (media) {
      var g = layout === "transparent" ? (c.scrimFlat || "rgba(12,36,54,0.3)") : (c.scrimGradient || "rgba(12,36,54,0.45)");
      scrim = '<div class="cover-scrim" style="background:' + g + '"></div>';
    }
    var mapSlot = !media && c.hasMap
      ? mapShellHtml(
          mapElAttrs(block.embedRef),
          basemapFor(board, (block.embedRef && block.embedRef.blockId) || ""),
          "cover-bg"
        )
      : "";
    return '<section class="cover">' + bg + mapSlot + scrim + stack + "</section>";
  }
  function blockInner(block, board, stacked, chrome) {
    var title = titleHtml(block, chrome);
    var body = bodyHtml(block, chrome);
    var cap = capHtml(block);
    var media = mediaUrl(block);
    var pad = stacked
      ? "block pad-stack"
      : (block.kind === "map" && block.width === "full" ? "block pad-full" : "block pad");
    if (block.kind === "text") {
      if (!title && !body) return "";
      return '<div class="' + pad + '">' + title + body + "</div>";
    }
    if (block.kind === "separator") return '<div class="block pad"><hr class="div"/></div>';
    if (block.kind === "image" && media) {
      var imgCenter = stacked && (block.titleVisible === false || !block.title) ? " media-center" : "";
      return '<div class="' + pad + imgCenter + '">' + title + mediaFrameHtml(block) + cap + "</div>";
    }
    if (block.kind === "video" && media) {
      return '<div class="' + pad + '">' + title + '<video class="media" src="' + esc(media) + '" controls></video>' + cap + "</div>";
    }
    if (block.kind === "audio" && media) {
      return '<div class="' + pad + '">' + title + '<audio src="' + esc(media) + '" controls></audio>' + cap + "</div>";
    }
    if (block.kind === "map") {
      var mapCenter = stacked && (block.titleVisible === false || !block.title) ? " media-center" : "";
      return '<div class="' + pad + mapCenter + '">' + title + mapShellHtml(
        mapElAttrs(block.embedRef),
        basemapFor(board, (block.embedRef && block.embedRef.blockId) || ""),
        "map-frame",
        block.frameAspect
      ) + cap + "</div>";
    }
    if (block.kind === "swipe" || block.kind === "sidecar" || block.kind === "map-tour" || block.kind === "timeline") {
      return '<div class="' + pad + '">' + title + mapShellHtml(
        mapElAttrs(block.embedRef),
        basemapFor(board, (block.embedRef && block.embedRef.blockId) || "")
      ) + cap + "</div>";
    }
    if (block.kind === "credits") {
      var cols = Number(chrome.creditsColumns) || 1;
      var colCls = cols > 1 ? " cols-" + cols : "";
      return '<div class="block credits' + colCls + '" id="credits">' + title + body + "</div>";
    }
    if (block.kind === "figure") {
      var fig = (block.figure && block.figure.value) || "";
      var lab = (block.figure && block.figure.label) || "";
      return '<div class="' + pad + '" style="text-align:center"><p style="font-size:3rem;font-weight:600;font-family:var(--sm-display);margin:0;color:var(--sm-accent)">' +
        esc(fig) + "</p>" + (lab ? '<p class="cap">' + esc(lab) + "</p>" : "") + "</div>";
    }
    var viz = (board.exportViz && board.exportViz[block.id]) || null;
    if (viz && (block.kind === "chart" || block.kind === "table" || viz.kind === "chart" || viz.kind === "table")) {
      var strip = "";
      if (viz.showTitle !== false && viz.title) {
        strip = '<div class="sm-viz-title">' + esc(viz.title) + "</div>";
      }
      return '<div class="' + pad + '">' + title + '<div class="sm-viz">' + strip +
        '<div class="sm-viz-body">' + viz.html + "</div></div>" + cap + "</div>";
    }
    return '<div class="' + pad + '">' + title + body + cap + "</div>";
  }
  function renderStory(root, payload) {
    var doc = payload.document || {};
    var board = payload.board || {};
    var chrome = payload.chrome || {};
    var vars = chrome.vars || payload.theme || {};
    typeScale = Number(chrome.typeScale) || 1;
    var blocks = doc.blocks || [];
    var byId = {};
    blocks.forEach(function (b) { byId[b.id] = b; });
    var rows = chrome.rows;
    if (!rows || !rows.length) {
      rows = blocks.map(function (b) {
        return { fullBleed: b.kind === "introduction" || b.kind === "sidecar" || b.kind === "map-tour" || b.kind === "swipe" || b.kind === "timeline" || b.width === "full", ids: [b.id] };
      });
    }
    var style = cssAttr({
      "--sm-ink": vars.ink || "#15202b",
      "--sm-bg": vars.bg || "#f3f5f7",
      "--sm-muted": vars.muted || "#5b6b7c",
      "--sm-accent": vars.accent || "#1b4f72",
      "--sm-cover-panel": vars.coverPanel || "#123a54",
      "--sm-cover-text": vars.coverText || "#fff",
      "--sm-cover-muted": vars.coverMuted || "rgba(245,247,250,0.9)",
      "--sm-cover-scrim": vars.coverScrim || "#0c2436",
      "--sm-display": vars.displayFont || "Georgia, 'Times New Roman', serif",
      "--sm-body": vars.bodyFont || "var(--font-inter), 'Inter', 'Segoe UI', system-ui, sans-serif",
      "--sm-heading-size": vars.headingSize || "17.5pt",
      "--sm-body-size": vars.bodySize || "14pt",
      "--sm-credits-size": vars.creditsSize || "11.7pt",
      "--sm-panel-fill": (chrome.cover && chrome.cover.panelFill) || "rgba(18,58,84,0.82)",
      "--sm-inset": chrome.inset || "",
      "--sm-page-max": chrome.pageMax || "1280px",
      "--sm-cover-min": chrome.coverMinHeight || ""
    });
    var html = "";
    var firstIsIntro = rows[0] && rows[0].ids && byId[rows[0].ids[0]] && byId[rows[0].ids[0]].kind === "introduction";
    rows.forEach(function (row, idx) {
      var ids = row.ids || [];
      var stacked = ids.length > 1;
      var full = row.fullBleed;
      var cls = "row" + (full ? " full-bleed" : " inset") + (stacked ? " stacked" : "") +
        (idx === 1 && firstIsIntro ? " after-intro" : "");
      var cells = ids.map(function (id, col) {
        var block = byId[id];
        if (!block) return "";
        if (block.kind === "credits" && chrome.showCredits === false) return "";
        if (block.kind === "introduction") return coverHtml(block, chrome, board);
        var share = stacked && row.shares && row.shares[col] != null ? row.shares[col] : null;
        var cellStyle = share != null ? ' style="--sm-col:' + Number(share) + '"' : "";
        var html = blockInner(block, board, stacked, chrome);
        if (!html) return "";
        return '<div class="cell"' + cellStyle + ">" + html + "</div>";
      }).filter(Boolean);
      if (!cells.length) return;
      html += '<div class="' + cls + '">' + cells.join("") + "</div>";
    });
    root.innerHTML = '<div class="viewport" style="' + style + '"><article class="story">' + html + "</article></div>";
    bindCiteJumps(root);
    bindMediaLightbox(root);
    bindMapCredits(root);
    Array.prototype.forEach.call(root.querySelectorAll(".sm-map"), function (el) {
      var mapId = el.getAttribute("data-map-id");
      var cam = null;
      try { cam = JSON.parse(el.getAttribute("data-camera") || "null"); } catch (e) {}
      var visLayers = null;
      try { visLayers = JSON.parse(el.getAttribute("data-visible-layers") || "null"); } catch (e) {}
      var mb = ((board.maps || []).find(function (m) { return m.id === mapId; }) || {});
      mountMap(el, {
        basemap: normalizeBasemap(mb.basemap),
        showLabels: board.showMapLabels,
        overlays: overlaysForMap(board, mapId, visLayers),
        center: cam && cam.center,
        zoom: cam && cam.zoom,
        fit: !(cam && cam.center)
      });
    });
  }
  var root = document.getElementById("app");
  if (!root) return;
  if (pub.kind === "map") renderMapPage(root, pub.map || {});
  else renderStory(root, pub.storymap || {});
})();
`.trim();
  try {
    // Zip index.html inlines this as a classic script. tsc cannot see syntax
    // inside the template — a quote slip white-screens GitHub Pages.
    // eslint-disable-next-line @typescript-eslint/no-implied-eval, no-new-func
    new Function(js);
  } catch (err) {
    throw new Error(
      `static export viewer JS does not parse: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  return js;
}
