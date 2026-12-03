"""Merge OCM + OSM station CSVs, keep provenance, assign each site to its nearest zone.
Usage:  python scripts/merge_stations.py
Needs:  OCM (data/stations_india_ocm.csv or data/stations.csv), data/stations_tgov.csv, data/stations_osm.csv,
        data/zones.csv. Any source file that is missing is skipped.
        zones.csv columns: zone_id,zone_name,latitude,longitude  (fill in from a source you can cite,
        e.g. the RTA office locations; zones are APPROXIMATE - nearest centre, not official polygons)
Writes: data/stations_merged.csv  (one row per site and connector type)
        data/stations_sites.csv   (one row per site)
Rules:  sources within DEDUP_M metres are one site; OCM is the primary source, OSM fills gaps.
        Connector rows come from ONE source per site so the same plug is never counted twice.
        Nothing is guessed: blanks stay blank, status stays Unknown unless a source says otherwise."""
import math
from pathlib import Path
import pandas as pd

DEDUP_M = 50.0
DATA = Path(__file__).resolve().parents[1] / "data"
PRIORITY = {"OCM": 0, "TGOV": 1, "OSM": 2}
HYD = (17.20, 78.20, 17.65, 78.70)   # south, west, north, east: pilot area only (the national layer stays separate)

# Canonical connector names. Add the IS 17017 section numbers once checked against the guideline.
CONNECTORS = {"ccs (type 2)": "CCS2", "ccs2": "CCS2", "type 2": "Type 2 (AC)", "type 2 (socket only)": "Type 2 (AC)",
              "type 2 (tethered connector)": "Type 2 (AC)", "chademo": "CHAdeMO", "type 1 (j1772)": "Type 1 (AC)",
              "ccs (type 1)": "CCS1", "schuko": "Schuko", "gb/t": "GB/T", "tesla supercharger": "Tesla"}


def canon(name):
    return CONNECTORS.get(str(name).strip().lower(), "Unknown" if str(name).strip().lower() in ("", "unknown", "nan") else str(name).strip())


def hav_m(a, b, c, d):
    p1, p2 = math.radians(a), math.radians(c)
    h = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(d - b) / 2) ** 2
    return 2 * 6371000 * math.asin(math.sqrt(h))


def load(path, src):
    df = pd.read_csv(path, dtype=str, keep_default_na=False).drop_duplicates()
    df["src"] = src
    df["connector_type"] = df["connector_type"].map(canon)
    for c in ("latitude", "longitude"):
        df[c] = pd.to_numeric(df[c], errors="coerce")
    return df.dropna(subset=["latitude", "longitude"])


def cluster(sites):
    """Greedy: highest-priority sites seed clusters; others join a seed within DEDUP_M."""
    sites = sites.sort_values(by="src", key=lambda s: s.map(PRIORITY)).reset_index(drop=True)
    seeds, labels = [], []
    for _, s in sites.iterrows():
        for i, (la, lo) in enumerate(seeds):
            if hav_m(s.latitude, s.longitude, la, lo) <= DEDUP_M:
                labels.append(i); break
        else:
            seeds.append((s.latitude, s.longitude)); labels.append(len(seeds) - 1)
    sites["cluster"] = labels
    return sites


def has_info(g):
    return ((g.connector_type != "Unknown") | (g.quantity != "")).any()


def main():
    ocm = DATA / "stations_india_ocm.csv"
    files = [(ocm if ocm.exists() else DATA / "stations.csv", "OCM"), (DATA / "stations_tgov.csv", "TGOV"),
             (DATA / "stations_osm.csv", "OSM")]
    df = pd.concat([load(f, s) for f, s in files if f.exists()], ignore_index=True)
    df = df[df.latitude.between(HYD[0], HYD[2]) & df.longitude.between(HYD[1], HYD[3])]
    sites = cluster(df.drop_duplicates("station_id")[["station_id", "src", "latitude", "longitude"]])
    df = df.merge(sites[["station_id", "cluster"]], on="station_id")
    site_rows, conn_rows = [], []
    for k, g in df.groupby("cluster"):
        srcs = sorted(g.src.unique(), key=PRIORITY.get)
        main_src = next((s for s in srcs if has_info(g[g.src == s])), srcs[0])
        prim = g[g.src == srcs[0]].iloc[0]
        dates = pd.to_datetime(g.last_verified_date.replace("", pd.NA), errors="coerce", utc=True)
        site = {"site_id": f"ST-{k + 1:04d}", "station_name": prim.station_name, "latitude": prim.latitude,
                "longitude": prim.longitude, "operator": next((o for o in g.operator if o and "Unknown" not in o), ""),
                "address": next((a for a in g.address if a), ""), "access_restrictions": prim.access_restrictions,
                "sources": "+".join(srcs), "member_ids": ";".join(sorted(g.station_id.unique())),
                "source_urls": ";".join(sorted(g.source_url.unique())), "retrieval_date": g.retrieval_date.max(),
                "last_verified_date": dates.max().isoformat() if dates.notna().any() else "",
                "operational_status": next((s for s in g.operational_status if s and s != "Unknown"), "Unknown"),
                "coordinate_quality": prim.coordinate_quality, "connector_source": main_src}
        use = g[g.src == main_src]
        qty = pd.to_numeric(use.quantity, errors="coerce")
        site["connectors_known"] = int(qty.sum()) if qty.notna().any() else ""
        site["connector_rows_unknown_qty"] = int(qty.isna().sum())
        site_rows.append(site)
        for _, r in use.iterrows():
            conn_rows.append({**{c: site[c] for c in ("site_id", "station_name", "latitude", "longitude", "sources",
                                                      "last_verified_date", "operational_status", "access_restrictions")},
                              "connector_type": r.connector_type, "rated_power_kw": r.rated_power_kw, "quantity": r.quantity})
    sites_df, conn_df = pd.DataFrame(site_rows), pd.DataFrame(conn_rows)
    zpath = DATA / "zones.csv"
    if zpath.exists():
        z = pd.read_csv(zpath).dropna(subset=["latitude", "longitude"])
        if len(z):
            def near(r):
                d = [(hav_m(r.latitude, r.longitude, q.latitude, q.longitude), q.zone_id) for q in z.itertuples()]
                m = min(d); return pd.Series({"zone_id": m[1], "dist_to_zone_centre_km": round(m[0] / 1000, 2)})
            sites_df = pd.concat([sites_df, sites_df.apply(near, axis=1)], axis=1)
            conn_df = conn_df.merge(sites_df[["site_id", "zone_id"]], on="site_id")
    else:
        print("data/zones.csv not found: zones not assigned.")
    sites_df.to_csv(DATA / "stations_sites.csv", index=False)
    conn_df.to_csv(DATA / "stations_merged.csv", index=False)
    print(f"{len(df.station_id.unique())} source stations -> {len(sites_df)} sites; "
          f"{(sites_df.sources.str.contains("+", regex=False)).sum()} confirmed by both sources")
    if "zone_id" in sites_df:
        print(sites_df.groupby("zone_id").size().to_string())


if __name__ == "__main__":
    main()
