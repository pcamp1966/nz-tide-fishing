# Tide and Fishing

Weather, tides, bite times and a boating call for spots around New Zealand. A static web app: no server and no build step.

- `core.js`: tide, bite, limit and time calculations. `npm install && npm test` checks them.
- `app.js`, `style.css`, `index.html`: the screens.
- `data/`: tide tables made from LINZ files by `python3 tools/build_tides.py`, run from this folder. They cover December 2026 to the end of 2028. To extend them, change the years in the script.
- Wind and waves come from Open-Meteo, free for non-commercial use.

A guide only. Not for navigation.
