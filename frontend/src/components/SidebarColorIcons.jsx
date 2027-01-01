import React from 'react';

/**
 * [주문 / 배송현황] 비활성화 상태 전용 아웃라인 SVG 아이콘 (3917631.svg)
 */
export function OrderStatusOutlineIcon({ size = 20 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="-2 -2 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{ flexShrink: 0, display: 'block' }}
      aria-hidden="true"
    >
      <rect x="1" y="1" width="9" height="9" rx="3" stroke="currentColor" strokeWidth="2" />
      <rect x="1" y="14" width="9" height="9" rx="3" stroke="currentColor" strokeWidth="2" />
      <rect x="14" y="14" width="9" height="9" rx="3" stroke="currentColor" strokeWidth="2" />
      <path d="M18 2V10M14 6H22" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/**
 * [WIA 프로모션] 비활성화 상태 전용 아웃라인 SVG 아이콘 (3916640.svg)
 */
export function PromotionOutlineIcon({ size = 20 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="-2 -2 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{ flexShrink: 0, display: 'block' }}
      aria-hidden="true"
    >
      <path
        d="M0 1H1.4Q2.9 1 3.15 3.0L4.75 16.0Q5.0 18 7.0 18H20"
        stroke="currentColor"
        strokeWidth="2"
      />
      <path d="M3.25 4H14" stroke="currentColor" strokeWidth="2" />
      <path
        d="M4.55 14H21L21.75 10"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="miter"
      />
      <path d="M16 4H24M20 0V8" stroke="currentColor" strokeWidth="2" />
      <circle cx="7" cy="22" r="2" fill="currentColor" stroke="none" />
      <circle cx="17" cy="22" r="2" fill="currentColor" stroke="none" />
    </svg>
  );
}

/**
 * [WIA 창고] 비활성화 상태 전용 아웃라인 SVG 아이콘 (5074907.svg)
 */
export function WarehouseOutlineIcon({ size = 20 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="-2 -2 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{ flexShrink: 0, display: 'block' }}
      aria-hidden="true"
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        fill="currentColor"
        stroke="none"
        d="M10.1 0.65Q12 -0.65 13.9 0.65L22.8 7.6Q24 8.5 24 10V24H14.8L17.8 21H21V10L12 3L3 10V21H6.2L9.2 24H0V10Q0 8.5 1.2 7.6ZM7.76 18.24A6 6 0 1 1 16.24 18.24L12 22.49ZM14 14A2 2 0 1 1 10 14A2 2 0 1 1 14 14Z"
      />
    </svg>
  );
}

/**
 * [선적 트래킹] 비활성화 상태 전용 아웃라인 SVG 아이콘 (5074364.svg)
 */
export function TrackingOutlineIcon({ size = 20 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="-2 -2 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{ flexShrink: 0, display: 'block' }}
      aria-hidden="true"
    >
      <path d="M9 6V3.5A2.5 2.5 0 0 1 11.5 1H12.5A2.5 2.5 0 0 1 15 3.5V6" stroke="currentColor" strokeWidth="2" />
      <path d="M5 11.3V8A2 2 0 0 1 7 6H17A2 2 0 0 1 19 8V11.3" stroke="currentColor" strokeWidth="2" />
      <path d="M3 12.3L12 9.3L21 12.3" stroke="currentColor" strokeWidth="2" strokeLinejoin="miter" />
      <path d="M12 9.3V21.3" stroke="currentColor" strokeWidth="2" />
      <path d="M3 12.3Q2.6 17.8 6.5 21.5" stroke="currentColor" strokeWidth="2" />
      <path d="M21 12.3Q21.4 17.8 17.5 21.5" stroke="currentColor" strokeWidth="2" />
      <path d="M1 21A3 3 0 0 0 6.5 21A3 3 0 0 0 12 21A3 3 0 0 0 17.5 21A3 3 0 0 0 23 21" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

/**
 * 사이드바 활성 메뉴 전용 멀티컬러 SVG 아이콘 (20x20, Lucide 아웃라인 아이콘과 동일한 비율/실루엣)
 */
export function SidebarColorIcon({ type, size = 20 }) {
  const baseProps = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    xmlns: 'http://www.w3.org/2000/svg',
    style: { flexShrink: 0, display: 'block' },
    'aria-hidden': true,
  };

  switch (type) {
    case 'order-status':
      // [주문 / 배송현황] 활성화 상태 전용 솔리드 SVG 아이콘 (3917667.svg, StepBar 활성화 색상 #F26B66)
      return (
        <svg
          width={size}
          height={size}
          viewBox="-2 -2 28 28"
          fill="#F26B66"
          xmlns="http://www.w3.org/2000/svg"
          style={{ flexShrink: 0, display: 'block' }}
          aria-hidden="true"
        >
          <rect x="0" y="0" width="11" height="11" rx="4" />
          <rect x="0" y="13" width="11" height="11" rx="4" />
          <rect x="13" y="13" width="11" height="11" rx="4" />
          <rect x="17" y="1" width="2" height="10" rx="1" />
          <rect x="13" y="5" width="10" height="2" rx="1" />
        </svg>
      );

    case 'dashboard':
      return (
        <svg {...baseProps}>
          <rect x="3" y="3" width="7.5" height="9" rx="2" fill="#2563EB" />
          <rect x="13.5" y="3" width="7.5" height="5.5" rx="2" fill="#F59E0B" />
          <rect x="13.5" y="11" width="7.5" height="10" rx="2" fill="#10B981" />
          <rect x="3" y="14.5" width="7.5" height="6.5" rx="2" fill="#6366F1" />
        </svg>
      );

    case 'tracking':
      // [선적 트래킹] 활성화 상태 전용 솔리드 SVG 아이콘 (5074434.svg, rgb(66, 180, 255))
      return (
        <svg
          width={size}
          height={size}
          viewBox="-2 -2 28 28"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          style={{ flexShrink: 0, display: 'block' }}
          aria-hidden="true"
        >
          <path d="M8 3V2.2A2.2 2.2 0 0 1 10.2 0H13.8A2.2 2.2 0 0 1 16 2.2V3Z" fill="rgb(66, 180, 255)" />
          <path d="M4 10.5V8A3 3 0 0 1 7 5H17A3 3 0 0 1 20 8V10.5L12 7.8Z" fill="rgb(66, 180, 255)" />
          <path d="M11 10.3L2 13.3Q2.1 17.8 6.2 21.4A3 3 0 0 0 11 21.8Z" fill="rgb(66, 180, 255)" />
          <path d="M13 10.3L22 13.3Q21.9 17.8 17.8 21.4A3 3 0 0 1 13 21.8Z" fill="rgb(66, 180, 255)" />
          <path d="M1 21A3 3 0 0 0 6.5 21A3 3 0 0 0 12 21A3 3 0 0 0 17.5 21A3 3 0 0 0 23 21" stroke="rgb(66, 180, 255)" strokeWidth="2" />
        </svg>
      );

    case 'inventory':
      return (
        <svg {...baseProps}>
          <path d="M12 2.5L20.5 7.2L12 12L3.5 7.2L12 2.5Z" fill="#FCD34D" />
          <path d="M3.5 7.2L12 12V21.5L3.5 16.8V7.2Z" fill="#F59E0B" />
          <path d="M20.5 7.2L12 12V21.5L20.5 16.8V7.2Z" fill="#D97706" />
          <path d="M7.8 4.8L16.3 9.5V13.3L14.2 12.1V10.7L7.8 7.1V4.8Z" fill="#0A1C8F" />
          <path d="M12 2.5L20.5 7.2V16.8L12 21.5L3.5 16.8V7.2L12 2.5Z" stroke="#92400E" strokeWidth="1.1" strokeLinejoin="round" />
        </svg>
      );

    case 'promotion':
      // [WIA 프로모션] 활성화 상태 전용 솔리드 SVG 아이콘 (3916635.svg, rgb(255, 105, 180))
      return (
        <svg
          width={size}
          height={size}
          viewBox="-2 -2 28 28"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          style={{ flexShrink: 0, display: 'block' }}
          aria-hidden="true"
        >
          <path
            d="M0 1H1.4Q2.9 1 3.15 3.0L4.75 16.0Q5.0 18 7.0 18H20"
            stroke="rgb(255, 105, 180)"
            strokeWidth="2"
          />
          <path
            d="M3.15 3H12.804A6 6 0 0 0 22.825 9.56L21.85 15H4.65Z"
            fill="rgb(255, 105, 180)"
          />
          <rect x="17" y="3" width="2" height="6" fill="rgb(255, 105, 180)" />
          <rect x="15" y="5" width="6" height="2" fill="rgb(255, 105, 180)" />
          <circle cx="7" cy="22" r="2" fill="rgb(255, 105, 180)" />
          <circle cx="17" cy="22" r="2" fill="rgb(255, 105, 180)" />
        </svg>
      );

    case 'dispatch':
      // [WIA 창고] 활성화 상태 전용 솔리드 SVG 아이콘 (5074395.svg, rgb(10, 28, 143))
      return (
        <svg
          width={size}
          height={size}
          viewBox="-2 -2 28 28"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          style={{ flexShrink: 0, display: 'block' }}
          aria-hidden="true"
        >
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            fill="rgb(10, 28, 143)"
            stroke="none"
            d="M10.1 0.65Q12 -0.65 13.9 0.65L22.8 7.6Q24 8.5 24 10V24H12.05L16.95 18.95A7 7 0 1 0 7.05 18.95L11.95 24H0V10Q0 8.5 1.2 7.6ZM8.46 17.54A5 5 0 1 1 15.54 17.54L12 21.07ZM14 14A2 2 0 1 1 10 14A2 2 0 1 1 14 14Z"
          />
        </svg>
      );

    case 'sales-archive':
      return (
        <svg {...baseProps}>
          <path d="M6 2.5H14.5L19.5 7.5V19.5C19.5 20.6 18.6 21.5 17.5 21.5H6C4.9 21.5 4 20.6 4 19.5V4.5C4 3.4 4.9 2.5 6 2.5Z" fill="#ECFDF5" stroke="#059669" strokeWidth="1.4" />
          <path d="M14.5 2.5V7.5H19.5L14.5 2.5Z" fill="#34D399" />
          <rect x="6.5" y="10" width="10.5" height="2.6" rx="0.6" fill="#10B981" />
          <rect x="6.5" y="13.8" width="4.6" height="2.2" rx="0.5" fill="#6EE7B7" />
          <rect x="12.4" y="13.8" width="4.6" height="2.2" rx="0.5" fill="#6EE7B7" />
          <rect x="6.5" y="17.1" width="4.6" height="2.2" rx="0.5" fill="#34D399" />
          <rect x="12.4" y="17.1" width="4.6" height="2.2" rx="0.5" fill="#34D399" />
        </svg>
      );

    case 'analytics':
      return (
        <svg {...baseProps}>
          <path d="M3.5 3.5V19.5C3.5 20.1 3.9 20.5 4.5 20.5H20.5" stroke="#475569" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="6.5" y="12" width="3.2" height="6.5" rx="1" fill="#3B82F6" />
          <rect x="11.4" y="8" width="3.2" height="10.5" rx="1" fill="#10B981" />
          <rect x="16.3" y="4.5" width="3.2" height="14" rx="1" fill="#F59E0B" />
        </svg>
      );

    case 'management':
      return (
        <svg {...baseProps}>
          <path d="M6 2.5H14.5L19.5 7.5V19.5C19.5 20.6 18.6 21.5 17.5 21.5H6C4.9 21.5 4 20.6 4 19.5V4.5C4 3.4 4.9 2.5 6 2.5Z" fill="#EFF6FF" stroke="#1D4ED8" strokeWidth="1.4" />
          <path d="M14.5 2.5V7.5H19.5L14.5 2.5Z" fill="#93C5FD" />
          <rect x="6.5" y="10" width="10.5" height="2.4" rx="0.6" fill="#2563EB" />
          <rect x="6.5" y="13.8" width="4.6" height="2.1" rx="0.5" fill="#60A5FA" />
          <rect x="12.4" y="13.8" width="4.6" height="2.1" rx="0.5" fill="#F59E0B" />
          <rect x="6.5" y="17.1" width="4.6" height="2.1" rx="0.5" fill="#93C5FD" />
          <rect x="12.4" y="17.1" width="4.6" height="2.1" rx="0.5" fill="#FBBF24" />
        </svg>
      );

    case 'erp-sync':
      return (
        <svg {...baseProps}>
          <path
            d="M10.5 2.5L12.4 7.8L17.7 9.7L12.4 11.6L10.5 16.9L8.6 11.6L3.3 9.7L8.6 7.8L10.5 2.5Z"
            fill="#7C3AED"
          />
          <path
            d="M17.8 13.5L18.9 16.4L21.8 17.5L18.9 18.6L17.8 21.5L16.7 18.6L13.8 17.5L16.7 16.4L17.8 13.5Z"
            fill="#F59E0B"
          />
          <path
            d="M18.2 3.2L18.9 5.1L20.8 5.8L18.9 6.5L18.2 8.4L17.5 6.5L15.6 5.8L17.5 5.1L18.2 3.2Z"
            fill="#06B6D4"
          />
        </svg>
      );

    case 'shipment-upload':
      return (
        <svg {...baseProps}>
          <path
            d="M7.2 17.8H17.4C19.8 17.8 21.7 15.9 21.7 13.5C21.7 11.3 20.1 9.5 17.9 9.2C17.2 6.2 14.5 4 11.3 4C7.7 4 4.8 6.8 4.6 10.3C3 10.9 2 12.4 2 14.1C2 16.2 3.7 17.8 5.8 17.8H7.2Z"
            fill="#38BDF8"
          />
          <path
            d="M12 21V11.8M12 11.8L8.8 15M12 11.8L15.2 15"
            stroke="#0A1C8F"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'library':
      return (
        <svg {...baseProps}>
          <path d="M2.5 6.2C2.5 5 3.5 4 4.7 4H9.4L11.4 6.4H18.5C19.7 6.4 20.7 7.4 20.7 8.6V10.5H2.5V6.2Z" fill="#D97706" />
          <rect x="5" y="7.5" width="13.5" height="4" rx="1" fill="#EFF6FF" />
          <path d="M2.2 10.2C2.2 9.4 2.9 8.8 3.7 8.8H20.6C21.5 8.8 22.1 9.6 21.9 10.5L20.3 18.4C20.1 19.3 19.3 20 18.3 20H4.5C3.4 20 2.5 19.1 2.5 18L2.2 10.2Z" fill="#FBBF24" />
          <path d="M6 12.2H14" stroke="#FEF3C7" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );

    case 'inquiries':
      return (
        <svg {...baseProps}>
          <path d="M5 3.5H15L19.5 8V19.5C19.5 20.6 18.6 21.5 17.5 21.5H5C3.9 21.5 3 20.6 3 19.5V5.5C3 4.4 3.9 3.5 5 3.5Z" fill="#EFF6FF" stroke="#2563EB" strokeWidth="1.5" />
          <path d="M15 3.5V8H19.5L15 3.5Z" fill="#60A5FA" />
          <path d="M6.5 11.2H14.5M6.5 14.5H12.5" stroke="#0A1C8F" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="16.5" cy="16.5" r="3.8" fill="#10B981" />
          <path d="M15.1 16.5L16.1 17.5L18.1 15.5" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'users':
      return (
        <svg {...baseProps}>
          <path d="M12 2.5L4 5.8V11.6C4 16.6 7.4 20.4 12 22C16.6 20.4 20 16.6 20 11.6V5.8L12 2.5Z" fill="#2563EB" />
          <path d="M12 2.5V22C16.6 20.4 20 16.6 20 11.6V5.8L12 2.5Z" fill="#1D4ED8" />
          <path d="M12 8V13.2" stroke="#FDE047" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="12" cy="16.4" r="1.3" fill="#FDE047" />
        </svg>
      );

    default:
      return null;
  }
}
