import sys
from pathlib import Path

import pytest

_BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

from app.utils.company_identity import company_key, search_match  # noqa: E402


@pytest.mark.parametrize(("canonical", "alias"), [
    ("Fulfill Team Inc.", "Fulfillteam"),
    ("North-Tech LLC", "North Tech"),
    ("Café Bleu S.A.", "CafeBleu"),
    ("Green Ridge Pvt Ltd", "Greenridge"),
])
def test_company_variants(canonical, alias):
    assert company_key(canonical) == company_key(alias)
    assert search_match({"company_name": canonical}, alias) == ("EXACT", ["COMPANY"])


def test_domain_must_match_in_full():
    person = {"email": "somebody@domain.example"}
    assert search_match(person, "@domain.example") == ("EXACT", ["DOMAIN"])
    assert search_match(person, "@domain")[0] != "EXACT"


def test_meaningful_company_terms_remain_distinct():
    assert company_key("Example Consulting") != company_key("Example Technologies")
