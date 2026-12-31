"""Production settings, with a throwaway key and service addresses that do not exist."""

import os

os.environ["DJANGO_SECRET_KEY"] = "tests-only"
os.environ["DJANGO_ALLOWED_HOSTS"] = "testserver"
os.environ.pop("DJANGO_DEBUG", None)

from config.settings import *  # noqa: F403

VALHALLA_URL = "https://valhalla.test"
OSRM_URL = "https://osrm.test"
OPEN_METEO_URL = "https://open-meteo.test"
MET_NORWAY_URL = "https://met-norway.test"
NWS_URL = "https://nws.test"
PHOTON_URL = "https://photon.test"
OPEN_METEO_GEOCODING_URL = "https://geocoding.test"
