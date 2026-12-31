# Haulcast

Weather-aware truck routing. Enter a trip, a departure time and a load weight. Haulcast finds three
routes, checks the forecast at every checkpoint **for the moment your truck gets there**, and
recommends the safest one. Then it helps with the drive itself: where to sleep while a storm passes,
what to watch for on the way, and where to park.

**Try it: [haulcast-pi.vercel.app](https://haulcast-pi.vercel.app)**

![Three routes from Chicago to Denver. A simulated storm closes the two through Omaha, so the longer southern route is recommended. A blue sign offers another way: sleep at a truck stop in Iowa until the storm has passed.](docs/day.webp)

<details>
<summary>Ride along through the storm, and the app on a phone</summary>

![The map follows the truck through the storm, tilted like the view from the cab. A sign warns of a crosswind from the right in 26 miles.](docs/ride.webp)

<img src="docs/phone.webp" width="300" alt="The same trip on a phone, with the map above the results">

</details>

## Run it

With Docker:

```bash
docker compose up --build
```

Then open http://localhost:8000. No API keys are needed.

For development, start the API and the web app in two terminals. You need
[uv](https://docs.astral.sh/uv/) and Node 22.

```bash
cd backend && uv sync && DJANGO_DEBUG=1 uv run python manage.py runserver
```

```bash
cd frontend && npm install && npm run dev
```

**Calm weather today?** Turn on "Simulate a winter storm" in the form. It replaces the forecast with
a storm on the fastest route, so you can see the risk rules and the recommendation react. The app
labels it as simulated everywhere.

## What it does

| The brief asks for | In the app |
| --- | --- |
| 3 route options from a routing API | Three distinct routes, legal for the truck's weight. See [Three real routes](#three-real-routes) |
| Weather every 10 / 25 / 50 miles, at the truck's ETA | Each checkpoint has its own ETA, from the speed of each road section plus required rest stops |
| Risk from the given thresholds and load rules | [`risk.py`](backend/planner/domain/risk.py) holds every threshold, as data. "Risk rules" in the app shows the same table |
| Recommend the best route | [`recommendation.py`](backend/planner/domain/recommendation.py) ranks them, and the app says why in one sentence |
| Routes, checkpoints, risk, ETAs and summaries on a map | All on the map. Tap a checkpoint for its details |
| Corridor heatmap with a 0–48 hour slider | Drawn on the graphics card. The truck moves along the route as the hours pass |

## Beyond the brief

A ranking tells a driver which road to take. These answer what they ask next.

| A driver asks | Haulcast answers |
| --- | --- |
| Can I let the storm pass? | **Sleep through the storm.** A long trip needs ten hours off anyway. Haulcast tries real truck stops along every route, with waits from 1 to 12 hours, and offers the stop that avoids the most dangerous miles |
| Would leaving later help? | The same comparison for each of the next 24 hourly departures |
| Will I make my appointment? | Enter one, and every route says how early or late it is, and when you have to leave at the latest |
| What do I have to watch for? | **The road ahead**, sign by sign: rough stretches, crosswinds on the side of the trailer they hit, black ice, whiteouts, low sun, diesel that can gel, darkness and time zones. To read, to hear, or on paper |
| Is there an official warning? | Alerts from the National Weather Service, matched to the hour you pass. They stand on the route cards, because a forecaster can know better than the forecast that ranks the routes |
| Where can I park? | The last truck stops before each required rest, from 4,500 across the country |
| What will it be like? | **Ride along**: the map follows the truck through the forecast, and announces what comes next. "Follow me" uses your real position instead, which never leaves your device |
| What if I lose the signal? | The app and your last trips open without one, with the time of their forecast |
| I'm already on my way | A trip under way opens where the truck is by now. One press checks the rest of it again from there, with the hours you have already driven |
| Where is it rough today? | The start page ranks 14 of the busiest freight corridors for the next 24 hours. One click plans any of them |
| Can I just type it? | "Chicago to Denver tomorrow 6am, 42k" is enough |

Your last trips stay on your device. Open one again, and it says what the forecast has changed.

## How a trip is planned

```mermaid
flowchart LR
  A[Trip] --> B[Find 3 distinct routes]
  B --> C[Place checkpoints<br/>and time each one]
  C --> D[Forecast at<br/>place + ETA]
  D --> E[Risk per checkpoint<br/>with load rules]
  E --> F[Rank routes]
  E --> G[Try later departures]
  B -. shown at once .-> M[Map]
  F --> M
```

```
backend/planner/
  domain/      The rules: risk, ETAs, ranking, rest, hazards. Plain Python, no Django, no network.
  providers/   One small client per outside service, behind a shared interface.
  services/    Puts the two together: finds routes, fetches weather, plans the trip.
  api/         Checks input, shapes output, turns errors into safe messages.
  data/        Towns, truck stops and freight corridors, with the scripts that made them in scripts/.
frontend/src/
  start/       The freight board.
  trip/        The form, one-line entry, share links and the last trips.
  routes/      Route comparison, the storm stop, checkpoints, departure outlook.
  road/        The road ahead: turns a route into signs, and reads them aloud.
  drive/       Ride along, GPS, and planning on from where the driver is.
  map/         The map, with the heatmap under map/heatmap and the wind under map/wind.
  timeline/    The forecast slider, its clock and the chart along the road.
```

## Decisions where the brief leaves room

| Question | Choice | Why |
| --- | --- | --- |
| Is 34.6 mph Moderate or High? The table says 25–34 and 35–44. | Moderate. Bands run up to the next one's start. | It is the reading that also fits "< 25" and "≥ 55" |
| 0.25 in/hr of rain is in two columns. | The higher level | When in doubt, the safer answer |
| Where do No Travel miles rank? The brief's order starts at Severe. | Above Severe | Otherwise a route through a closed road could win for having no "Severe" miles |
| Wind or gusts? | Wind decides the level. Gusts are shown next to it. | The rules say wind |
| Which miles does a checkpoint speak for? | The road nearest to it, half-way to its neighbours | The miles then add up to exactly the route's length |
| When are two routes tied? | When the numbers shown to the driver are equal | 12.3 Severe miles should not lose to 12.1 and overrule a two-hour difference |
| Do crosswinds, ice or fog change the risk level? | No. They get a yellow sign, and the level follows the brief's table alone | A 40 mph wind from the side is worse than one from the front, but a level that differs from the table would be hard to trust |
| When is a stop worth suggesting? | If it leaves fewer dangerous miles than the best route, or as few and arrives at least 15 minutes sooner | It must beat the recommendation on the recommendation's own terms |
| Does the ETA include rest? | Yes: 30 minutes after 8 hours of driving, and 10 hours after 11 hours of driving or 14 on duty (49 CFR 395.3). Hours driven before the trip count. It can be switched off for teams. | A 1,000-mile trip takes 27 hours, not 17. Without rest, the weather would be looked up at the wrong time for the whole second day |

One detail that is easy to get wrong: forecasts give wind *at* each hour, but rain and snow for the
hour that *ends* then. A truck passing at 2:20 PM needs the wind between the 2 and 3 PM values, and
the rain stamped 3 PM. [`weather.py`](backend/planner/domain/weather.py) handles this, and has tests
for it.

## Three real routes

Routing services treat alternatives as optional and often return one. Haulcast then asks for a route
through the largest town well off to one side, and keeps it only if it shares less than 80% of its
road with the others. It has to be a real town: routing through an arbitrary point makes a truck
leave the highway and double back.

Routes come from Valhalla's truck profile, which knows weight and height limits and hazmat bans. The
load is included in the truck's weight. Its public server only accepts trips up to 930 miles in a straight
line. Longer trips use OSRM, which routes cars, and the app tells the driver to check restrictions.

## The heatmap

The corridor forecast is uploaded to the graphics card once, as a 3D texture: longitude, latitude and
time. Moving the slider changes a single number, and the hardware blends between places and hours.
Nothing on the page re-renders except one line of text. Playing the forecast, with the chart open,
takes about 4 ms of main-thread work per frame, out of the 16.7 ms available at 60 frames a second.

On the wind layer, 700 streaks drift with the forecast wind, so a driver sees where it hits the
trailer. They are drawn in one call, only while that layer is on, and stand still for people who ask
their system for less motion.

Colours always mean a risk level for *your* load. Over 40,000 lb, High disappears from the wind legend,
because the load rules turn it into Severe.

## Outside services

All are free and need no key. Each has a backup, and one that fails is left alone for five minutes.

| For | First | Then |
| --- | --- | --- |
| Routes | [Valhalla](https://valhalla.github.io/valhalla/) (truck profile) | [OSRM](https://project-osrm.org/) (cars, with a warning) |
| Weather | [Open-Meteo](https://open-meteo.com/) (many places per request) | [MET Norway](https://api.met.no/) (one place per request, so about 5 seconds slower) |
| Official warnings | [National Weather Service](https://www.weather.gov/documentation/services-web-api) | The app says that it could not check |
| Truck stops | 4,500 bundled, from [Overture Maps](https://overturemaps.org/) | |
| Places | 17,000 bundled towns, instantly | [Photon](https://photon.komoot.io/) for addresses, then Open-Meteo |
| Map tiles | [OpenFreeMap](https://openfreemap.org/) | The routes still draw without a base map |

Open-Meteo limits free use by IP address, and cloud hosts share theirs, so the backup matters in
production. If no weather service answers, the app says so. It never treats missing weather as calm.

## Security

- **Nothing to steal.** No database, accounts, sessions or cookies. A trip is worked out and forgotten.
- **Private by design.** Share links keep the trip after `#`, which browsers never send to a server.
  The last trips and their forecasts are kept in your own browser, and "Forget" removes both. "Follow
  me" compares your position with the route on your device. Only "Check the rest from here" sends it,
  because a route has to start somewhere. Logs name the service that failed, never where a driver is
  going.
- **Strict input.** Every field has a type and a range, unknown fields are refused, and bodies over
  10 KB are rejected.
- **Not a free proxy.** The heatmap and the warnings only accept tokens signed by the server, so nobody
  can use the API to query places of their choice. Every endpoint is rate-limited.
- **Outgoing requests** go to fixed addresses, never follow redirects, and have time and size limits.
- **Browser protections.** The content security policy starts from `default-src 'none'`, with no
  inline scripts or styles. Fonts and scripts are served from the app itself. HSTS, no framing, and no
  access to camera or microphone.
- **Safe defaults.** The app refuses to start without a secret key, and debug mode is off unless
  switched on. The container runs as an ordinary user on a read-only filesystem.
- **Dependencies** are locked with hashes and audited on every push.

These promises are tests: see [`test_security.py`](backend/tests/api/test_security.py).

## Tests

| Command | Covers |
| --- | --- |
| `cd backend && uv run pytest` | Both sides of every risk threshold, ETAs and rest, ranking, hazards, storm stops, each service's answers and failures, the API and its security |
| `cd frontend && npm test` | Truck position over time, heatmap and wind, the briefing, typed trips, appointments, share links, the form by keyboard |
| `cd frontend && npm run build && npm run e2e` | The whole app in a browser, on desktop and phone, with an accessibility audit in both colour schemes |

The browser tests need `npx playwright install chromium` once. They replace the outside services with
[`stub_upstreams.py`](backend/tests/stub_upstreams.py), which also lets you work offline.

## Deploy to Vercel

[`vercel.json`](vercel.json) deploys the web app and the API as one project, on one address.

1. Import the repository at [vercel.com/new](https://vercel.com/new). Leave the root directory as it is.
2. Add the environment variable `DJANGO_SECRET_KEY`. Make a value with:
   ```bash
   python3 -c "import secrets; print(secrets.token_urlsafe(50))"
   ```
3. Add `UPSTREAM_USER_AGENT` too, with the site's address and a way to reach you. MET Norway asks every
   app for this, and may refuse those that leave it out.
4. Deploy. [`.env.example`](.env.example) lists the optional settings.

Any host that runs containers works too, using the [`Dockerfile`](Dockerfile).

## Known limits

- A storm smaller than the checkpoint spacing can sit between two checkpoints. On short trips the app
  offers to check every 10 miles.
- Truck stops are places on a map, not free spaces. The app can't tell whether a lot is full.
- Warnings cover the United States only. A simulated storm has none, because no office issued it.
- Rate limits and caches are kept per server process. With many instances, add a shared limit in front.
- The public routing and weather servers are for light, non-commercial use. A real fleet would run its
  own Valhalla and use a paid weather plan. Both are settings, not code changes.

Map data © OpenStreetMap contributors. Town names from GeoNames (CC BY 4.0). Weather from Open-Meteo
(CC BY 4.0) and MET Norway (CC BY 4.0). Truck stops from Overture Maps (CDLA-Permissive-2.0). The
diesel price that the comparison starts from is the
[EIA's national average](https://www.eia.gov/petroleum/gasdiesel/) at the end of 2026.
