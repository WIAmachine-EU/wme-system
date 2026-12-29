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
  tramb: 'Ambarli',
  amb: 'Ambarli',
  ambarli: 'Ambarli',
  'ambarlı': 'Ambarli',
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
  ittrs: 'Trieste',
  trs: 'Trieste',
  trieste: 'Trieste',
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

  const lower = trimmed.replace(/İ/g, 'I').replace(/ı/g, 'i').toLowerCase();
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
 * WIA 창고 위치 공식 5종 옵션 (드롭다운 및 리스트 공통 기준)
 */
export const WAREHOUSE_OPTIONS = [
  { value: '-', label: '-' },
  { value: 'Hamburg', label: 'Hamburg' },
  { value: 'Istanbul', label: 'Istanbul' },
  { value: 'Rotterdam', label: 'Rotterdam' },
  { value: 'Russelsheim', label: 'Russelsheim' },
];

const WAREHOUSE_LABEL_MAP = Object.fromEntries(
  WAREHOUSE_OPTIONS.map((opt) => [opt.value, opt.label])
);

const WAREHOUSE_TOKEN_MAP = {
  hamburg: 'Hamburg',
  deham: 'Hamburg',
  ham: 'Hamburg',
  hamburggermany: 'Hamburg',
  hamburgde: 'Hamburg',
  istanbul: 'Istanbul',
  trist: 'Istanbul',
  ist: 'Istanbul',
  turkey: 'Istanbul',
  turkiye: 'Istanbul',
  istanbulturkey: 'Istanbul',
  istanbulturkiye: 'Istanbul',
  istanbultr: 'Istanbul',
  rotterdam: 'Rotterdam',
  nlrtm: 'Rotterdam',
  rtm: 'Rotterdam',
  rotterdamnetherlands: 'Rotterdam',
  rotterdamholland: 'Rotterdam',
  rotterdamnl: 'Rotterdam',
  russelsheim: 'Russelsheim',
  ruesselsheim: 'Russelsheim',
  russelsheimgermany: 'Russelsheim',
  ruesselsheimgermany: 'Russelsheim',
  russelsheimde: 'Russelsheim',
  ruesselsheimde: 'Russelsheim',
};

const PORT_TO_WAREHOUSE_TOKEN_MAP = {
  hamburg: 'Hamburg',
  deham: 'Hamburg',
  ham: 'Hamburg',
  hamburggermany: 'Hamburg',
  hamburgde: 'Hamburg',
  istanbul: 'Istanbul',
  trist: 'Istanbul',
  ist: 'Istanbul',
  istanbulturkey: 'Istanbul',
  istanbulturkiye: 'Istanbul',
  istanbultr: 'Istanbul',
  rotterdam: 'Rotterdam',
  nlrtm: 'Rotterdam',
  rtm: 'Rotterdam',
  rotterdamnetherlands: 'Rotterdam',
  rotterdamholland: 'Rotterdam',
  rotterdamnl: 'Rotterdam',
};

function compactAsciiKey(raw) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return '';
  return trimmed
    .replace(/ß|ẞ/g, 'ss')
    .replace(/İ/g, 'I')
    .replace(/ı/g, 'i')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

/**
 * 도착항 문자열에서 현지 관리 창고(Hamburg / Istanbul / Rotterdam)만 도출합니다.
 * Barcelona, Le Havre 등 현지 창고가 없는 항구는 빈 문자열('')을 반환합니다.
 */
export function deriveWarehouseFromPort(rawPort) {
  const key = compactAsciiKey(rawPort);
  if (!key) return '';
  return PORT_TO_WAREHOUSE_TOKEN_MAP[key] || '';
}

/**
 * 창고 위치 선택값 정규화
 * - 공식 5종('-', 'Hamburg', 'Istanbul', 'Rotterdam', 'Russelsheim') 중 하나를 항상 반환합니다.
 * - 선박명, 숫자('1' 등), 타 항구명 등 비유효 값은 무시하고 도착항 기준 3개 창고 또는 '-'로 보정합니다.
 */
export function matchWarehouseOption(rawWarehouse, rawPort = '', fallbackPort = '') {
  const trimmed = String(rawWarehouse ?? '').trim();
  if (trimmed === '-') return '-';

  if (trimmed) {
    const key = compactAsciiKey(trimmed);
    if (key && WAREHOUSE_TOKEN_MAP[key]) {
      return WAREHOUSE_TOKEN_MAP[key];
    }
  }

  const fromPort = deriveWarehouseFromPort(rawPort) || deriveWarehouseFromPort(fallbackPort);
  if (fromPort) return fromPort;

  return '-';
}

/**
 * 주문의 창고 위치 표시 텍스트 반환
 * 예: 'Hamburg', 'Istanbul', 'Rotterdam', 'Russelsheim', '-'
 */
export function formatWarehouseLocation(rawWarehouse, rawPort = '', fallbackPort = '') {
  const code = matchWarehouseOption(rawWarehouse, rawPort, fallbackPort);
  return WAREHOUSE_LABEL_MAP[code] || '-';
}
