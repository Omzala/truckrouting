"""What a route has to be fit for."""

from __future__ import annotations

from dataclasses import dataclass

STANDARD_HEIGHT_FT = 13.5


@dataclass(frozen=True, slots=True)
class Truck:
    load_lb: int = 42_000
    height_ft: float = STANDARD_HEIGHT_FT
    """From the road to the top of the trailer. Decides which bridges it fits under."""
    hazmat: bool = False
    """Carries placarded hazardous materials, which are banned from some tunnels and roads."""
