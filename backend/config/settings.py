"""Django settings.

Secure by default: without any environment variables the app refuses to start, because it has no
secret key. `DEBUG` has to be switched on, never off. See .env.example for every option.
"""

from __future__ import annotations

import os
import secrets
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured
from django.utils.csp import CSP

BASE_DIR = Path(__file__).resolve().parent.parent


def env_flag(name: str, default: bool = False) -> bool:
    return os.environ.get(name, str(default)).strip().lower() in {"1", "true", "yes", "on"}


def env_list(name: str) -> list[str]:
    return [item.strip() for item in os.environ.get(name, "").split(",") if item.strip()]


# --- Core ----------------------------------------------------------------------------------------

DEBUG = env_flag("DJANGO_DEBUG")
ON_VERCEL = "VERCEL" in os.environ

SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "")
if not SECRET_KEY:
    if not DEBUG:
        raise ImproperlyConfigured("Set DJANGO_SECRET_KEY to a long random string.")
    SECRET_KEY = secrets.token_urlsafe(50)

ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS")
if DEBUG:
    ALLOWED_HOSTS += ["localhost", "127.0.0.1"]
if ON_VERCEL:
    # Vercel only passes on requests for addresses that belong to this project.
    ALLOWED_HOSTS += [".vercel.app", os.environ.get("VERCEL_PROJECT_PRODUCTION_URL", "")]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"

# There is no database, no user accounts, no sessions and no cookies. A trip is worked out from the
# request and forgotten, so there is nothing to inject into and nobody's data to leak.
DATABASES: dict[str, dict[str, str]] = {}
INSTALLED_APPS = ["rest_framework", "planner"]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.middleware.csp.ContentSecurityPolicyMiddleware",
    "planner.api.middleware.browser_isolation",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.middleware.gzip.GZipMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

# CSRF tricks a browser into using credentials it has stored, and there are none here to use.
SILENCED_SYSTEM_CHECKS = ["security.W003"]

USE_TZ = True
TIME_ZONE = "UTC"
USE_I18N = False

# --- Transport and browser security --------------------------------------------------------------

SECURE_SSL_REDIRECT = env_flag("DJANGO_SSL_REDIRECT", default=not DEBUG)
SECURE_HSTS_SECONDS = 0 if DEBUG else 365 * 24 * 60 * 60
SECURE_HSTS_INCLUDE_SUBDOMAINS = True
SECURE_HSTS_PRELOAD = True
SECURE_REFERRER_POLICY = "no-referrer"
X_FRAME_OPTIONS = "DENY"

# How many proxies sit in front of the app and can be trusted to report the client's address. Rate
# limits depend on it: counting too many would let a client invent a new address for each request.
TRUSTED_PROXIES = int(os.environ.get("TRUSTED_PROXIES", "1" if ON_VERCEL else "0"))
if TRUSTED_PROXIES:
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")

MAP_TILES = "https://tiles.openfreemap.org"
SECURE_CSP = {
    "default-src": [CSP.NONE],
    "script-src": [CSP.SELF],
    "worker-src": [CSP.SELF],
    "style-src": [CSP.SELF],
    "font-src": [CSP.SELF],
    "img-src": [CSP.SELF, "data:", "blob:", MAP_TILES],
    "connect-src": [CSP.SELF, MAP_TILES],
    "manifest-src": [CSP.SELF],
    "base-uri": [CSP.NONE],
    "form-action": [CSP.SELF],
    "frame-ancestors": [CSP.NONE],
}

# --- API -----------------------------------------------------------------------------------------

# The largest valid request is a few hundred bytes.
DATA_UPLOAD_MAX_MEMORY_SIZE = 10_000

REST_FRAMEWORK = {
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
    "DEFAULT_AUTHENTICATION_CLASSES": [],
    "DEFAULT_PERMISSION_CLASSES": [],
    "UNAUTHENTICATED_USER": None,
    "EXCEPTION_HANDLER": "planner.api.errors.handle",
    "DEFAULT_THROTTLE_CLASSES": ["rest_framework.throttling.ScopedRateThrottle"],
    "DEFAULT_THROTTLE_RATES": {
        "routes": "20/minute",
        "trips": "20/minute",
        "corridor": "30/minute",
        "freight": "30/minute",
        "warnings": "40/minute",
        "places": "90/minute",
    },
    "NUM_PROXIES": TRUSTED_PROXIES,
}

CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
        "OPTIONS": {"MAX_ENTRIES": 5_000},
    }
}

# --- Third-party services ------------------------------------------------------------------------

VALHALLA_URL = os.environ.get("VALHALLA_URL", "https://valhalla1.openstreetmap.de")
OSRM_URL = os.environ.get("OSRM_URL", "https://router.project-osrm.org")
PHOTON_URL = os.environ.get("PHOTON_URL", "https://photon.komoot.io")
OPEN_METEO_GEOCODING_URL = os.environ.get(
    "OPEN_METEO_GEOCODING_URL", "https://geocoding-api.open-meteo.com"
)
OPEN_METEO_API_KEY = os.environ.get("OPEN_METEO_API_KEY")
OPEN_METEO_URL = os.environ.get(
    "OPEN_METEO_URL",
    "https://customer-api.open-meteo.com" if OPEN_METEO_API_KEY else "https://api.open-meteo.com",
)
MET_NORWAY_URL = os.environ.get("MET_NORWAY_URL", "https://api.met.no")
NWS_URL = os.environ.get("NWS_URL", "https://api.weather.gov")

# These services ask apps to say who they are, so that they can get in touch instead of blocking.
UPSTREAM_CLIENT_ID = os.environ.get("UPSTREAM_CLIENT_ID", "haulcast")
UPSTREAM_USER_AGENT = os.environ.get("UPSTREAM_USER_AGENT", "haulcast/1.0")

# --- Static files --------------------------------------------------------------------------------

# In the Docker image Django also serves the built React app. On Vercel the CDN does.
STATIC_URL = "/static/"
FRONTEND_DIST = Path(os.environ.get("FRONTEND_DIST", BASE_DIR.parent / "frontend" / "dist"))
if FRONTEND_DIST.is_dir():
    WHITENOISE_ROOT = FRONTEND_DIST
    WHITENOISE_INDEX_FILE = True
    # Vite puts a content hash in these file names, so browsers may keep them for good.
    WHITENOISE_IMMUTABLE_FILE_TEST = r"^/assets/"

# --- Logging -------------------------------------------------------------------------------------

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {"line": {"format": "%(asctime)s %(levelname)s %(name)s: %(message)s"}},
    "handlers": {"console": {"class": "logging.StreamHandler", "formatter": "line"}},
    "root": {"handlers": ["console"], "level": "INFO"},
    # httpx logs full URLs, and those contain where a driver is going.
    "loggers": {"httpx": {"level": "WARNING"}, "httpcore": {"level": "WARNING"}},
}
