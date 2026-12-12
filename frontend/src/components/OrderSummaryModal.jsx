import React, { useState, useEffect } from 'react';
import {
  CheckCircle2,
  Download,
  FileText,
  Package,
  Receipt,
  Truck,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  downloadPickupSlipPdf,
  formatFileSizeKb,
  formatPickupDateOnly,
} from './PickupDetailModal';

export const SummaryIcon = ({ size = 15 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="currentColor"
    style={{ flexShrink: 0, display: 'block' }}
    aria-hidden="true"
  >
    {/* Top-left tile (outer top-left rounded) */}
    <path d="M5 1H11V11H1V5C1 2.79086 2.79086 1 5 1Z" />
    {/* Top-right tile (outer top-right rounded) */}
    <path d="M13 1H19C21.2091 1 23 2.79086 23 5V11H13V1Z" />
    {/* Bottom-left tile (outer bottom-left rounded) */}
    <path d="M1 13H11V23H5C2.79086 23 1 21.2091 1 19V13Z" />
    {/* Bottom-right solid magnifying glass */}
    <circle cx="17.2" cy="17.2" r="4.5" />
    <path d="M19.5 21.1L21.1 19.5L24 22.4L22.4 24L19.5 21.1Z" />
  </svg>
);

const formatDisplayDate = (val) => {
  if (!val) return '-';
  const normalized = formatPickupDateOnly(val);
  if (normalized) return normalized;
  const parsed = new Date(val);
  if (isNaN(parsed.getTime())) return String(val);
  return parsed.toLocaleDateString();
};

const formatEuroPrice = (val) => {
  if (val === null || val === undefined || val === '') return '-';
  const raw = String(val).trim();
  if (!raw || raw === '-') return '-';
  const cleaned = raw.replace(/[^0-9.-]+/g, '');
  const num = Number(cleaned);
  if (!isNaN(num) && cleaned !== '') {
    return `€ ${num.toLocaleString()}`;
  }
  return raw;
};

export default function OrderSummaryModal({
  isOpen,
  onClose,
  order,
  portDisplay = '-',
  warehouseDisplay = '-',
  customsDate = null,
  fallbackDealerName = '',
}) {
  const { t } = useTranslation();
  const [docs, setDocs] = useState([]);
  const [docsLoading, setDocsLoading] = useState(false);
  const [cargoList, setCargoList] = useState([]);
  const [cargoLoading, setCargoLoading] = useState(false);
  const [downloadingId, setDownloadingId] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen || !order?.id) {
      setDocs([]);
      setCargoList([]);
      setErrorMsg('');
      return;
    }

    let cancelled = false;
    setDocsLoading(true);
    setErrorMsg('');

    fetch(`/api/warehouse/orders/${order.id}/documents`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        if (!cancelled) {
          setDocs(Array.isArray(data) ? data : []);
          setDocsLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDocs([]);
          setDocsLoading(false);
        }
      });

    if (order.serial_number && order.has_cargo_detail) {
      setCargoLoading(true);
      fetch(`/api/cargo-details/${encodeURIComponent(order.serial_number)}`)
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        })
        .then((data) => {
          if (!cancelled) {
            setCargoList(Array.isArray(data) ? data : data ? [data] : []);
            setCargoLoading(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setCargoList([]);
            setCargoLoading(false);
          }
        });
    } else {
      setCargoList([]);
      setCargoLoading(false);
    }

    return () => {
      cancelled = true;
    };
  }, [isOpen, order?.id, order?.serial_number, order?.has_cargo_detail]);

  if (!isOpen || !order) return null;

  const invoiceDocs = docs.filter((d) => d.doc_type === 'INVOICE');
  const pickupDocs = docs.filter((d) => d.doc_type === 'PICKUP_SLIP');
  const primaryPickupDoc = pickupDocs[0] || null;

  const modelName = order.product_model?.model_name || '-';
  const dealerName =
    order.dealer_company?.name ||
    order.dealer?.name ||
    fallbackDealerName ||
    '-';
  const orderDateText = formatDisplayDate(order.dealer_order_date || order.created_at);
  const etdText = formatDisplayDate(order.etd || order.shipment?.etd);
  const etaText = formatDisplayDate(order.eta || order.shipment?.eta);
  const vesselText = order.vessel || order.shipment?.vessel_name || order.shipment?.vessel || '-';
  const pickupDateText =
    formatPickupDateOnly(order.pickup_date) ||
    formatPickupDateOnly(primaryPickupDoc?.detected_pickup_date) ||
    formatPickupDateOnly(order.pickup_doc_date) ||
    '-';
  const operatorName = primaryPickupDoc?.detected_warehouse || order.pickup_doc_warehouse || '';
  const locationDisplay =
    warehouseDisplay && warehouseDisplay !== '-'
      ? operatorName && !warehouseDisplay.toLowerCase().includes(operatorName.toLowerCase())
        ? `${warehouseDisplay} (${operatorName})`
        : warehouseDisplay
      : operatorName || '-';

  const handleDownloadDoc = async (doc, defaultName) => {
    setDownloadingId(doc.id);
    setErrorMsg('');
    try {
      await downloadPickupSlipPdf(doc.id, doc.display_filename || doc.original_filename || defaultName);
    } catch (err) {
      setErrorMsg(
        err.message || t('dealer_sales_archive.summary_download_error', '파일 다운로드 중 오류가 발생했습니다.')
      );
    } finally {
      setDownloadingId(null);
    }
  };

  const infoItemStyle = {
    display: 'flex',
    flexDirection: 'column',
    gap: '3px',
    minWidth: 0,
  };
  const labelStyle = {
    fontSize: '0.73rem',
    color: 'var(--text-muted)',
    fontWeight: 600,
  };
  const valueStyle = {
    fontSize: '0.88rem',
    color: 'var(--text-primary)',
    fontWeight: 600,
    wordBreak: 'break-word',
  };
  const sectionCardStyle = {
    padding: '15px 16px',
    borderRadius: '11px',
    background: 'var(--bg-secondary)',
    border: '1px solid var(--border-color)',
  };
  const sectionHeaderStyle = {
    display: 'flex',
    alignItems: 'center',
    gap: '7px',
    marginBottom: '12px',
    fontSize: '0.88rem',
    fontWeight: 700,
    color: 'var(--text-primary)',
  };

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
          maxWidth: '680px',
          padding: '24px',
          position: 'relative',
          boxShadow: '0 16px 38px rgba(0,0,0,0.25)',
          maxHeight: '90vh',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
        }}
      >
        {/* Close Button */}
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

        {/* Modal Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
            paddingRight: '28px',
            borderBottom: '1px solid var(--border-color)',
            paddingBottom: '14px',
          }}
        >
          <h2
            style={{
              margin: 0,
              fontSize: '1.18rem',
              color: 'var(--text-primary)',
              display: 'flex',
              alignItems: 'center',
              gap: '9px',
            }}
          >
            <span style={{ color: 'rgb(10, 28, 143)', display: 'inline-flex' }}>
              <SummaryIcon size={19} />
            </span>
            <span>{t('dealer_sales_archive.summary_modal_title', '최종 구매 종합 정보')}</span>
          </h2>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 11px',
              borderRadius: '999px',
              fontSize: '0.76rem',
              fontWeight: 700,
              backgroundColor: 'rgba(16, 185, 129, 0.14)',
              color: '#059669',
              border: '1px solid rgba(16, 185, 129, 0.35)',
            }}
          >
            <CheckCircle2 size={13} />
            Complete
          </span>
        </div>

        {/* Section 1: 주문 및 장비 정보 */}
        <div style={sectionCardStyle}>
          <div style={sectionHeaderStyle}>
            <Package size={16} color="rgb(10, 28, 143)" />
            <span>{t('dealer_sales_archive.summary_section_order', '주문 및 장비 정보')}</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: '12px' }}>
            <div style={infoItemStyle}>
              <span style={labelStyle}>Model</span>
              <span style={{ ...valueStyle, fontWeight: 700 }}>{modelName}</span>
            </div>
            <div style={infoItemStyle}>
              <span style={labelStyle}>NC</span>
              <span style={valueStyle}>{order.nc || '-'}</span>
            </div>
            <div style={infoItemStyle}>
              <span style={labelStyle}>S/N</span>
              <span style={{ ...valueStyle, color: 'var(--accent-cyan)', fontWeight: 700 }}>
                {order.serial_number || '-'}
              </span>
            </div>
            <div style={infoItemStyle}>
              <span style={labelStyle}>P/O</span>
              <span style={{ ...valueStyle, fontWeight: 700 }}>{order.reference_no || '-'}</span>
            </div>
            <div style={infoItemStyle}>
              <span style={labelStyle}>Order No</span>
              <span style={valueStyle}>{order.dealer_order_no || '-'}</span>
            </div>
            <div style={infoItemStyle}>
              <span style={labelStyle}>Order Date</span>
              <span style={valueStyle}>{orderDateText}</span>
            </div>
            <div style={infoItemStyle}>
              <span style={labelStyle}>Dealer</span>
              <span style={valueStyle}>{dealerName}</span>
            </div>
            {order.detail_spec && (
              <div style={{ ...infoItemStyle, gridColumn: '1 / -1', borderTop: '1px dashed var(--border-color)', paddingTop: '10px' }}>
                <span style={labelStyle}>Detail Spec</span>
                <span style={{ ...valueStyle, fontSize: '0.82rem', fontWeight: 500, color: 'var(--text-secondary)' }}>
                  {order.detail_spec}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Section 2: 물류·운송 및 창고/픽업 정보 */}
        <div style={sectionCardStyle}>
          <div style={sectionHeaderStyle}>
            <Truck size={16} color="rgb(10, 28, 143)" />
            <span>{t('dealer_sales_archive.summary_section_logistics', '물류 · 통관 및 픽업 정보')}</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: '12px' }}>
            <div style={infoItemStyle}>
              <span style={labelStyle}>Incoterms</span>
              <span style={valueStyle}>{order.incoterms || '-'}</span>
            </div>
            <div style={infoItemStyle}>
              <span style={labelStyle}>Port</span>
              <span style={valueStyle}>{portDisplay || '-'}</span>
            </div>
            <div style={infoItemStyle}>
              <span style={labelStyle}>Vessel</span>
              <span style={valueStyle}>{vesselText}</span>
            </div>
            <div style={infoItemStyle}>
              <span style={labelStyle}>ETD</span>
              <span style={valueStyle}>{etdText}</span>
            </div>
            <div style={infoItemStyle}>
              <span style={labelStyle}>ETA</span>
              <span style={valueStyle}>{etaText}</span>
            </div>
            <div style={infoItemStyle}>
              <span style={labelStyle}>{t('dispatch.pickup_location_label', '창고 위치')}</span>
              <span style={valueStyle}>{locationDisplay}</span>
            </div>
            <div style={infoItemStyle}>
              <span style={labelStyle}>{t('dealer_sales_archive.customs_clearance_date', '통관 완료 일자')}</span>
              <span style={valueStyle}>{customsDate ? formatDisplayDate(customsDate) : '-'}</span>
            </div>
            <div style={infoItemStyle}>
              <span style={labelStyle}>{t('dispatch.pickup_date_label', '픽업 날짜')}</span>
              <span style={{ ...valueStyle, color: 'rgb(10, 28, 143)', fontWeight: 700 }}>{pickupDateText}</span>
            </div>
          </div>

          {/* 화물 제원 요약 (있을 경우) */}
          {!cargoLoading && cargoList.length > 0 && (
            <div
              style={{
                marginTop: '12px',
                paddingTop: '10px',
                borderTop: '1px dashed var(--border-color)',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              }}
            >
              <span style={labelStyle}>{t('dealer_sales_archive.summary_cargo_specs', '화물 제원 (Cargo)')}</span>
              {cargoList.map((item, idx) => (
                <div
                  key={item.id || idx}
                  style={{
                    fontSize: '0.8rem',
                    color: 'var(--text-secondary)',
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '12px',
                    padding: '6px 10px',
                    borderRadius: '7px',
                    background: 'var(--bg-card)',
                    border: '1px solid var(--border-color)',
                  }}
                >
                  <span>
                    <strong style={{ color: 'var(--text-primary)' }}>{item.item || 'Machine'}</strong>
                    {item.box_no ? ` (${item.box_no})` : ''}
                  </span>
                  <span>
                    Dim: <strong style={{ color: 'rgb(255, 87, 51)' }}>{item.dimensions || '-'}</strong>
                  </span>
                  <span>N.W: {item.net_weight || '-'} kg</span>
                  <span>
                    G.W: <strong style={{ color: 'rgb(255, 87, 51)' }}>{item.gross_weight || '-'}</strong> kg
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Section 3: 정산 (인보이스) 정보 — WME 구매가(price) 절대 미노출, 판매가(sales_price)만 표기 */}
        <div style={sectionCardStyle}>
          <div style={sectionHeaderStyle}>
            <Receipt size={16} color="rgb(10, 28, 143)" />
            <span>{t('dealer_sales_archive.summary_section_settlement', '정산 및 인보이스 정보')}</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '12px' }}>
            <div style={infoItemStyle}>
              <span style={labelStyle}>{t('dealer_sales_archive.summary_invoice_month', '인보이스 발행월 (Invoice)')}</span>
              <span style={{ ...valueStyle, color: 'rgb(10, 28, 143)', fontWeight: 700, fontSize: '0.96rem' }}>
                {order.sales_month || '-'}
              </span>
            </div>
            <div style={infoItemStyle}>
              <span style={labelStyle}>{t('dealer_sales_archive.summary_selling_price', '구매 금액 (Amount €)')}</span>
              <span style={{ ...valueStyle, fontWeight: 700, fontSize: '0.96rem' }}>
                {formatEuroPrice(order.sales_price)}
              </span>
            </div>
            <div style={infoItemStyle}>
              <span style={labelStyle}>{t('dealer_sales_archive.summary_process_status', '진행 상태')}</span>
              <span style={{ ...valueStyle, color: '#059669', fontWeight: 700 }}>Complete</span>
            </div>
          </div>
        </div>

        {/* Section 4: 서류 다운로드 (인보이스 PDF + 창고 출고증 PDF) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {errorMsg && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: '8px',
                background: 'rgba(239, 68, 68, 0.1)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                color: '#dc2626',
                fontSize: '0.82rem',
              }}
            >
              {errorMsg}
            </div>
          )}

          {/* 4-1. 정산서(인보이스) 다운로드 */}
          <div>
            <div
              style={{
                fontSize: '0.88rem',
                fontWeight: 700,
                color: 'var(--text-primary)',
                marginBottom: '8px',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Receipt size={15} color="rgb(10, 28, 143)" />
              <span>{t('dealer_sales_archive.summary_invoice_docs_title', '정산서 (Invoice PDF)')}</span>
            </div>

            {docsLoading ? (
              <div style={{ padding: '14px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
                {t('common.loading', '데이터를 불러오는 중입니다...')}
              </div>
            ) : invoiceDocs.length === 0 ? (
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: '9px',
                  border: '1px dashed var(--border-color)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  flexWrap: 'wrap',
                }}
              >
                <span style={{ fontSize: '0.83rem', color: 'var(--text-muted)' }}>
                  {t('dealer_sales_archive.summary_invoice_docs_empty', '등록된 정산서(인보이스) PDF 파일이 아직 없습니다.')}
                </span>
                <button
                  type="button"
                  disabled
                  style={{
                    background: 'transparent',
                    border: '1px solid var(--border-color)',
                    color: 'var(--text-muted)',
                    opacity: 0.5,
                    padding: '6px 14px',
                    borderRadius: '8px',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    cursor: 'not-allowed',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <Download size={14} />
                  {t('dealer_sales_archive.summary_invoice_download', '인보이스 다운로드')}
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {invoiceDocs.map((doc) => (
                  <div
                    key={doc.id}
                    style={{
                      padding: '11px 14px',
                      borderRadius: '10px',
                      border: '1px solid var(--border-color)',
                      background: 'var(--bg-card)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '12px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-primary)', wordBreak: 'break-all' }}>
                        {doc.display_filename || doc.original_filename}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '2px', display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                        {doc.document_no && <span>No. {doc.document_no}</span>}
                        {doc.file_size ? <span>{formatFileSizeKb(doc.file_size)}</span> : null}
                        {doc.created_at ? <span>{formatDisplayDate(doc.created_at)}</span> : null}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDownloadDoc(doc, 'Invoice.pdf')}
                      disabled={downloadingId === doc.id}
                      className="btn-wia-gold-hover"
                      style={{
                        background: 'rgb(10, 28, 143)',
                        border: '1px solid rgb(10, 28, 143)',
                        color: '#ffffff',
                        padding: '7px 14px',
                        borderRadius: '8px',
                        fontSize: '0.82rem',
                        fontWeight: 600,
                        cursor: downloadingId === doc.id ? 'wait' : 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        whiteSpace: 'nowrap',
                        transition: 'all 0.2s',
                      }}
                    >
                      <Download size={14} />
                      {downloadingId === doc.id
                        ? t('dispatch.pickup_doc_downloading', '다운로드 중...')
                        : t('dealer_sales_archive.summary_invoice_download', '인보이스 다운로드')}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 4-2. 창고 출고증 (Delivery Note PDF) 다운로드 */}
          <div>
            <div
              style={{
                fontSize: '0.88rem',
                fontWeight: 700,
                color: 'var(--text-primary)',
                marginBottom: '8px',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <FileText size={15} color="rgb(10, 28, 143)" />
              <span>{t('dispatch.pickup_docs_title', '연결된 창고 출고증 (PDF)')}</span>
            </div>

            {docsLoading ? (
              <div style={{ padding: '12px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
                {t('common.loading', '데이터를 불러오는 중입니다...')}
              </div>
            ) : pickupDocs.length === 0 ? (
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: '9px',
                  border: '1px dashed var(--border-color)',
                  color: 'var(--text-muted)',
                  fontSize: '0.83rem',
                }}
              >
                {t('dispatch.pickup_docs_empty', '연결된 창고 출고증 PDF가 아직 없습니다.')}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {pickupDocs.map((doc) => (
                  <div
                    key={doc.id}
                    style={{
                      padding: '11px 14px',
                      borderRadius: '10px',
                      border: '1px solid var(--border-color)',
                      background: 'var(--bg-card)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '12px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-primary)', wordBreak: 'break-all' }}>
                        {doc.display_filename || doc.original_filename}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '2px', display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                        {doc.document_no && <span>No. {doc.document_no}</span>}
                        {doc.detected_warehouse && <span>{doc.detected_warehouse}</span>}
                        {doc.file_size ? <span>{formatFileSizeKb(doc.file_size)}</span> : null}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDownloadDoc(doc, 'Deliverynote.pdf')}
                      disabled={downloadingId === doc.id}
                      className="btn-wia-gold-hover"
                      style={{
                        background: 'rgb(10, 28, 143)',
                        border: '1px solid rgb(10, 28, 143)',
                        color: '#ffffff',
                        padding: '7px 14px',
                        borderRadius: '8px',
                        fontSize: '0.82rem',
                        fontWeight: 600,
                        cursor: downloadingId === doc.id ? 'wait' : 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        whiteSpace: 'nowrap',
                        transition: 'all 0.2s',
                      }}
                    >
                      <Download size={14} />
                      {downloadingId === doc.id
                        ? t('dispatch.pickup_doc_downloading', '다운로드 중...')
                        : t('dispatch.pickup_doc_download', '출고증 다운로드')}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
