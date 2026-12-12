import React, { useState, useEffect } from 'react';
import { CheckCircle, Download, FileText, Truck, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export const formatPickupDateOnly = (dateVal) => {
  if (!dateVal) return '';
  const str = String(dateVal).trim();
  const isoMatch = str.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${String(isoMatch[2]).padStart(2, '0')}-${String(isoMatch[3]).padStart(2, '0')}`;
  }
  const parsed = new Date(str);
  if (isNaN(parsed.getTime())) return '';
  const y = parsed.getFullYear();
  const m = String(parsed.getMonth() + 1).padStart(2, '0');
  const d = String(parsed.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const formatFileSizeKb = (bytes) => {
  if (!bytes || isNaN(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

export const hasOrderPickupInfo = (order) => Boolean(order?.has_pickup_slip || order?.pickup_date);

export const downloadPickupSlipPdf = async (docId, fallbackFilename = 'pickup_slip.pdf') => {
  const res = await fetch(`/api/warehouse/documents/${docId}/download?mode=url`);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `Download failed (HTTP ${res.status})`);
  }
  const meta = await res.json();
  const targetFilename = meta.filename || fallbackFilename;

  if (meta.download_url) {
    const a = document.createElement('a');
    a.href = meta.download_url;
    a.download = targetFilename;
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return;
  }

  const streamUrl = meta.fallback_stream_url || `/api/warehouse/documents/${docId}/download?mode=stream`;
  const streamRes = await fetch(streamUrl);
  if (!streamRes.ok) {
    const err = await streamRes.json().catch(() => ({}));
    throw new Error(err.detail || `Stream download failed (HTTP ${streamRes.status})`);
  }
  const blob = await streamRes.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = targetFilename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
};

export default function PickupDetailModal({
  isOpen,
  onClose,
  order,
  warehouseDisplay,
  isAdmin = false,
  fallbackDealerName = '',
  onConfirmed,
}) {
  const { t } = useTranslation();
  const [docs, setDocs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [downloadingId, setDownloadingId] = useState(null);
  const [confirmingId, setConfirmingId] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen || !order?.id) {
      setDocs([]);
      setErrorMsg('');
      return;
    }
    let cancelled = false;
    setLoading(true);
    setErrorMsg('');
    fetch(`/api/warehouse/orders/${order.id}/documents`)
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then(data => {
        if (!cancelled) {
          setDocs(Array.isArray(data) ? data : []);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDocs([]);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, order?.id]);

  if (!isOpen || !order) return null;

  const pickupDocs = docs.filter(d => d.doc_type === 'PICKUP_SLIP');
  const primaryDoc = pickupDocs[0] || null;
  const pickupDateDisplay =
    formatPickupDateOnly(order.pickup_date) ||
    formatPickupDateOnly(primaryDoc?.detected_pickup_date) ||
    formatPickupDateOnly(order.pickup_doc_date) ||
    '-';
  const modelDisplay = order.product_model?.model_name || primaryDoc?.detected_model || '-';
  const snDisplay = order.serial_number || primaryDoc?.detected_serial_number || '-';
  const dealerDisplay =
    order.dealer_company?.name ||
    order.dealer?.name ||
    primaryDoc?.recipient ||
    fallbackDealerName ||
    '-';
  const operatorName = primaryDoc?.detected_warehouse || order.pickup_doc_warehouse || '';
  const locationDisplay = warehouseDisplay && warehouseDisplay !== '-'
    ? (operatorName && !warehouseDisplay.toLowerCase().includes(operatorName.toLowerCase())
      ? `${warehouseDisplay} (${operatorName})`
      : warehouseDisplay)
    : (operatorName || '-');

  const handleDownload = async (doc) => {
    setDownloadingId(doc.id);
    setErrorMsg('');
    try {
      await downloadPickupSlipPdf(doc.id, doc.display_filename || doc.original_filename);
    } catch (err) {
      setErrorMsg(err.message || '출고증 다운로드 중 오류가 발생했습니다.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleConfirmDateOnly = async (doc) => {
    setConfirmingId(doc.id);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/warehouse/documents/${doc.id}/confirm-pickup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_id: order.id,
          pickup_date: doc.detected_pickup_date || formatPickupDateOnly(order.pickup_date) || null,
          update_order_status: false,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || '픽업일 확정 반영에 실패했습니다.');
      }
      const updatedDocsRes = await fetch(`/api/warehouse/orders/${order.id}/documents`);
      if (updatedDocsRes.ok) {
        const updated = await updatedDocsRes.json();
        setDocs(Array.isArray(updated) ? updated : []);
      }
      if (onConfirmed) onConfirmed();
    } catch (err) {
      setErrorMsg(err.message || '픽업일 확정 반영 중 오류가 발생했습니다.');
    } finally {
      setConfirmingId(null);
    }
  };

  const getMatchBadge = (status, applied = false) => {
    if (status === 'CONFIRMED') {
      return {
        label: t('dispatch.pickup_doc_status_confirmed', '검수 확정'),
        color: '#049a43',
        bg: 'rgba(4, 154, 67, 0.12)',
        border: 'rgba(4, 154, 67, 0.3)',
      };
    }
    if (status === 'AUTO_MATCHED') {
      return {
        label: applied
          ? t('dispatch.pickup_doc_status_auto_applied', '자동 반영')
          : t('dispatch.pickup_doc_status_auto', '자동 매칭'),
        color: 'rgb(10, 28, 143)',
        bg: 'rgba(10, 28, 143, 0.1)',
        border: 'rgba(10, 28, 143, 0.28)',
      };
    }
    return {
      label: t('dispatch.pickup_doc_status_review', '검수 필요'),
      color: '#d97706',
      bg: 'rgba(217, 119, 6, 0.12)',
      border: 'rgba(217, 119, 6, 0.3)',
    };
  };

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
        backgroundColor: 'rgba(0,0,0,0.45)', backdropFilter: 'blur(4px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '16px'
      }}
    >
      <div
        className="glass-card"
        onClick={e => e.stopPropagation()}
        style={{
          width: '100%', maxWidth: '580px', padding: '24px', position: 'relative',
          boxShadow: '0 14px 32px rgba(0,0,0,0.24)', maxHeight: '88vh', overflowY: 'auto'
        }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label={t('dispatch.close', '닫기')}
          style={{
            position: 'absolute', top: '16px', right: '16px',
            background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)'
          }}
        >
          <X size={20} />
        </button>

        <h2 style={{ margin: '0 0 18px 0', fontSize: '1.15rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Truck size={20} color="rgb(10, 28, 143)" />
          <span>{t('dispatch.pickup_modal_title', '픽업 정보 및 창고 출고증')}</span>
        </h2>

        {/* 픽업 핵심 정보 5개 항목 (픽업 날짜[시간 제외], 창고 위치, S/N, 모델, 딜러) */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '12px',
            padding: '16px',
            borderRadius: '10px',
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border-color)',
            marginBottom: '18px'
          }}
        >
          <div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '4px' }}>
              {t('dispatch.pickup_date_label', '픽업 날짜')}
            </div>
            <div style={{ fontSize: '0.98rem', fontWeight: 700, color: 'rgb(10, 28, 143)' }}>
              {pickupDateDisplay}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '4px' }}>
              {t('dispatch.pickup_location_label', '창고 위치')}
            </div>
            <div style={{ fontSize: '0.95rem', fontWeight: 600, color: 'var(--text-primary)' }}>
              {locationDisplay}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '4px' }}>
              {t('dispatch.pickup_model_label', '모델')}
            </div>
            <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              {modelDisplay}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '4px' }}>
              {t('dispatch.pickup_sn_label', 'S/N')}
            </div>
            <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--accent-cyan)' }}>
              {snDisplay}
            </div>
          </div>
          <div style={{ gridColumn: '1 / -1', borderTop: '1px dashed var(--border-color)', paddingTop: '10px' }}>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '4px' }}>
              {t('dispatch.pickup_dealer_label', '딜러')}
            </div>
            <div style={{ fontSize: '0.95rem', fontWeight: 600, color: 'var(--text-primary)' }}>
              {dealerDisplay}
            </div>
          </div>
        </div>

        {/* 연결된 창고 출고증 PDF 다운로드 섹션 */}
        <div>
          <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <FileText size={16} color="rgb(10, 28, 143)" />
            <span>{t('dispatch.pickup_docs_title', '연결된 창고 출고증 (PDF)')}</span>
          </div>

          {errorMsg && (
            <div style={{
              marginBottom: '10px', padding: '10px 12px', borderRadius: '8px',
              background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.3)',
              color: '#dc2626', fontSize: '0.82rem'
            }}>
              {errorMsg}
            </div>
          )}

          {loading ? (
            <div style={{ padding: '18px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
              {t('common.loading', '데이터를 불러오는 중입니다...')}
            </div>
          ) : pickupDocs.length === 0 ? (
            <div style={{
              padding: '16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.85rem',
              borderRadius: '8px', border: '1px dashed var(--border-color)'
            }}>
              {t('dispatch.pickup_docs_empty', '연결된 창고 출고증 PDF가 아직 없습니다.')}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {pickupDocs.map((doc) => {
                const badge = getMatchBadge(doc.match_status, doc.pickup_applied_to_order);
                return (
                  <div
                    key={doc.id}
                    style={{
                      padding: '12px 14px',
                      borderRadius: '10px',
                      border: '1px solid var(--border-color)',
                      background: 'var(--bg-card)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--text-primary)', wordBreak: 'break-all' }}>
                          {doc.display_filename || doc.original_filename}
                        </div>
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: '3px', display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                          {doc.document_no && <span>No. {doc.document_no}</span>}
                          {doc.detected_warehouse && <span>{doc.detected_warehouse}</span>}
                          {doc.file_size ? <span>{formatFileSizeKb(doc.file_size)}</span> : null}
                        </div>
                      </div>
                      <span
                        style={{
                          fontSize: '0.72rem', fontWeight: 600, padding: '2px 8px', borderRadius: '12px',
                          color: badge.color, background: badge.bg, border: `1px solid ${badge.border}`,
                          whiteSpace: 'nowrap', flexShrink: 0
                        }}
                      >
                        {badge.label}
                      </span>
                    </div>

                    <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                      {isAdmin && !doc.pickup_applied_to_order && (
                        <button
                          type="button"
                          onClick={() => handleConfirmDateOnly(doc)}
                          disabled={confirmingId === doc.id}
                          className="btn btn-outline"
                          style={{ padding: '6px 12px', fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                        >
                          <CheckCircle size={14} />
                          {t('dispatch.pickup_doc_apply_date', '픽업일 확정 반영')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDownload(doc)}
                        disabled={downloadingId === doc.id}
                        className="btn-wia-gold-hover"
                        style={{
                          background: 'rgb(10, 28, 143)',
                          border: '1px solid rgb(10, 28, 143)',
                          color: '#ffffff',
                          padding: '6px 14px',
                          borderRadius: '8px',
                          fontSize: '0.82rem',
                          fontWeight: 600,
                          cursor: downloadingId === doc.id ? 'wait' : 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          transition: 'all 0.2s'
                        }}
                      >
                        <Download size={14} />
                        {downloadingId === doc.id
                          ? t('dispatch.pickup_doc_downloading', '다운로드 중...')
                          : t('dispatch.pickup_doc_download', '출고증 다운로드')}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
