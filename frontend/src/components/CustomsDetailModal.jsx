import React from 'react';
import { CheckCircle2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatPickupDateOnly } from './PickupDetailModal';

export const CustomsIcon = ({ size = 15 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="currentColor"
    style={{ flexShrink: 0, display: 'block' }}
    aria-hidden="true"
  >
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M24 10H0V7.5C0 6.18 0.72 5.28 1.9 4.68L10.7 0.4C11.52 0.02 12.48 0.02 13.3 0.4L22.1 4.68C23.28 5.28 24 6.18 24 7.5V10ZM22 8V7.22L12 2.02L2 7.22V8H22Z"
    />
    <rect x="3" y="10" width="2" height="8" />
    <rect x="8" y="10" width="2" height="8" />
    <rect x="14" y="10" width="2" height="8" />
    <rect x="19" y="10" width="2" height="8" />
    <rect x="1" y="18" width="22" height="2" />
    <rect x="0" y="22" width="24" height="2" />
  </svg>
);

export const getOrderCustomsDate = (order) =>
  order?.customs_clearance_date ||
  order?.customs_doc_date ||
  order?.customs_completed_at ||
  null;

export const hasOrderCustomsInfo = (order) =>
  Boolean(getOrderCustomsDate(order) || order?.has_customs_doc);

export default function CustomsDetailModal({
  isOpen,
  onClose,
  order,
  fallbackDealerName = '',
}) {
  const { t } = useTranslation();
  if (!isOpen || !order) return null;

  const rawDate = getOrderCustomsDate(order);
  const clearanceDateDisplay = formatPickupDateOnly(rawDate) || (rawDate ? String(rawDate) : '-');
  const modelDisplay = order.product_model?.model_name || '-';
  const snDisplay = order.serial_number || '-';
  const poDisplay = order.reference_no || '-';
  const dealerDisplay =
    order.dealer_company?.name ||
    order.dealer?.name ||
    fallbackDealerName ||
    '-';
  const mrnDisplay = order.customs_doc_mrn || '-';
  const officeDisplay = order.customs_doc_office || '-';
  const brokerDisplay = order.customs_doc_broker || '';

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(0,0,0,0.45)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999,
        padding: '16px',
      }}
    >
      <div
        className="glass-card"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '520px',
          padding: '24px',
          position: 'relative',
          boxShadow: '0 14px 32px rgba(0,0,0,0.24)',
          maxHeight: '88vh',
          overflowY: 'auto',
        }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label={t('dispatch.close', '닫기')}
          style={{
            position: 'absolute',
            top: '16px',
            right: '16px',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            color: 'var(--text-secondary)',
          }}
        >
          <X size={20} />
        </button>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
            paddingRight: '28px',
            marginBottom: '18px',
          }}
        >
          <h2
            style={{
              margin: 0,
              fontSize: '1.15rem',
              color: 'var(--text-primary)',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <span style={{ color: 'rgb(10, 28, 143)', display: 'inline-flex' }}>
              <CustomsIcon size={19} />
            </span>
            <span>{t('dealer_sales_archive.customs_modal_title', '수입통관 완료 정보')}</span>
          </h2>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 10px',
              borderRadius: '999px',
              fontSize: '0.75rem',
              fontWeight: 700,
              backgroundColor: 'rgba(16, 185, 129, 0.14)',
              color: '#059669',
              border: '1px solid rgba(16, 185, 129, 0.35)',
            }}
          >
            <CheckCircle2 size={13} />
            {t('dealer_sales_archive.customs_completed', '통관 완료')}
          </span>
        </div>

        {/* 통관 핵심 정보 (다운로드 기능 없음) */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '12px',
            padding: '16px',
            borderRadius: '10px',
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border-color)',
          }}
        >
          <div>
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginBottom: '4px' }}>
              {t('dealer_sales_archive.customs_clearance_date', '통관 완료 일자')}
            </div>
            <div style={{ fontSize: '1rem', fontWeight: 700, color: 'rgb(10, 28, 143)' }}>
              {clearanceDateDisplay}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginBottom: '4px' }}>
              {t('dispatch.customs_mrn_label', '신고번호 (MRN)')}
            </div>
            <div style={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--text-primary)', wordBreak: 'break-all' }}>
              {mrnDisplay}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginBottom: '4px' }}>
              {t('dispatch.pickup_model_label', '모델')}
            </div>
            <div style={{ fontSize: '0.94rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              {modelDisplay}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginBottom: '4px' }}>
              {t('dispatch.pickup_sn_label', 'S/N')}
            </div>
            <div style={{ fontSize: '0.94rem', fontWeight: 700, color: 'var(--accent-cyan)' }}>
              {snDisplay}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginBottom: '4px' }}>
              P/O
            </div>
            <div style={{ fontSize: '0.92rem', fontWeight: 600, color: 'var(--text-primary)' }}>
              {poDisplay}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginBottom: '4px' }}>
              {t('dispatch.pickup_dealer_label', '딜러')}
            </div>
            <div style={{ fontSize: '0.92rem', fontWeight: 600, color: 'var(--text-primary)' }}>
              {dealerDisplay}
            </div>
          </div>
          {(officeDisplay !== '-' || brokerDisplay) && (
            <div
              style={{
                gridColumn: '1 / -1',
                borderTop: '1px dashed var(--border-color)',
                paddingTop: '10px',
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '12px',
              }}
            >
              <div>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginBottom: '4px' }}>
                  {t('dispatch.customs_office_label', '세관')}
                </div>
                <div style={{ fontSize: '0.86rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                  {officeDisplay}
                </div>
              </div>
              <div>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginBottom: '4px' }}>
                  {t('dispatch.customs_broker_label', '통관 대행사')}
                </div>
                <div style={{ fontSize: '0.86rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                  {brokerDisplay || '-'}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
