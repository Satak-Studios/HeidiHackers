# ShakthiNav

EV charging map, density analysis and community status reports for Hyderabad.
Plain HTML, CSS and JavaScript. There is no build step.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Page structure |
| `css/styles.css` | All styling |
| `data/stations.js` | The 100 station rows and the illustrative mechanic / P2P markers |
| `js/analysis.js` | Distance, DBSCAN, gap and confidence scores, requirement estimate |
| `js/reports.js` | Community report rules and anti-abuse checks |
| `js/app.js` | Map, directory, nearest charger, dashboard, report dialog |

## Run locally

Open `index.html` in a browser, or serve the folder:

    python3 -m http.server 8000

The map tiles and Leaflet load from the internet, so you need a connection.

## Deploy to GitHub Pages

1. Put all files at the root of your repository (keep the folder structure).
2. Repository **Settings → Pages → Build and deployment**: source = *Deploy from a branch*,
   branch = `main`, folder = `/ (root)`.
3. Your site is published at `https://<user>.github.io/<repository>/`.

Any static host (Netlify, Vercel, Cloudflare Pages) works the same way.

## Replace the station data

Edit `data/stations.js`. Each row is `[name, latitude, longitude, powerKw]` (`powerKw` optional).
You can also import a CSV from the **About & data** tab: `name,latitude,longitude[,powerKw]`.

Until real operator data is connected, power, connector counts and verification dates are
generated placeholders (see `buildStations` in `js/analysis.js`). EV counts per region are
placeholders in `REGION_EV_COUNT` and should be replaced with aggregate VAHAN figures.

## Community reports

By default reports are stored in the visitor's browser only, so a status needs one verified report.
For shared status across visitors, run a backend and set `REPORT_CONFIG.apiBase` in `js/reports.js`.
The quorum then becomes 3 distinct verified accounts, and the page expects:

| Endpoint | Request | Response |
| --- | --- | --- |
| `POST /otp/send` | `{ phone }` | `{}` |
| `POST /otp/verify` | `{ phone, code }` | `{ account }` |
| `GET /reports` | none | list of `{ stationId, account, device, status, time, verified }` |
| `POST /reports` | one report record | `{}` |

Browser checks can be bypassed, so the backend must repeat the geofence, rate-limit, cooldown,
OTP and quorum rules and keep IP-based limits.

To try the report flow away from a charger, open the site with `?testMode=1`; a checkbox then
treats your location as the selected charger. Do not advertise this URL on the live site.
