"""One shape for every error: {"error": {"code", "message", "fields"?}}."""

from __future__ import annotations

import logging
from typing import Any

from django.core.exceptions import RequestDataTooBig
from rest_framework import status
from rest_framework.exceptions import APIException, Throttled, ValidationError
from rest_framework.response import Response
from rest_framework.views import exception_handler

from planner.providers.errors import NoRouteError, UpstreamError

logger = logging.getLogger(__name__)


def handle(error: Exception, context: dict[str, Any]) -> Response:
    """Turn any exception into a safe answer.

    Messages are written here and not taken from the exception, so that nothing about our servers
    or the services behind them reaches the browser.
    """
    match error:
        case NoRouteError():
            return _answer(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                "no_route",
                "No truck of this weight can drive between these two places. "
                "Try a lighter load, or a town nearby.",
            )
        case UpstreamError():
            return _answer(
                status.HTTP_503_SERVICE_UNAVAILABLE,
                "service_unavailable",
                "The map or weather service isn't answering. Wait a minute and try again.",
            )
        case ValidationError():
            return _answer(
                status.HTTP_400_BAD_REQUEST,
                "invalid_request",
                "Some of the trip details need fixing.",
                fields=error.detail,
            )
        case Throttled():
            wait = round(error.wait or 60)
            response = _answer(
                status.HTTP_429_TOO_MANY_REQUESTS,
                "too_many_requests",
                f"That's a lot of requests at once. Try again in {wait} seconds.",
            )
            response["Retry-After"] = str(wait)
            return response
        case RequestDataTooBig():
            return _answer(
                status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "too_large", "The request is too large."
            )
        case APIException() if (response := exception_handler(error, context)) is not None:
            return _answer(response.status_code, error.default_code, "The request isn't valid.")

    logger.error("Unexpected error in %s", type(context["view"]).__name__, exc_info=error)
    return _answer(
        status.HTTP_500_INTERNAL_SERVER_ERROR,
        "server_error",
        "Something went wrong on our side. Try again in a moment.",
    )


def _answer(code: int, slug: str, message: str, **extra: Any) -> Response:
    return Response({"error": {"code": slug, "message": message, **extra}}, status=code)
