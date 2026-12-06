/**
 * 마스터 코드(NC, Port, Incoterms, Warehouse) 정규화 유틸리티
 * - 리스트 표기와 정보 수정 모달(<select>) 간 대소문자·공백·약어·미등록 코드 불일치로
 *   드롭다운이 공란(-- 선택 --)으로 표시되는 문제를 방지합니다.
 */

const PORT_ALIAS_MAP = {
  deham: 'Hamburg',
  ham: 'Hamburg',
  hamburg: 'Hamburg',
  nlrtm: 'Rotterdam',
  rtm: 'Rotterdam',
  rotterdam: 'Rotterdam',
  trist: 'Istanbul',
  ist: 'Istanbul',
  istanbul: 'Istanbul',
  frleh: 'Le Havre',
  leh: 'Le Havre',
  lehavre: 'Le Havre',
  'le havre': 'Le Havre',
  hrrjk: 'Rijeka',
  rjk: 'Rijeka',
  rijeka: 'Rijeka',
  noosl: 'Oslo',
  osl: 'Oslo',
  oslo: 'Oslo',
  nosvg: 'Stavanger',
  svg: 'Stavanger',
  stavanger: 'Stavanger',
  esbcn: 'Barcelona',
  bcn: 'Barcelona',
  barcelona: 'Barcelona',
  itnap: 'Napoli',
  nap: 'Napoli',
  napoli: 'Napoli',
  naples: 'Napoli',
  beanr: 'Antwerp',
  anr: 'Antwerp',
  antwerp: 'Antwerp',
};

/**
 * 마스터 목록에서 대소문자·공백 무시 일치 코드를 찾아 반환하고,
 * 마스터 목록에 없는 경우에도 P/O에 저장된 원본 문자열(trim)을 그대로 유지합니다.
 */
export function matchMasterCode(rawValue, items, fieldName) {
  const trimmed = String(rawValue ?? '').trim();
  if (!trimmed) return '';

  const lower = trimmed.toLowerCase();
  if (Array.isArray(items) && items.length > 0) {
    const exactMatch = items.find(
      (item) => String(item?.[fieldName] ?? '').trim().toLowerCase() === lower
    );
    if (exactMatch) {
      return String(exactMatch[fieldName]).trim();
    }
  }

  return trimmed;
}

/**
 * 항구 문자열(예: "HAMBURG", "ham", "DEHAM", "Hamburg, Germany", 미등록 항구 등)을
 * 등록된 portCodes의 표준 port_code로 매칭하고, 미등록 항구는 원본 문자열(trim)을 반환합니다.
 */
export function matchStandardPort(rawPort, portCodes) {
  const trimmed = String(rawPort ?? '').trim();
  if (!trimmed) return '';

  const lower = trimmed.toLowerCase();
  const compact = lower.replace(/\s+/g, '');
  const list = Array.isArray(portCodes) ? portCodes : [];

  const findInMaster = (candidate) => {
    const target = String(candidate ?? '').trim().toLowerCase();
    if (!target || list.length === 0) return null;
    const hit = list.find(
      (item) => String(item?.port_code ?? '').trim().toLowerCase() === target
    );
    return hit ? String(hit.port_code).trim() : null;
  };

  // 1. 마스터 목록 대소문자 무시 정확 일치
  const exactMaster = findInMaster(lower);
  if (exactMaster) return exactMaster;

  // 2. 표준 UN/LOCODE 및 약어 별칭 매칭
  const aliasTarget = PORT_ALIAS_MAP[lower] || PORT_ALIAS_MAP[compact];
  if (aliasTarget) {
    return findInMaster(aliasTarget) || aliasTarget;
  }

  // 3. 마스터 목록 접두사 일치 (예: "hamb" -> "Hamburg", "Hamburg (Germany)" -> "Hamburg")
  if (list.length > 0) {
    if (lower.length >= 3) {
      const startsMatch = list.find((item) =>
        String(item?.port_code ?? '').trim().toLowerCase().startsWith(lower)
      );
      if (startsMatch) return String(startsMatch.port_code).trim();
    }

    const prefixWithSuffixMatch = list.find((item) => {
      const codeLower = String(item?.port_code ?? '').trim().toLowerCase();
      return codeLower.length >= 3 && lower.startsWith(codeLower);
    });
    if (prefixWithSuffixMatch) return String(prefixWithSuffixMatch.port_code).trim();
  }

  // 4. 폴백: 등록 마스터에 없더라도 P/O에 저장된 항구명 유지
  return trimmed;
}

/**
 * 창고 위치 선택값 정규화 (대소문자 불일치 보정 + 미등록 값 유지)
 */
export function matchWarehouseOption(rawWarehouse, options = ['Hamburg', 'Istanbul', 'Rotterdam']) {
  const trimmed = String(rawWarehouse ?? '').trim();
  if (!trimmed) return '';

  const lower = trimmed.toLowerCase();
  const matched = options.find((opt) => opt.toLowerCase() === lower);
  if (matched) return matched;

  const alias = PORT_ALIAS_MAP[lower];
  if (alias) {
    const aliasMatched = options.find((opt) => opt.toLowerCase() === alias.toLowerCase());
    if (aliasMatched) return aliasMatched;
  }

  return trimmed;
}
