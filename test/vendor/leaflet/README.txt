Put the Leaflet files here so the maps work without any CDN:
1. Download Leaflet 1.9.4 from https://leafletjs.com/download.html (the "leaflet.zip" link).
2. From the zip copy: leaflet.js, leaflet.css and the whole images/ folder into this folder.
Result: vendor/leaflet/leaflet.js, vendor/leaflet/leaflet.css, vendor/leaflet/images/...
No API key is needed. Map tiles still come from OpenStreetMap; with no internet the map shows a plain background with your stations and zones.
