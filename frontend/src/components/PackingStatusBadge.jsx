import React from 'react';

// 'Shipment Target' 요청월 내 도래 시 표시 아이콘 (3914488.svg)
export const PackingDueClockIcon = ({ size = 15 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="currentColor"
    style={{ flexShrink: 0, display: 'inline-block', verticalAlign: 'middle' }}
    aria-hidden="true"
  >
    <path
      d="M1 12 A11 11 0 1 1 12 23"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="butt"
    />
    <path
      d="M12 6.8 V12 L15.4 15.4"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="butt"
      strokeLinejoin="miter"
    />
    <rect x="0" y="14" width="6" height="2" />
    <rect x="0" y="18" width="8" height="2" />
    <rect x="0" y="22" width="10" height="2" />
  </svg>
);

// 'Shipment Target' 요청월 초과 시 표시 아이콘 (9291915.svg)
export const PackingOverdueAlertIcon = ({ size = 15 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="currentColor"
    style={{ flexShrink: 0, display: 'inline-block', verticalAlign: 'middle' }}
    aria-hidden="true"
  >
    <path
      d="M10.4 3.4 L2.1 18.2 C1.4 19.5 2.3 21 3.8 21 L20.2 21 C21.7 21 22.6 19.5 21.9 18.2 L13.6 3.4 C12.9 2.1 11.1 2.1 10.4 3.4 Z"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
    />
    <rect x="11" y="8" width="2" height="6" />
    <rect x="11" y="16" width="2" height="2" />
  </svg>
);

export const parseYearMonth = (val) => {
  if (!val) return null;
  const s = String(val).trim();
  if (!s || s === '-') return null;

  // YYYY-MM-DD / YYYY.MM.DD / YYYY/MM/DD (with optional time) or YYYY-MM / YYYY.MM / YYYY/MM
  const mFull = s.match(/^(20\d{2})[-./](\d{1,2})(?:[-./](\d{1,2})(?:[T\s].*)?)?$/);
  if (mFull) {
    const year = parseInt(mFull[1], 10);
    const month = parseInt(mFull[2], 10);
    if (month >= 1 && month <= 12) return { year, month };
  }

  // YY.MM.DD / YY-MM-DD / YY/MM/DD or YY.MM / YY-MM / YY/MM
  const mShort = s.match(/^(\d{2})[-./](\d{1,2})(?:[-./](\d{1,2}))?$/);
  if (mShort) {
    const year = 2000 + parseInt(mShort[1], 10);
    const month = parseInt(mShort[2], 10);
    if (month >= 1 && month <= 12) return { year, month };
  }

  // Korean year-month: '26년 12월', '2026년 12월'
  const mKr = s.match(/^(?:20)?(\d{2})년\s*(\d{1,2})월$/);
  if (mKr) {
    const year = 2000 + parseInt(mKr[1], 10);
    const month = parseInt(mKr[2], 10);
    if (month >= 1 && month <= 12) return { year, month };
  }

  return null;
};

export const formatPackingDisplay = (val) => {
  if (!val) return '-';
  const s = String(val).trim();
  if (!s || s === '-') return '-';

  const mDate = s.match(/^(20\d{2})[-./](\d{1,2})[-./](\d{1,2})(?:[T\s].*)?$/);
  if (mDate) {
    const yyyy = mDate[1];
    const mm = String(parseInt(mDate[2], 10)).padStart(2, '0');
    const dd = String(parseInt(mDate[3], 10)).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }
  return s;
};

export const getPackingHighlight = (packingVal, requestDateVal, isKo) => {
  const display = formatPackingDisplay(packingVal);
  if (display === '-') {
    return {
      display,
      status: 'EMPTY',
      color: 'var(--text-muted)',
      fontWeight: 400,
      title: ''
    };
  }

  const packYM = parseYearMonth(packingVal);
  const reqYM = parseYearMonth(requestDateVal);

  if (packYM && reqYM) {
    const packIdx = packYM.year * 12 + packYM.month;
    const reqIdx = reqYM.year * 12 + reqYM.month;
    const reqLabel = `${reqYM.year}-${String(reqYM.month).padStart(2, '0')}`;

    if (packIdx === reqIdx) {
      return {
        display,
        status: 'DUE_MONTH',
        color: '#ea580c',
        fontWeight: 700,
        title: isKo
          ? `요청월(${reqLabel}) 내 포장예정`
          : `Packing due within requested month (${reqLabel})`
      };
    }
    if (packIdx > reqIdx) {
      return {
        display,
        status: 'OVERDUE',
        color: '#dc2626',
        fontWeight: 700,
        title: isKo
          ? `요청월(${reqLabel}) 초과 포장예정`
          : `Packing exceeds requested month (${reqLabel})`
      };
    }
  }

  return {
    display,
    status: 'NORMAL',
    color: 'var(--text-primary)',
    fontWeight: 500,
    title: ''
  };
};

export const PackingValueBadge = ({ packingInfo, fontSize = '0.85rem' }) => (
  <span
    data-packing-status={packingInfo.status}
    title={packingInfo.title || undefined}
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: '5px',
      fontSize,
      color: packingInfo.color,
      fontWeight: packingInfo.fontWeight
    }}
  >
    <span>{packingInfo.display}</span>
    {packingInfo.status === 'DUE_MONTH' && <PackingDueClockIcon size={15} />}
    {packingInfo.status === 'OVERDUE' && <PackingOverdueAlertIcon size={15} />}
  </span>
);
