/*
  mini-leaflet.js - small, dependency-free, Leaflet-compatible map renderer for ShakthiNav.

  WHY IT EXISTS
  The demo must work on venue Wi-Fi, with no CDN and no backend. This file implements only the
  Leaflet calls ShakthiNav uses (map, tileLayer, layerGroup, circleMarker, circle, polyline,
  rectangle, latLngBounds, tooltips, click, pan, zoom) so the map ALWAYS renders.

  HOW IT BEHAVES
  - Online : OpenStreetMap raster tiles are drawn underneath (attribution shown).
  - Offline: a labelled lat/long grid, area names from ZONE_ANCHORS and a scale bar are drawn instead,
             and a small "Offline basemap" note is shown. Station positions are always exact.
  - If the real Leaflet 1.9.x files are placed in vendor/leaflet/, they take priority and this file does nothing.
*/
(function () {
  "use strict";
  if (window.L && window.L.version) return;

  var NS = "http://www.w3.org/2000/svg";
  var TILE = 256, MINZ = 4, MAXZ = 19;

  function svg(tag, attrs, parent) {
    var e = document.createElementNS(NS, tag);
    if (attrs) for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function div(css, parent, cls) {
    var d = document.createElement("div");
    if (css) d.style.cssText = css;
    if (cls) d.className = cls;
    if (parent) parent.appendChild(d);
    return d;
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  /* ---------- projection (Web Mercator) ---------- */
  function project(lat, lon, z) {
    var s = TILE * Math.pow(2, z), sin = Math.sin(clamp(lat, -85.05, 85.05) * Math.PI / 180);
    return { x: (lon + 180) / 360 * s, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * s };
  }
  function unproject(x, y, z) {
    var s = TILE * Math.pow(2, z), n = Math.PI - 2 * Math.PI * y / s;
    return { lat: 180 / Math.PI * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))), lon: x / s * 360 - 180 };
  }
  function metersPerPx(lat, z) { return 40075016.686 * Math.cos(lat * Math.PI / 180) / (TILE * Math.pow(2, z)); }

  /* ---------- tiny event helper ---------- */
  function Evented() { this._ev = {}; }
  Evented.prototype.on = function (t, f) { (this._ev[t] = this._ev[t] || []).push(f); return this; };
  Evented.prototype.off = function (t, f) { if (!f) delete this._ev[t]; else this._ev[t] = (this._ev[t] || []).filter(function (x) { return x !== f; }); return this; };
  Evented.prototype.fire = function (t, e) { var self = this; (this._ev[t] || []).slice().forEach(function (f) { f.call(self, e || {}); }); return this; };

  /* ---------- LatLng / bounds ---------- */
  function toLL(a) { return Array.isArray(a) ? { lat: +a[0], lng: +a[1], lon: +a[1] } : { lat: +a.lat, lng: +(a.lng != null ? a.lng : a.lon), lon: +(a.lng != null ? a.lng : a.lon) }; }
  function Bounds(pts) { this._s = 90; this._w = 180; this._n = -90; this._e = -180; (pts || []).forEach(this.extend, this); }
  Bounds.prototype.extend = function (p) { var l = toLL(p); if (isNaN(l.lat) || isNaN(l.lng)) return this; this._s = Math.min(this._s, l.lat); this._n = Math.max(this._n, l.lat); this._w = Math.min(this._w, l.lng); this._e = Math.max(this._e, l.lng); return this; };
  Bounds.prototype.isValid = function () { return this._s <= this._n && this._w <= this._e; };
  Bounds.prototype.getCenter = function () { return { lat: (this._s + this._n) / 2, lng: (this._w + this._e) / 2 }; };
  Bounds.prototype.pad = function (r) { var dy = (this._n - this._s) * r, dx = (this._e - this._w) * r; return new Bounds([[this._s - dy, this._w - dx], [this._n + dy, this._e + dx]]); };
  Bounds.prototype.contains = function (p) { var l = toLL(p); return l.lat >= this._s && l.lat <= this._n && l.lng >= this._w && l.lng <= this._e; };
  Bounds.prototype.getSouthWest = function () { return { lat: this._s, lng: this._w }; };
  Bounds.prototype.getNorthEast = function () { return { lat: this._n, lng: this._e }; };

  /* ---------- layers ---------- */
  function Layer() { Evented.call(this); this._map = null; this._parent = null; }
  Layer.prototype = Object.create(Evented.prototype);
  Layer.prototype.addTo = function (target) { target.addLayer(this); return this; };
  Layer.prototype.remove = function () { if (this._parent) this._parent.removeLayer(this); return this; };
  Layer.prototype.bindTooltip = function (content, opts) { this._tip = { content: content, opts: opts || {} }; return this; };

  function LayerGroup() { Layer.call(this); this._layers = []; }
  LayerGroup.prototype = Object.create(Layer.prototype);
  LayerGroup.prototype.addLayer = function (l) {
    this._layers.push(l); l._parent = this;
    if (this._map) l._attach(this._map);
    return this;
  };
  LayerGroup.prototype.removeLayer = function (l) {
    var i = this._layers.indexOf(l); if (i < 0) return this;
    this._layers.splice(i, 1); l._detach(); l._parent = null; return this;
  };
  LayerGroup.prototype.clearLayers = function () { this._layers.slice().forEach(function (l) { l._detach(); l._parent = null; }); this._layers = []; return this; };
  LayerGroup.prototype.eachLayer = function (f) { this._layers.forEach(f); return this; };
  LayerGroup.prototype._attach = function (map) { this._map = map; this._layers.forEach(function (l) { l._attach(map); }); };
  LayerGroup.prototype._detach = function () { this._layers.forEach(function (l) { l._detach(); }); this._map = null; };
  LayerGroup.prototype._update = function () { this._layers.forEach(function (l) { l._update(); }); };

  /* vector layer (circle marker, circle, polyline, rectangle) */
  function Vector(kind, geom, opts) {
    Layer.call(this);
    this._kind = kind; this._geom = geom;
    var o = this.options = {
      color: "#3388ff", weight: 3, opacity: 1, fill: kind !== "polyline", fillOpacity: 0.2, interactive: true, radius: 10
    };
    for (var k in (opts || {})) o[k] = opts[k];
    if (!o.fillColor) o.fillColor = o.color;
  }
  Vector.prototype = Object.create(Layer.prototype);
  Vector.prototype._attach = function (map) {
    this._map = map;
    var o = this.options, tag = this._kind === "polyline" ? "polyline" : this._kind === "rectangle" ? "rect" : "circle";
    var e = this._el = svg(tag, {
      stroke: o.color, "stroke-width": o.weight, "stroke-opacity": o.opacity,
      fill: o.fill ? o.fillColor : "none", "fill-opacity": o.fill ? o.fillOpacity : 0,
      "stroke-linecap": "round", "stroke-linejoin": "round"
    });
    if (o.dashArray) e.setAttribute("stroke-dasharray", String(o.dashArray).replace(/,/g, " "));
    if (o.interactive === false) e.style.pointerEvents = "none";
    else { e.style.cursor = "pointer"; this._bindDom(); }
    map._vec.appendChild(e);
    this._update();
  };
  Vector.prototype._bindDom = function () {
    var self = this, e = this._el;
    e.addEventListener("click", function (ev) {
      if (self._map && self._map._moved) return;
      ev.stopPropagation();
      self.fire("click", { latlng: toLL(self._geom), originalEvent: ev, target: self });
    });
    e.addEventListener("mouseover", function () { self._showTip(); });
    e.addEventListener("mouseout", function () { self._hideTip(); });
  };
  Vector.prototype._detach = function () {
    this._hideTip();
    if (this._el && this._el.parentNode) this._el.parentNode.removeChild(this._el);
    this._el = null; this._map = null;
  };
  Vector.prototype._update = function () {
    var m = this._map, e = this._el; if (!m || !e) return;
    var g = this._geom, o = this.options;
    if (this._kind === "polyline") {
      e.setAttribute("points", g.map(function (p) { var q = m._pt(p); return q.x.toFixed(1) + "," + q.y.toFixed(1); }).join(" "));
    } else if (this._kind === "rectangle") {
      var a = m._pt([g._n, g._w]), b = m._pt([g._s, g._e]);
      e.setAttribute("x", Math.min(a.x, b.x)); e.setAttribute("y", Math.min(a.y, b.y));
      e.setAttribute("width", Math.abs(b.x - a.x)); e.setAttribute("height", Math.abs(b.y - a.y));
    } else {
      var c = m._pt(g), r = this._kind === "circle" ? o.radius / metersPerPx(toLL(g).lat, m._z) : o.radius;
      if (c.x + r < -20 || c.x - r > m._w + 20 || c.y + r < -20 || c.y - r > m._h + 20) {
        if (e.style.display !== "none") e.style.display = "none";
        return;
      }
      if (e.style.display === "none") e.style.display = "";
      e.setAttribute("cx", c.x.toFixed(1)); e.setAttribute("cy", c.y.toFixed(1)); e.setAttribute("r", Math.max(0.5, r).toFixed(1));
    }
    if (this._tip && this._tip.opts.permanent) this._showTip();
  };
  Vector.prototype.setStyle = function (s) { for (var k in s) this.options[k] = s[k]; if (this._el) { var o = this.options; this._el.setAttribute("stroke", o.color); this._el.setAttribute("fill", o.fill ? (o.fillColor || o.color) : "none"); } return this; };
  Vector.prototype.setLatLng = function (ll) { this._geom = ll; this._update(); return this; };
  Vector.prototype.getLatLng = function () { return toLL(this._geom); };
  Vector.prototype._showTip = function () {
    if (!this._tip || !this._map) return;
    var m = this._map, c = this._kind === "polyline" || this._kind === "rectangle" ? null : m._pt(this._geom);
    if (!c) return;
    var t = this._tipEl = this._tipEl || div("", m._root, "leaflet-tooltip leaflet-tooltip-bottom");
    var o = this._tip.opts, off = o.offset || [0, 14];
    t.innerHTML = typeof this._tip.content === "function" ? this._tip.content(this) : this._tip.content;
    var centre = o.direction === "center";
    t.style.cssText = "position:absolute;z-index:700;pointer-events:none;white-space:nowrap;opacity:" + (o.opacity != null ? o.opacity : 0.95) +
      ";left:" + Math.round(c.x + (centre ? 0 : (off[0] || 0))) + "px;top:" + Math.round(c.y + (centre ? 0 : (off[1] || 0))) + "px;transform:" + (centre ? "translate(-50%,-50%)" : "translateX(-50%)") +
      (o.permanent && centre ? ";background:none;border:0;box-shadow:none;color:#fff;font:700 11px system-ui,sans-serif;padding:0" : "");
  };
  Vector.prototype._hideTip = function () { if (this._tipEl && this._tipEl.parentNode) this._tipEl.parentNode.removeChild(this._tipEl); this._tipEl = null; };

  /* ---------- point layer: thousands of pins on ONE canvas (fast pan/zoom, hover tooltip, click) ---------- */
  function PointLayer(items, opts) { Layer.call(this); this._items = items || []; this._o = opts || {}; this._hit = null; }
  PointLayer.prototype = Object.create(Layer.prototype);
  PointLayer.prototype._attach = function (map) {
    var self = this; this._map = map;
    var cv = this._cv = document.createElement("canvas");
    cv.style.cssText = "position:absolute;left:0;top:0;pointer-events:none;z-index:450";
    map._root.appendChild(cv); map._pcv = cv;
    this._mm = function (e) {
      if (map._moved || e.buttons) { self._hideTip(); return; }
      var r = map._root.getBoundingClientRect(), it = self._find(e.clientX - r.left, e.clientY - r.top);
      map._root.style.cursor = it ? "pointer" : "grab";
      if (it && it.tip) self._showTip(it); else self._hideTip();
    };
    this._ml = function () { self._hideTip(); };
    this._ck = function (e) {
      if (map._moved || !self._o.onClick) return;
      var r = map._root.getBoundingClientRect(), it = self._find(e.clientX - r.left, e.clientY - r.top);
      if (it) { e.stopPropagation(); self._o.onClick(it); }
    };
    map._root.addEventListener("mousemove", this._mm);
    map._root.addEventListener("mouseleave", this._ml);
    map._root.addEventListener("click", this._ck, true);
    this._update();
  };
  PointLayer.prototype._detach = function () {
    var m = this._map; if (!m) return;
    m._root.removeEventListener("mousemove", this._mm); m._root.removeEventListener("mouseleave", this._ml); m._root.removeEventListener("click", this._ck, true);
    this._hideTip(); if (this._cv && this._cv.parentNode) this._cv.parentNode.removeChild(this._cv);
    if (m._pcv === this._cv) m._pcv = null; this._cv = null; this._map = null;
  };
  PointLayer.prototype._update = function () {
    var m = this._map, cv = this._cv; if (!m || !cv) return;
    var dpr = Math.min(2, window.devicePixelRatio || 1), w = m._w, h = m._h;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.width = w + "px"; cv.style.height = h + "px"; }
    var g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    var o = m._origin(), z = m._z, items = this._items, vis = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i], p = project(it.lat, it.lon, z), x = p.x - o.x, y = p.y - o.y, r = it.r || 5;
      if (x < -r - 4 || y < -r - 4 || x > w + r + 4 || y > h + r + 4) continue;
      it._x = x; it._y = y; vis.push(it);
    }
    for (var j = 0; j < vis.length; j++) {
      var q = vis[j]; g.beginPath(); g.arc(q._x, q._y, q.r || 5, 0, 6.2832);
      g.fillStyle = q.fill || "#6b7f8f"; g.fill();
      g.lineWidth = q.w || 1.2; g.strokeStyle = q.stroke || "#ffffff"; g.stroke();
    }
    this._vis = vis; this._grid = null;       // hit-test grid is built lazily on first hover/click after a redraw
  };
  PointLayer.prototype._find = function (x, y) {
    if (!this._vis) return null;
    if (!this._grid) {
      var gd = {}, cl = 24, v = this._vis;
      for (var n = 0; n < v.length; n++) { var k = Math.floor(v[n]._x / cl) + "," + Math.floor(v[n]._y / cl); (gd[k] = gd[k] || []).push(v[n]); }
      this._grid = gd; this._cell = cl;
    }
    var c = this._cell, cx = Math.floor(x / c), cy = Math.floor(y / c), best = null, bd = 1e9;
    for (var a = -1; a <= 1; a++) for (var b = -1; b <= 1; b++) {
      var arr = this._grid[(cx + a) + "," + (cy + b)]; if (!arr) continue;
      for (var i = 0; i < arr.length; i++) {
        var it = arr[i], d = Math.hypot(it._x - x, it._y - y);
        if (d <= (it.r || 5) + 3 && d < bd) { bd = d; best = it; }
      }
    }
    return best;
  };
  PointLayer.prototype._showTip = function (it) {
    var m = this._map; if (!m) return;
    var t = this._tipEl = this._tipEl || div("", m._root, "leaflet-tooltip leaflet-tooltip-bottom");
    t.innerHTML = it.tip;
    t.style.cssText = "position:absolute;z-index:700;pointer-events:none;white-space:nowrap;opacity:.96;left:" + Math.round(it._x) + "px;top:" + Math.round(it._y + 14) + "px;transform:translateX(-50%)";
  };
  PointLayer.prototype._hideTip = function () { if (this._tipEl && this._tipEl.parentNode) this._tipEl.parentNode.removeChild(this._tipEl); this._tipEl = null; };

  /* ---------- tile layer ---------- */
  function TileLayer(url, opts) { Layer.call(this); this._url = url; this.options = opts || {}; }
  TileLayer.prototype = Object.create(Layer.prototype);
  TileLayer.prototype.addTo = function (map) { map._tileLayer = this; map._attribution = this.options.attribution || ""; map._renderAttribution(); map._draw(); return this; };

  /* ---------- map ---------- */
  function GMap(id, opts) {
    Evented.call(this);
    var c = this._root = typeof id === "string" ? document.getElementById(id) : id;
    if (!c) throw new Error("Map container not found: " + id);
    c.innerHTML = "";
    c.classList.add("leaflet-container", "mini-leaflet");
    c.style.position = "relative"; c.style.overflow = "hidden"; c.style.cursor = "grab";
    c.style.touchAction = "none"; c.style.userSelect = "none"; c.style.background = "#e6eef4";
    this._layers = []; this._tiles = {}; this._tilesOK = false; this._moved = false;
    this._c = { lat: 17.4, lon: 78.45 }; this._z = 11;
    this._base = svg("svg", { width: "100%", height: "100%" }); this._base.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
    c.appendChild(this._base);
    this._tg = svg("g", null, this._base);
    this._grid = svg("g", { "font-family": "Inter,system-ui,sans-serif" }, this._base);
    this._vec = svg("g", null, this._base);
    this._ui();
    this._measure();
    this._wire();
    var self = this;
    if (window.ResizeObserver) new ResizeObserver(function () { self.invalidateSize(); }).observe(c);
    this._draw();
  }
  GMap.prototype = Object.create(Evented.prototype);

  GMap.prototype._measure = function () { var r = this._root.getBoundingClientRect(); this._w = r.width || 600; this._h = r.height || 400; };
  GMap.prototype._origin = function () { var p = project(this._c.lat, this._c.lon, this._z); return { x: p.x - this._w / 2, y: p.y - this._h / 2 }; };
  GMap.prototype._pt = function (ll) { var l = toLL(ll), p = project(l.lat, l.lng, this._z), o = this._origin(); return { x: p.x - o.x, y: p.y - o.y }; };
  GMap.prototype._ll = function (x, y) { var o = this._origin(), q = unproject(o.x + x, o.y + y, this._z); return { lat: q.lat, lng: q.lon, lon: q.lon }; };

  GMap.prototype.setView = function (ll, z) { var l = toLL(ll); this._c = { lat: l.lat, lon: l.lng }; if (z != null) this._z = clamp(z, MINZ, MAXZ); this._draw(); return this; };
  GMap.prototype.setZoom = function (z) { this._z = clamp(z, MINZ, MAXZ); this._draw(); return this; };
  GMap.prototype.getZoom = function () { return this._z; };
  GMap.prototype.getCenter = function () { return { lat: this._c.lat, lng: this._c.lon }; };
  GMap.prototype.panTo = function (ll) { return this.setView(ll, this._z); };
  GMap.prototype.flyTo = function (ll, z) { return this.setView(ll, z != null ? z : this._z); };
  GMap.prototype.whenReady = function (cb) { var s = this; setTimeout(function () { cb.call(s); }, 0); return this; };
  GMap.prototype.invalidateSize = function () { this._measure(); this._draw(); return this; };
  GMap.prototype.addLayer = function (l) { this._layers.push(l); l._parent = this; l._attach(this); return this; };
  GMap.prototype.removeLayer = function (l) { var i = this._layers.indexOf(l); if (i >= 0) this._layers.splice(i, 1); l._detach(); return this; };
  GMap.prototype.remove = function () { this._layers.forEach(function (l) { l._detach(); }); this._root.innerHTML = ""; return this; };
  GMap.prototype.getBounds = function () { return new Bounds([this._ll(0, this._h), this._ll(this._w, 0)]); };
  GMap.prototype.fitBounds = function (b, opts) {
    opts = opts || {}; if (!(b instanceof Bounds)) b = new Bounds(b);
    if (!b.isValid()) return this;
    this._measure();
    var pad = opts.padding || [20, 20], pw = (pad[0] || 0) * 2, ph = (pad[1] != null ? pad[1] : pad[0] || 0) * 2;
    var sw = b.getSouthWest(), ne = b.getNorthEast(), z;
    for (z = opts.maxZoom || MAXZ; z > MINZ; z -= 0.25) {
      var a = project(ne.lat, sw.lng, z), c = project(sw.lat, ne.lng, z);
      if (Math.abs(c.x - a.x) <= this._w - pw && Math.abs(c.y - a.y) <= this._h - ph) break;
    }
    var cn = b.getCenter(); this._c = { lat: cn.lat, lon: cn.lng }; this._z = z; this._draw(); return this;
  };

  /* controls: zoom buttons, scale bar, attribution / offline note */
  GMap.prototype._ui = function () {
    var self = this, c = this._root;
    var zc = div("position:absolute;left:10px;top:10px;z-index:800;display:flex;flex-direction:column;box-shadow:0 1px 5px rgba(0,0,0,.35);border-radius:6px;overflow:hidden;background:#fff", c, "leaflet-control-zoom");
    [["+", "Zoom in", 1], ["−", "Zoom out", -1]].forEach(function (b) {
      var a = document.createElement("button"); a.type = "button"; a.textContent = b[0]; a.title = b[1]; a.setAttribute("aria-label", b[1]);
      a.style.cssText = "width:30px;height:30px;border:0;background:#fff;font:700 18px/1 system-ui,sans-serif;color:#17384c;cursor:pointer;margin:0;padding:0";
      a.addEventListener("click", function (e) { e.stopPropagation(); self.setZoom(Math.round(self._z) + b[2]); });
      a.addEventListener("mousedown", function (e) { e.stopPropagation(); });
      zc.appendChild(a); if (b[2] === 1) a.style.borderBottom = "1px solid #d5e1ea";
    });
    this._scale = div("position:absolute;left:10px;bottom:8px;z-index:800;font:600 11px system-ui,sans-serif;color:#17384c;background:rgba(255,255,255,.85);padding:2px 6px;border-radius:4px;pointer-events:none", c);
    this._attr = div("position:absolute;left:10px;bottom:30px;z-index:800;font:11px system-ui,sans-serif;color:#40596b;background:rgba(255,255,255,.88);padding:3px 7px;border-radius:4px;pointer-events:none;max-width:70%", c);
  };
  GMap.prototype._renderAttribution = function () {
    this._attr.innerHTML = this._tilesOK ? (this._attribution || "") :
      "<b>Offline basemap</b> · station positions are exact; street tiles appear when online";
  };

  /* interaction: drag, wheel, touch (pan + pinch), click */
  GMap.prototype._wire = function () {
    var self = this, c = this._root, drag = null;
    function down(x, y) { drag = { x: x, y: y, dx: 0, dy: 0, cx: self._c.lat, cy: self._c.lon, moved: false, o: self._origin() }; self._moved = false; c.style.cursor = "grabbing"; }
    function move(x, y) {
      if (!drag) return;
      var dx = x - drag.x, dy = y - drag.y;
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
      drag.moved = self._moved = true;
      drag.dx = dx; drag.dy = dy;
      self._base.style.transform = "translate3d(" + dx + "px," + dy + "px,0)";
      if (self._pcv) self._pcv.style.transform = "translate3d(" + dx + "px," + dy + "px,0)";
    }
    function up() {
      if (!drag) return;
      c.style.cursor = "grab";
      var was = drag.moved, dx = drag.dx, dy = drag.dy, o = drag.o;
      drag = null;
      self._base.style.transform = ""; if (self._pcv) self._pcv.style.transform = "";
      if (was) {
        var p = unproject(o.x + self._w / 2 - dx, o.y + self._h / 2 - dy, self._z);
        self._c = { lat: clamp(p.lat, -80, 80), lon: p.lon };
        self._draw();
        setTimeout(function () { self._moved = false; }, 0);
      }
    }
    c.addEventListener("mousedown", function (e) { if (e.button === 0) down(e.clientX, e.clientY); });
    window.addEventListener("mousemove", function (e) { move(e.clientX, e.clientY); });
    window.addEventListener("mouseup", up);
    c.addEventListener("click", function (e) {
      if (self._moved) return;
      var r = c.getBoundingClientRect();
      self.fire("click", { latlng: self._ll(e.clientX - r.left, e.clientY - r.top), originalEvent: e });
    });
    c.addEventListener("wheel", function (e) {
      e.preventDefault();
      var r = c.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
      var before = self._ll(mx, my); self._z = clamp(self._z + (e.deltaY < 0 ? 0.5 : -0.5), MINZ, MAXZ);
      var p = project(before.lat, before.lng, self._z), o = { x: p.x - mx, y: p.y - my }, q = unproject(o.x + self._w / 2, o.y + self._h / 2, self._z);
      self._c = { lat: q.lat, lon: q.lon }; self._schedule();
    }, { passive: false });
    var t0 = null;
    c.addEventListener("touchstart", function (e) {
      if (e.touches.length === 1) down(e.touches[0].clientX, e.touches[0].clientY);
      else if (e.touches.length === 2) { drag = null; t0 = { d: Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY), z: self._z }; }
    }, { passive: true });
    c.addEventListener("touchmove", function (e) {
      if (e.touches.length === 1) move(e.touches[0].clientX, e.touches[0].clientY);
      else if (e.touches.length === 2 && t0) { var d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY); self._z = clamp(t0.z + Math.log2(d / t0.d), MINZ, MAXZ); self._schedule(); }
    }, { passive: true });
    c.addEventListener("touchend", function () { t0 = null; up(); }, { passive: true });
  };

  GMap.prototype._schedule = function () { var s = this; if (s._raf) return; s._raf = requestAnimationFrame(function () { s._raf = 0; s._draw(); }); };

  /* drawing */
  GMap.prototype._draw = function () {
    var self = this;
    this._layers.forEach(function (l) { l._update(); });
    this._drawTiles(); this._drawGrid(); this._drawScale();
    Object.keys(self._tiles).length; // keep reference
  };

  GMap.prototype._drawTiles = function () {
    var self = this, tl = this._tileLayer; if (!tl) return;
    var tz = clamp(Math.round(this._z), MINZ, Math.min(MAXZ, tl.options.maxZoom || MAXZ)), k = Math.pow(2, this._z - tz), n = Math.pow(2, tz);
    var o = this._origin();
    // visible rect in tile-zoom pixel coordinates
    var x0 = Math.floor(o.x / k / TILE), x1 = Math.floor((o.x + this._w) / k / TILE), y0 = Math.floor(o.y / k / TILE), y1 = Math.floor((o.y + this._h) / k / TILE);
    var want = {};
    for (var x = x0; x <= x1; x++) for (var y = y0; y <= y1; y++) {
      if (y < 0 || y >= n) continue;
      var wx = ((x % n) + n) % n, key = tz + "/" + wx + "/" + y + "@" + x;
      want[key] = 1;
      var img = this._tiles[key];
      if (!img) {
        img = this._tiles[key] = svg("image", { width: TILE, height: TILE });
        img.setAttribute("href", tl._url.replace("{z}", tz).replace("{x}", wx).replace("{y}", y).replace("{s}", "a"));
        img.addEventListener("load", function () { if (!self._tilesOK) { self._tilesOK = true; self._renderAttribution(); self._drawGrid(); } });
        img.addEventListener("error", function () { this.style.display = "none"; });
        this._tg.appendChild(img);
      }
      img.setAttribute("x", (x * TILE * k - o.x).toFixed(1)); img.setAttribute("y", (y * TILE * k - o.y).toFixed(1));
      img.setAttribute("width", (TILE * k + 0.6).toFixed(1)); img.setAttribute("height", (TILE * k + 0.6).toFixed(1));
    }
    Object.keys(this._tiles).forEach(function (key) { if (!want[key]) { var im = self._tiles[key]; if (im.parentNode) im.parentNode.removeChild(im); delete self._tiles[key]; } });
  };

  GMap.prototype._drawGrid = function () {
    var g = this._grid; while (g.firstChild) g.removeChild(g.firstChild);
    if (this._tilesOK) return;                      // real street tiles are showing
    var w = this._w, h = this._h, nw = this._ll(0, 0), se = this._ll(w, h);
    var steps = [10, 5, 2, 1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.01, 0.005, 0.002], pxPerDeg = TILE * Math.pow(2, this._z) / 360, step = steps[steps.length - 1];
    for (var i = 0; i < steps.length; i++) { if (steps[i] * pxPerDeg >= 85) step = steps[i]; }
    var self = this, d = step < 0.01 ? 3 : step < 0.1 ? 2 : step < 1 ? 1 : 0;
    for (var lon = Math.ceil(nw.lng / step) * step; lon <= se.lng; lon += step) {
      var x = self._pt([nw.lat, lon]).x;
      svg("line", { x1: x, y1: 0, x2: x, y2: h, stroke: "#c9d8e3", "stroke-width": 1 }, g);
      var t = svg("text", { x: x + 4, y: h - 40, "font-size": 10, fill: "#7d94a5" }, g); t.textContent = lon.toFixed(d) + "°E";
    }
    for (var lat = Math.ceil(se.lat / step) * step; lat <= nw.lat; lat += step) {
      var y = self._pt([lat, nw.lng]).y;
      svg("line", { x1: 0, y1: y, x2: w, y2: y, stroke: "#c9d8e3", "stroke-width": 1 }, g);
      var t2 = svg("text", { x: 48, y: y - 4, "font-size": 10, fill: "#7d94a5" }, g); t2.textContent = lat.toFixed(d) + "°N";
    }
    // area names from the dataset (approximate anchors), only when zoomed in enough to be useful
    if (this._z >= 10.5 && typeof ZONE_ANCHORS !== "undefined") {
      ZONE_ANCHORS.forEach(function (a) {
        var p = self._pt([a[2], a[3]]); if (p.x < -40 || p.y < -20 || p.x > w + 40 || p.y > h + 20) return;
        svg("circle", { cx: p.x, cy: p.y, r: 2.5, fill: "#9db5c6" }, g);
        var tt = svg("text", { x: p.x + 6, y: p.y + 3.5, "font-size": 11, "font-weight": 600, fill: "#6d8799", "paint-order": "stroke", stroke: "#e6eef4", "stroke-width": 3 }, g); tt.textContent = a[1];
      });
    }
  };

  GMap.prototype._drawScale = function () {
    var m = metersPerPx(this._c.lat, this._z), cands = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000], best = cands[0];
    cands.forEach(function (v) { if (v / m <= 110) best = v; });
    var px = Math.round(best / m), lab = best >= 1000 ? (best / 1000) + " km" : best + " m";
    this._scale.innerHTML = '<span style="display:inline-block;width:' + px + 'px;border-bottom:2px solid #17384c;border-left:2px solid #17384c;border-right:2px solid #17384c;height:6px;vertical-align:middle;margin-right:6px"></span>' + lab;
  };

  /* ---------- public API ---------- */
  var L = window.L = {
    version: "mini-1.0",
    map: function (id, o) { return new GMap(id, o); },
    tileLayer: function (u, o) { return new TileLayer(u, o); },
    layerGroup: function () { return new LayerGroup(); },
    featureGroup: function () { return new LayerGroup(); },
    circleMarker: function (ll, o) { return new Vector("circleMarker", ll, o); },
    circle: function (ll, o) { return new Vector("circle", ll, o); },
    polyline: function (pts, o) { return new Vector("polyline", pts, o); },
    pointLayer: function (items, o) { return new PointLayer(items, o); },
    rectangle: function (b, o) { return new Vector("rectangle", b instanceof Bounds ? b : new Bounds(b), o); },
    latLng: toLL,
    latLngBounds: function (pts) { return new Bounds(pts); }
  };
  window.__miniLeaflet = true;
})();
