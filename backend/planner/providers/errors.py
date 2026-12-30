"""What can go wrong when asking another service for something."""


class UpstreamError(Exception):
    """The service failed, timed out, refused us or answered with something unusable."""


class UnsupportedError(Exception):
    """The service works, but this question is beyond what it offers. Another one may answer it."""


class NoRouteError(Exception):
    """The routing service works, but there is no way to drive between these places."""
