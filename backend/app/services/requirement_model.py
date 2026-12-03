"""Future connector requirement (PDF 5.4).
   E_t = E0 * (1+g)^t ; Target = ceil(E_t / r) ; Extra = max(0, Target - Existing)
   Sites = ceil(Extra / k)   (only when k is given)"""
import math
from ..config import GROWTH_RATES


def _ceil(x: float) -> int:
    # round first so 1782.0000000001 from float error does not become 1783
    return int(math.ceil(round(x, 9)))


def requirement(e0, existing, growth, years, ratio, k=None) -> dict:
    if e0 < 0 or existing < 0:
        raise ValueError("e0 and existing must be >= 0")
    if growth <= -1:
        raise ValueError("growth must be > -1")
    if years < 0:
        raise ValueError("years must be >= 0")
    if ratio <= 0:
        raise ValueError("ratio must be > 0")
    if k is not None and k <= 0:
        raise ValueError("k must be > 0")

    projected = e0 * (1 + growth) ** years
    target = _ceil(projected / ratio)
    extra = _ceil(max(0.0, target - existing))   # whole connectors
    sites = _ceil(extra / k) if k else None
    return {
        "projected_fleet": projected,
        "target_connectors": target,
        "extra_connectors": extra,
        "sites": sites,
    }


def requirement_all_scenarios(e0, existing, years, ratio, k=None, rates=None) -> dict:
    rates = rates or GROWTH_RATES
    return {name: {"growth": g, **requirement(e0, existing, g, years, ratio, k)}
            for name, g in rates.items()}
