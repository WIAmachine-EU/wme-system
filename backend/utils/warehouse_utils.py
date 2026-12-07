"""
WIA 창고 위치(warehouse) 정규화 및 도착항(destination_port) 기반 자동 매핑 유틸리티.

규칙:
- 공식 관리 창고 4곳 + 값없음('-') 총 5종만 유효 창고 값으로 인정합니다.
  1) '-'          : 미지정 / 현지 관리 창고 없음 (추후 관리자 수동 지정)
  2) 'Hamburg'    : Hamburg (Germany)
  3) 'Istanbul'   : Istanbul (Turkey)
  4) 'Rotterdam'  : Rotterdam (Netherlands)
  5) 'Russelsheim': Russelsheim (Germany)
- 도착항(Port) 자동 매핑 대상은 현지 관리 창고가 있는 3개 항구만 적용합니다:
  * Hamburg   -> Hamburg (Germany)
  * Istanbul  -> Istanbul (Turkey)
  * Rotterdam -> Rotterdam (Netherlands)
  * 그 외 항구(Barcelona, Le Havre 등) -> None (화면 표기 '-')
- 선박명(vessel), 숫자('1', '0' 등), 엑셀 오류('#N/A') 등 비유효 값은 모두 배제합니다.
"""

from __future__ import annotations

import re
import unicodedata
from typing import Dict, Optional


EXPLICIT_EMPTY_WAREHOUSE = "-"

CANONICAL_WAREHOUSE_LABELS: Dict[str, str] = {
    "Hamburg": "Hamburg (Germany)",
    "Istanbul": "Istanbul (Turkey)",
    "Rotterdam": "Rotterdam (Netherlands)",
    "Russelsheim": "Russelsheim (Germany)",
}

_WAREHOUSE_TOKEN_MAP: Dict[str, str] = {
    "hamburg": "Hamburg",
    "deham": "Hamburg",
    "ham": "Hamburg",
    "hamburggermany": "Hamburg",
    "hamburgde": "Hamburg",
    "istanbul": "Istanbul",
    "trist": "Istanbul",
    "ist": "Istanbul",
    "turkey": "Istanbul",
    "turkiye": "Istanbul",
    "istanbulturkey": "Istanbul",
    "istanbulturkiye": "Istanbul",
    "istanbultr": "Istanbul",
    "rotterdam": "Rotterdam",
    "nlrtm": "Rotterdam",
    "rtm": "Rotterdam",
    "rotterdamnetherlands": "Rotterdam",
    "rotterdamholland": "Rotterdam",
    "rotterdamnl": "Rotterdam",
    "russelsheim": "Russelsheim",
    "ruesselsheim": "Russelsheim",
    "russelsheimgermany": "Russelsheim",
    "ruesselsheimgermany": "Russelsheim",
    "russelsheimde": "Russelsheim",
    "ruesselsheimde": "Russelsheim",
}

_PORT_TO_WAREHOUSE_TOKEN_MAP: Dict[str, str] = {
    "hamburg": "Hamburg",
    "deham": "Hamburg",
    "ham": "Hamburg",
    "hamburggermany": "Hamburg",
    "hamburgde": "Hamburg",
    "istanbul": "Istanbul",
    "trist": "Istanbul",
    "ist": "Istanbul",
    "istanbulturkey": "Istanbul",
    "istanbulturkiye": "Istanbul",
    "istanbultr": "Istanbul",
    "rotterdam": "Rotterdam",
    "nlrtm": "Rotterdam",
    "rtm": "Rotterdam",
    "rotterdamnetherlands": "Rotterdam",
    "rotterdamholland": "Rotterdam",
    "rotterdamnl": "Rotterdam",
}


def _compact_ascii_key(raw: Optional[str]) -> str:
    """유니코드 악센트(ü, İ 등)를 ASCII로 정규화하고 구분자·공백을 제거한 소문자 키를 반환합니다."""
    if raw is None:
        return ""
    s = str(raw).strip()
    if not s:
        return ""
    # 독일어 ß 및 터키어 İ/ı 보정
    s = s.replace("ß", "ss").replace("ẞ", "ss").replace("İ", "I").replace("ı", "i")
    decomposed = unicodedata.normalize("NFKD", s)
    ascii_only = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return re.sub(r"[^a-z0-9]+", "", ascii_only.lower())


def derive_warehouse_from_port(raw_port: Optional[str]) -> Optional[str]:
    """
    도착항(destination_port / shipment.pod)에서 현지 관리 창고(Hamburg / Istanbul / Rotterdam)만 도출합니다.
    그 외 항구(Barcelona, Le Havre 등)는 None을 반환합니다.
    """
    key = _compact_ascii_key(raw_port)
    if not key:
        return None
    return _PORT_TO_WAREHOUSE_TOKEN_MAP.get(key)


def normalize_warehouse_value(raw_warehouse: Optional[str]) -> Optional[str]:
    """
    창고 위치 원시 문자열을 공식 코드('Hamburg', 'Istanbul', 'Rotterdam', 'Russelsheim', '-')로 정규화합니다.
    선박명, 숫자('1', '0'), 비창고 항구명(Barcelona, Le Havre 등), 공란은 None을 반환합니다.
    """
    if raw_warehouse is None:
        return None
    trimmed = str(raw_warehouse).strip()
    if not trimmed:
        return None
    if trimmed == EXPLICIT_EMPTY_WAREHOUSE:
        return EXPLICIT_EMPTY_WAREHOUSE

    key = _compact_ascii_key(trimmed)
    if not key:
        return None
    return _WAREHOUSE_TOKEN_MAP.get(key)


def resolve_order_warehouse(
    raw_warehouse: Optional[str],
    raw_port: Optional[str] = None,
    fallback_port: Optional[str] = None,
) -> Optional[str]:
    """
    주문의 최종 저장용 창고 코드를 결정합니다.
    1. 기존 warehouse가 공식 창고 4곳 또는 명시적 '-'이면 그대로 정규화 유지
    2. 공란이거나 비유효 값(선박명, 숫자 '1', 타 항구명 등)이면 도착항 기준 3개 창고 자동 매핑
    3. 매핑 대상 항구도 아니면 None 반환 (화면 표기 '-')
    """
    normalized = normalize_warehouse_value(raw_warehouse)
    if normalized == EXPLICIT_EMPTY_WAREHOUSE:
        return EXPLICIT_EMPTY_WAREHOUSE
    if normalized in CANONICAL_WAREHOUSE_LABELS:
        return normalized

    derived = derive_warehouse_from_port(raw_port)
    if derived:
        return derived
    if fallback_port:
        return derive_warehouse_from_port(fallback_port)
    return None


def format_warehouse_label(warehouse_code: Optional[str]) -> str:
    """정규화된 창고 코드를 UI 표시 문자열로 변환합니다."""
    if not warehouse_code or warehouse_code == EXPLICIT_EMPTY_WAREHOUSE:
        return EXPLICIT_EMPTY_WAREHOUSE
    return CANONICAL_WAREHOUSE_LABELS.get(warehouse_code, EXPLICIT_EMPTY_WAREHOUSE)
