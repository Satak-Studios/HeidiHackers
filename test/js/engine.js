"use strict";
/* engine.js - region-agnostic analysis (any city, state or all-India). Needs analysis.js. Zones come from a CSV:
   zone,ev_prev,ev_curr,ev_stock(optional),lat,lon   (lat/lon = zone centre). Same code for 5 RTAs or 36 states. */
const Engine = (() => {
  const W0 = { D: 0.5, A: 0.3, M: 0.2 }, CT = 0.6;
  const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
  function parseZones(text) {
    const t = parseCsvRows(text), h = t[0].map(x => x.toLowerCase().replace(/[^a-z0-9]+/g, "_"));
    const c = n => h.indexOf(n), out = [];
    for (let i = 1; i < t.length; i++) {
      const r = t[i], g = n => parseFloat(r[c(n)]);
      if (!r[c("zone")] || !isFinite(g("lat")) || !isFinite(g("lon"))) continue;
      out.push({ id: r[c("zone")].trim(), prev: g("ev_prev") || 0, curr: g("ev_curr") || 0, stock: g("ev_stock") || 0, lat: g("lat"), lon: g("lon") });
    }
    return out;
  }
  // station -> zone: its own `zone` column if it names a known zone (boundary 1.0), else nearest centre (0.5, approximate)
  function assign(st, zones, maxKm) {
    const ids = new Set(zones.map(z => z.id));
    return st.map(s => {
      if (s.zone && ids.has(s.zone)) return { ...s, z: s.zone, bnd: 1 };
      let b = null; zones.forEach(z => { const d = haversineKm(s.lat, s.lon, z.lat, z.lon); if (!b || d < b.d) b = { z: z.id, d }; });
      return { ...s, z: b && b.d <= maxKm ? b.z : null, bnd: 0.5 };
    });
  }
  // growth fitted from the VAHAN series (prev -> curr year), clamped; low/high = 0.6x / 1.4x. Falls back to 15/25/35 %.
  function growth(z) {
    if (z.prev > 0 && z.curr > 0) { const g = Math.min(1, Math.max(0.05, z.curr / z.prev - 1)); return { fitted: true, low: 0.6 * g, base: g, high: 1.4 * g }; }
    return { fitted: false, ...GROWTH };
  }
  function conf(sts) {
    const age = s => { const d = Date.parse(s.verified); return isNaN(d) ? Infinity : (Date.now() - d) / 864e5; };
    const c = { coord: mean(sts.map(s => (String(s.lat).split(".")[1] || "").length >= 4 ? 0.7 : 0.2)),
      meta: mean(sts.map(s => [s.conn.some(k => k.type !== "Unknown"), s.kw > 0 || s.conn.some(k => k.kw), !!s.operator, !!s.access].filter(Boolean).length / 4)),
      fresh: mean(sts.map(s => Math.max(0, 1 - age(s) / 180))), boundary: mean(sts.map(s => s.bnd)) };
    return { ...c, C: 0.35 * c.coord + 0.25 * c.meta + 0.25 * c.fresh + 0.15 * c.boundary };
  }
  const slowShare = sts => { const cs = sts.flatMap(s => s.conn); return cs.length ? cs.filter(k => !(k.kw >= 22)).length / cs.length : 1; };
  function score(rows, w) {
    const D = percentileRanksP95(rows.map(r => r.pressure)), A = percentileRanksP95(rows.map(r => r.access)), M = percentileRanksP95(rows.map(r => r.slow));
    return rows.map((r, i) => w.D * D[i] + w.A * A[i] + w.M * M[i]);
  }
  const rank = a => { const o = a.map((v, i) => [v, i]).sort((x, y) => y[0] - x[0]), r = []; o.forEach(([, i], k) => r[i] = k); return r; };
  function spearman(a, b) { const n = a.length, ra = rank(a), rb = rank(b); return n < 3 ? 1 : 1 - 6 * ra.reduce((s, x, i) => s + (x - rb[i]) ** 2, 0) / (n * (n * n - 1)); }
  function analyse(stations, zones, o) {
    o = Object.assign({ r: 40, t: 3, k: 6, assumed: 2, maxKm: zones.length > 20 ? 900 : 15, scen: "base" }, o);
    const st = assign(stations, zones, o.maxKm);
    const rows = zones.map(z => {
      const sts = st.filter(s => s.z === z.id), usable = sts.reduce((s, x) => s + usableConnectors(x, o.assumed), 0), E = z.stock || z.prev + z.curr, g = growth(z);
      const live = sts.filter(s => s.status !== "Not Operational");
      return { ...z, n: sts.length, E, usable, g, hasEv: E > 0, ...conf(sts), pressure: usable > 0 ? E / usable : E || 0,
        access: live.length ? Math.min(...live.map(s => haversineKm(z.lat, z.lon, s.lat, s.lon))) : 99, slow: slowShare(sts),
        req: Object.fromEntries(["low", "base", "high"].map(s => [s, requirement(E, g[s], o.t, o.r, usable, o.k)])) };
    });
    const G = score(rows, W0);
    rows.forEach((r, i) => { r.G = G[i]; r.ok = r.C >= CT && r.hasEv; r.tier = !r.hasEv ? "Add EV counts" : r.C < CT ? "Insufficient data (indicative G)" : r.G >= 0.66 ? "Priority review" : r.G >= 0.4 ? "Moderate" : "Lower need"; });
    // sensitivity 1: extra connectors as r changes. 2: do zone ranks survive weight changes (24 fixed perturbations)?
    const sens = [20, 40, 60].map(r => ({ r, extra: rows.map(z => requirement(z.E, z.g.base, o.t, r, z.usable, o.k).extra) }));
    const base = rows.map(r => r.G), rho = [], top = rows.length >= 4 ? Math.min(3, rows.length - 1) : 1, topB = new Set(rank(base).map((x, i) => x < top ? i : -1).filter(i => i >= 0));
    let keep = 0, runs = 0;
    for (let i = 0; i < 24; i++) {
      const p = [W0.D + ((i % 3) - 1) * 0.15, W0.A + (((i >> 1) % 3) - 1) * 0.15, W0.M + (((i >> 2) % 3) - 1) * 0.15].map(x => Math.max(0.05, x)), s = p[0] + p[1] + p[2];
      const G2 = score(rows, { D: p[0] / s, A: p[1] / s, M: p[2] / s }); rho.push(spearman(base, G2));
      const t2 = new Set(rank(G2).map((x, j) => x < top ? j : -1).filter(j => j >= 0)); keep += [...topB].filter(j => t2.has(j)).length / top; runs++;
    }
    return { rows, o, sens, stab: { rho: mean(rho), topKeep: keep / runs, top }, unassigned: st.filter(s => !s.z).length, total: st.length };
  }
  function recsCsv(res) {
    const s = res.o.scen, ln = ["rank,zone,tier,gap_score,confidence,stations,usable_connectors,evs,growth_used,target_connectors,extra_connectors,new_sites"];
    [...res.rows].sort((a, b) => b.G - a.G).forEach((r, i) => ln.push([i + 1, JSON.stringify(r.id), JSON.stringify(r.tier), r.G.toFixed(3), r.C.toFixed(2), r.n, r.usable.toFixed(1), r.E, (r.g[s] * 100).toFixed(1) + "%" + (r.g.fitted ? "(fitted)" : "(default)"), r.req[s].target, r.req[s].extra, r.req[s].sites].join(",")));
    return ln.join("\n");
  }
  // corridor: sample the line A->B every 5 km; flag the stretches where no usable charger is within `reach` km
  function corridor(stations, a, b, reach = 25) {
    const L = haversineKm(a[0], a[1], b[0], b[1]), n = Math.max(2, Math.ceil(L / 5)), live = stations.filter(s => s.status !== "Not Operational"), gaps = [];
    for (let i = 0; i <= n; i++) {
      const la = a[0] + (b[0] - a[0]) * i / n, lo = a[1] + (b[1] - a[1]) * i / n, d = live.length ? Math.min(...live.map(s => haversineKm(la, lo, s.lat, s.lon))) : 999;
      if (d > reach) gaps.push({ km: Math.round(L * i / n), lat: la, lon: lo, nearest: d });
    }
    return { lengthKm: L, gaps };
  }
  return { parseZones, analyse, recsCsv, corridor, growth };
})();
