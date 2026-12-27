# Weather Aggregator

Fishing weather for the Finnish coast and lakes. Puts forecasts and measurements side by side so you can draw your own conclusions. Plain HTML, CSS and JavaScript: no build step, no server, no API keys.

## Publish on GitHub Pages

1. Create a repository, for example `weather-aggregator`, and upload everything in this folder to its root (`index.html` must be at the top level).
2. In the repository, open Settings, then Pages. Under "Build and deployment" choose "Deploy from a branch", `main`, `/ (root)`.
3. The site appears at `https://<user>.github.io/weather-aggregator/`.

With your own domain, enter it on the same Pages screen and add the DNS records GitHub asks for. All paths are relative, so nothing in the code changes.

To try it on your own computer, run `python -m http.server` in this folder and open http://localhost:8000.

## Data sources

| What | Source | Notes |
|---|---|---|
| Forecast "Yr" | MET Norway Locationforecast 2.0 | Hourly for a few days, then 6-hourly |
| Forecast "Ilmatieteen laitos" | FMI open data, edited forecast | Hourly, about 10 days |
| Weather station | FMI weather stations | Latest readings (every 10 min) and 3 days of history. Nearest station with wind by default, others selectable. Tiles a station does not measure are hidden; pressure then comes from the nearest station that has it |
| Rain radar | FMI open WMS | Past 2 hours, newest image about 15 min old |
| Sea level | FMI gauges and sea level model | Trend: change over 3 h, steady if under 2 cm |
| Waves | FMI WAM model and wave buoys | Among islands, uses the nearest open-water point |
| Lake level, ice, water temperature | Syke hydrology API | Daily. Trend: change over 7 days, steady if under 1 cm |
| Sun and moon | MET Norway Sunrise 3.0 | |
| Nautical chart | Traficom | Visible from zoom level 9 |
| Place search | Open-Meteo geocoding (GeoNames) | Free for non-commercial use |
| Foreca | Link only | Its API is paid |

## If the site gets popular

MET Norway allows direct browser calls for low-traffic sites and asks busy ones to use a caching proxy. A small Cloudflare Worker or Netlify function in front of `api.met.no` is enough: change the addresses in `js/sources.js`. The same function could hold a Foreca API key.

## Files

- `js/sources.js`: every data request, returns unified data. Add a new forecast here.
- `js/app.js`: page state and rendering. `MODELS` lists the forecasts shown.
- `js/charts.js`: SVG charts and icons. `js/map.js`: map and radar. `js/i18n.js`: Finnish and English text.
- `css/style.css`: colours are variables at the top.
- `vendor/`: Leaflet (BSD-2) and Inter (OFL), used where Apple's own system font is not available.

Saved spots, language and theme are stored in the visitor's own browser.
