# Weather Aggregator

**Fishing weather for the Finnish coast and lakes, on one page.**

### [Open the app](https://makerblom.github.io/weather-aggregator/)

![Weather station readings and rain radar for Vaasa](docs/overview.jpg)

Planning a fishing trip often means checking several weather sites. Weather Aggregator puts forecasts and real measurements side by side for any spot in Finland. It does not tell you whether the fish will bite: it shows the numbers and leaves the conclusions to you.

The app is in Finnish and English and works on phones and computers. There is nothing to install and no account to create.

## What you can see

- **Forecasts side by side.** Yr and the Finnish Meteorological Institute (FMI) for up to 10 days: wind, gusts, wind direction, air pressure, temperature, rain, humidity and cloud cover. A separate column shows how much they disagree.
- **Weather station.** The latest readings from the nearest FMI station. You can switch to another station nearby.
- **Air pressure trend.** Three days of measured pressure, followed by the forecasts.
- **Rain radar.** The past one or three hours of rain, and a forecast for the next hour.
- **At sea.** Water level and whether it is rising or falling, wave height, wave buoys and water temperature.
- **On lakes.** Water level with its weekly trend, water temperature and ice thickness.
- **Sun and moon.** Rise and set times, and the moon phase.

![Wind, gust and air pressure charts comparing two forecasts with measurements](docs/charts.jpg)

## How to use it

1. **Pick a spot.** Search for a place or lake, tap the map, or use your location.
2. **Compare hour by hour.** Choose a day to see both forecasts from 00 to 24. Tap an hour for wind, gusts, pressure, humidity and more.
3. **Read the charts.** Drag across any chart to see the values, and all the other charts move to the same hour.
4. **Play the radar.** Blue on the timeline is measured rain, purple is forecast. You can choose 5 or 15 minute steps and change the speed.
5. **Save your spots.** Your regular places stay at the top of the page.

## Good to know

- **Not for navigation.** Check the [official FMI warnings](https://en.ilmatieteenlaitos.fi/warnings) before you go out on the water.
- **Ice thickness is one measurement, at one point, on one day.** Always test the ice yourself.
- **Wave height is for open water.** Among islands the app uses the nearest open-water point, so sheltered water is usually calmer.
- **The rain forecast moves existing rain along its current path.** It cannot see showers that form or fade on the way, so trust it most for the first half hour.
- **Lake data is updated once a day at most,** and not every lake has a gauge.

## Privacy

The app has no account, cookies or analytics of its own. Saved spots and settings stay in your browser. To fetch data, your browser sends the chosen location directly to the weather services listed below.

## Data sources

| Data | Source |
|---|---|
| Yr forecast, sun and moon | [MET Norway](https://api.met.no/) |
| FMI forecast, weather stations, radar, sea level, waves | [Finnish Meteorological Institute open data](https://en.ilmatieteenlaitos.fi/open-data) |
| Lake levels, ice and lake water temperature | [Finnish Environment Institute (Syke)](https://www.syke.fi/) |
| Map | [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) |
| Place search | [Open-Meteo](https://open-meteo.com/) and [GeoNames](https://www.geonames.org/) |

Data from MET Norway, FMI and Syke is used under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and has been adapted for display. This is an independent project and is not affiliated with any of these organisations.

## How it is built

Plain HTML, CSS and JavaScript, with no build step, server or API keys. Your browser fetches everything straight from the open data services.

- **Radar:** the app reads FMI's raw radar files and draws them itself, on a 250 m grid when zoomed in.
- **Rain forecast:** it compares recent radar images to work out how the rain is moving, then carries the newest image forward.
- **Libraries:** [Leaflet](https://leafletjs.com/) for the map and the [Inter](https://rsms.me/inter/) typeface.

To run it on your own computer:

```
git clone https://github.com/makerblom/weather-aggregator.git
cd weather-aggregator
python -m http.server
```

Then open http://localhost:8000.

## Author

Made by Max Åkerblom. See more of my projects in my [GIS portfolio](https://makerblom.github.io).

Found a problem or have an idea? [Open an issue](https://github.com/makerblom/weather-aggregator/issues).
