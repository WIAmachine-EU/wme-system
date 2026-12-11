import React, { useState, useEffect } from 'react';
import { Search, Package, CheckCircle, X, Truck, Download, FileText, Inbox, AlertTriangle, Trash2, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import CopyableField from '../../components/CopyableField';
import { useStickyTableHeader } from '../../hooks/useStickyTableHeader';
import {
  WAREHOUSE_OPTIONS,
  formatWarehouseLocation,
  matchMasterCode,
  matchStandardPort,
  matchWarehouseOption,
} from '../../utils/masterCodeMatcher';

const EditDocumentIcon = ({ size = 14 }) => (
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
      d="M16.707 0L14.707 2H3C2.448 2 2 2.448 2 3V22H16V16H22V9.293L24 7.293V19.414L19.414 24H0V3C0 1.343 1.343 0 3 0H16.707ZM18 18V22.586L22.586 18H18Z"
    />
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M5 14.757L18.879 0.879A3 3 0 0 1 23.121 5.121L9.243 19H5V14.757ZM7 15.586V17H8.414L21.707 3.707A1 1 0 0 0 20.293 2.293L7 15.586Z"
    />
  </svg>
);

function CargoDetailModal({ isOpen, onClose, serialNumber, modelName }) {
  const { t } = useTranslation();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (isOpen && serialNumber) {
      setLoading(true);
      fetch(`/api/cargo-details/${encodeURIComponent(serialNumber)}`)
        .then(res => {
          if (!res.ok) throw new Error('Not found');
          return res.json();
        })
        .then(data => {
          setData(Array.isArray(data) ? data : [data]);
          setLoading(false);
        })
        .catch(err => {
          setData([]);
          setLoading(false);
        });
    }
  }, [isOpen, serialNumber]);

  if (!isOpen) return null;

  return (
    <div style={{
      position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
      backgroundColor: 'rgba(0,0,0,0.4)', backdropFilter: 'blur(4px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999
    }}>
      <div className="glass-card" style={{ width: '90%', maxWidth: '850px', padding: '24px', position: 'relative', boxShadow: '0 10px 25px rgba(0,0,0,0.2)' }}>
        <button onClick={onClose} style={{ position: 'absolute', top: '16px', right: '16px', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-primary)' }}>
          <X size={20} />
        </button>
        <h2 style={{ margin: '0 0 20px 0', fontSize: '1.2rem', color: 'var(--text-primary)' }}>
          ◎ Machine Details
        </h2>

        {loading ? (
          <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text-muted)' }}>{t('common.loading', 'Loading data...')}</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            <div style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)', borderBottom: '2px solid var(--border-color)', paddingBottom: '12px' }}>
              <span style={{ marginRight: '28px' }}>• {modelName || '-'}</span>
              <span>• S/N : <span style={{ color: 'var(--accent-cyan)' }}>{serialNumber || '-'}</span></span>
            </div>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
              {(data && data.length > 0 ? data : [{}]).map((item, idx) => (
                <React.Fragment key={idx}>
                  {idx > 0 && <hr style={{ border: 'none', borderTop: '1px dashed var(--border-color)', margin: '0' }} />}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '0.95rem', color: 'var(--text-secondary)' }}>
                    <div>
                      <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>• Item:</span> {item.item === 'CC' ? 'C/C' : (item.item || '-')}
                    </div>
                    
                    <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap' }}>
                      <div>
                        <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>• Box:</span> {item.qty || '-'}
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>• Box No:</span> {item.box_no || '-'}
                      </div>
                    </div>
                    
                    <div>
                      <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>• Dimension (L/W/H cm):</span> <span style={{ fontFamily: 'SUITE', fontWeight: 750, color: 'rgb(255, 87, 51)' }}>{item.dimensions || '-'}</span>
                    </div>
                    
                    <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap' }}>
                      <div>
                        <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>• N.W(KG):</span> {item.net_weight || '-'}
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>• G.W(KG):</span> <span style={{ color: 'rgb(255, 87, 51)' }}>{item.gross_weight || '-'}</span>
                      </div>
                    </div>
                  </div>
                </React.Fragment>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

const formatPickupDateOnly = (dateVal) => {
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

const formatFileSizeKb = (bytes) => {
  if (!bytes || isNaN(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

const downloadPickupSlipPdf = async (docId, fallbackFilename = 'pickup_slip.pdf') => {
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

function PickupDetailModal({ isOpen, onClose, order, warehouseDisplay, isAdmin, onConfirmed }) {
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
  const dealerDisplay = order.dealer_company?.name || order.dealer?.name || primaryDoc?.recipient || '-';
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

          {successMsg && (
          <div style={{
            marginBottom: '12px', padding: '10px 12px', borderRadius: '8px',
            background: 'rgba(4, 154, 67, 0.1)', border: '1px solid rgba(4, 154, 67, 0.3)',
            color: '#049a43', fontSize: '0.82rem', fontWeight: 600,
            display: 'flex', alignItems: 'center', gap: '6px'
          }}>
            <CheckCircle size={15} style={{ flexShrink: 0 }} />
            <span>{successMsg}</span>
          </div>
        )}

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

function PickupReviewQueueModal({ isOpen, onClose, queueItems, orders, isAdmin, onRefresh }) {
  const { t } = useTranslation();
  const [selectedOrderMap, setSelectedOrderMap] = useState({});
  const [pickupDateMap, setPickupDateMap] = useState({});
  const [alsoDispatchMap, setAlsoDispatchMap] = useState({});
  const [busyDocId, setBusyDocId] = useState(null);
  const [reprocessingDocId, setReprocessingDocId] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    const initOrder = {};
    const initDate = {};
    (queueItems || []).forEach(item => {
      initOrder[item.id] = item.order_id || item.suggested_order_id || '';
      initDate[item.id] = formatPickupDateOnly(item.detected_pickup_date) || '';
    });
    setSelectedOrderMap(initOrder);
    setPickupDateMap(initDate);
    setAlsoDispatchMap({});
    setErrorMsg('');
  }, [isOpen, queueItems]);

  useEffect(() => {
    if (!isOpen) {
      setSuccessMsg('');
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleConfirm = async (item) => {
    const targetOrderId = Number(selectedOrderMap[item.id] || item.order_id || 0);
    if (!targetOrderId) {
      setErrorMsg('먼저 연결할 장비(P/O / S/N)를 선택해 주세요.');
      return;
    }
    setBusyDocId(item.id);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/warehouse/documents/${item.id}/confirm-pickup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_id: targetOrderId,
          pickup_date: pickupDateMap[item.id] || null,
          update_order_status: Boolean(alsoDispatchMap[item.id]),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || '확정 반영에 실패했습니다.');
      }
      if (onRefresh) await onRefresh();
    } catch (err) {
      setErrorMsg(err.message || '확정 반영 중 오류가 발생했습니다.');
    } finally {
      setBusyDocId(null);
    }
  };

  const handleReject = async (item) => {
    if (!window.confirm('이 출고증을 검수 함에서 제외하시겠습니까?')) return;
    setBusyDocId(item.id);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/warehouse/documents/${item.id}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: '관리자 수동 제외' }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || '제외 처리에 실패했습니다.');
      }
      if (onRefresh) await onRefresh();
    } catch (err) {
      setErrorMsg(err.message || '제외 처리 중 오류가 발생했습니다.');
    } finally {
      setBusyDocId(null);
    }
  };

  const handleDownload = async (item) => {
    setBusyDocId(item.id);
    setErrorMsg('');
    try {
      await downloadPickupSlipPdf(item.id, item.display_filename || item.original_filename);
    } catch (err) {
      setErrorMsg(err.message || 'PDF 다운로드 중 오류가 발생했습니다.');
    } finally {
      setBusyDocId(null);
    }
  };

  const formatCompactOcrError = (rawError) => {
    if (!rawError) return '';
    const text = String(rawError).trim();
    if (!text) return '';
    const leadMatch = text.match(/^(\d{3})\s+([A-Z][A-Z0-9_ -]{1,35}?)(?:\s*[.:{]|$)/);
    if (leadMatch) return `${leadMatch[1]} ${leadMatch[2].trim()}`;
    const codeMatch = text.match(/['"]?code['"]?\s*[:=]\s*(\d{3})\b/);
    const statusMatch = text.match(/['"]?status['"]?\s*[:=]\s*['"]([A-Z0-9_]+)['"]/);
    if (codeMatch && statusMatch) return `${codeMatch[1]} ${statusMatch[1]}`;
    if (codeMatch) return `HTTP ${codeMatch[1]}`;
    const compact = text.split(/[\r\n]|\.\s*\{|\s+\{/)[0].trim().replace(/\.$/, '');
    const summary = compact || text.split(/[\r\n]/)[0].trim();
    return summary.length <= 80 ? summary : `${summary.slice(0, 77)}...`;
  };

  const handleReprocessOcr = async (item) => {
    setBusyDocId(item.id);
    setReprocessingDocId(item.id);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await fetch(`/api/warehouse/documents/${item.id}/reprocess-ocr`, {
        method: 'POST',
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || '재판독 요청에 실패했습니다.');
      }
      const data = await res.json().catch(() => ({}));
      if (data.status === 'ocr_failed') {
        const compactErr = formatCompactOcrError(data.ocr_error);
        setErrorMsg(
          compactErr
            ? `${t('dispatch.review_queue_ocr_error_prefix', '판독 실패')}: ${compactErr}`
            : t('dispatch.review_queue_ocr_error_prefix', '판독 실패')
        );
      } else if (data.auto_applied) {
        const refLabel = data.reference_no || `#${data.order_id || ''}`;
        const snLabel = data.detected_sn || '-';
        const dateLabel = data.detected_pickup_date || '-';
        setSuccessMsg(
          t('dispatch.review_queue_auto_applied_notice', {
            po: refLabel,
            sn: snLabel,
            date: dateLabel,
            defaultValue: `자동 매칭 완료: ${refLabel} (${snLabel})의 픽업일(${dateLabel})이 시스템에 즉시 반영되었습니다.`
          })
        );
      }
      if (onRefresh) await onRefresh();
    } catch (err) {
      setErrorMsg(err.message || '재판독 중 오류가 발생했습니다.');
    } finally {
      setBusyDocId(null);
      setReprocessingDocId(null);
    }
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
          width: '100%', maxWidth: '780px', padding: '24px', position: 'relative',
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

        <h2 style={{ margin: '0 0 16px 0', fontSize: '1.15rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Inbox size={20} color="rgb(10, 28, 143)" />
          <span>{t('dispatch.review_queue_title', '창고 출고증 자동 수집 검수 함')}</span>
        </h2>

        {successMsg && (
          <div style={{
            marginBottom: '12px', padding: '10px 12px', borderRadius: '8px',
            background: 'rgba(4, 154, 67, 0.1)', border: '1px solid rgba(4, 154, 67, 0.3)',
            color: '#049a43', fontSize: '0.82rem', fontWeight: 600,
            display: 'flex', alignItems: 'center', gap: '6px'
          }}>
            <CheckCircle size={15} style={{ flexShrink: 0 }} />
            <span>{successMsg}</span>
          </div>
        )}

        {errorMsg && (
          <div style={{
            marginBottom: '12px', padding: '10px 12px', borderRadius: '8px',
            background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.3)',
            color: '#dc2626', fontSize: '0.82rem'
          }}>
            {errorMsg}
          </div>
        )}

        {(!queueItems || queueItems.length === 0) ? (
          <div style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
            {t('dispatch.review_queue_empty', '검수 대기 중인 창고 출고증이 없습니다.')}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {queueItems.map(item => {
              const isNeedsReview = item.match_status === 'NEEDS_REVIEW';
              return (
                <div
                  key={item.id}
                  style={{
                    padding: '14px 16px',
                    borderRadius: '10px',
                    border: `1px solid ${isNeedsReview ? 'rgba(217, 119, 6, 0.4)' : 'var(--border-color)'}`,
                    background: 'var(--bg-card)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {item.display_filename || item.original_filename}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '3px', display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                        <span>{t('dispatch.pickup_model_label', '모델')}: <strong>{item.detected_model || '-'}</strong></span>
                        <span>{t('dispatch.pickup_sn_label', 'S/N')}: <strong style={{ color: 'var(--accent-cyan)' }}>{item.detected_serial_number || '-'}</strong></span>
                        <span>{t('dispatch.pickup_date_label', '픽업 날짜')}: <strong>{formatPickupDateOnly(item.detected_pickup_date) || '-'}</strong></span>
                        {item.detected_warehouse && <span>창고: <strong>{item.detected_warehouse}</strong></span>}
                        {item.recipient && <span>{t('dispatch.pickup_dealer_label', '딜러')}: <strong>{item.recipient}</strong></span>}
                      </div>
                      {item.ocr_error && (
                        <div style={{
                          marginTop: '6px', padding: '5px 9px', borderRadius: '6px',
                          background: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.25)',
                          fontSize: '0.75rem', color: '#dc2626', display: 'inline-flex', alignItems: 'center', gap: '5px',
                          maxWidth: '100%'
                        }}>
                          <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                          <span>
                            <strong>{t('dispatch.review_queue_ocr_error_prefix', '판독 실패')}:</strong> {formatCompactOcrError(item.ocr_error)}
                          </span>
                        </div>
                      )}
                      {item.match_reason === 'model_mismatch' && (
                        <div style={{ marginTop: '6px', fontSize: '0.76rem', color: '#d97706', display: 'flex', alignItems: 'center', gap: '5px' }}>
                          <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                          <span>
                            S/N 일치 주문({item.suggested_reference_no} / {item.suggested_model})과 판독 모델명({item.detected_model})이 달라 수동 확인이 필요합니다.
                          </span>
                        </div>
                      )}
                      {item.match_reason === 'missing_pickup_date' && (
                        <div style={{ marginTop: '6px', fontSize: '0.76rem', color: '#d97706', display: 'flex', alignItems: 'center', gap: '5px' }}>
                          <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                          <span>
                            장비({item.suggested_reference_no} / {item.suggested_model})는 일치하나 출고증에서 픽업 날짜를 인식하지 못해 수동 입력이 필요합니다.
                          </span>
                        </div>
                      )}
                      {item.match_reason === 'model_unverified' && (
                        <div style={{ marginTop: '6px', fontSize: '0.76rem', color: '#d97706', display: 'flex', alignItems: 'center', gap: '5px' }}>
                          <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                          <span>
                            S/N은 주문({item.suggested_reference_no} / {item.suggested_model})과 일치하나 출고증 모델명 교차 확인이 필요합니다.
                          </span>
                        </div>
                      )}
                      {item.match_reason === 'sn_not_found' && !item.ocr_error && (
                        <div style={{ marginTop: '6px', fontSize: '0.76rem', color: '#d97706', display: 'flex', alignItems: 'center', gap: '5px' }}>
                          <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                          <span>
                            판독된 S/N({item.detected_serial_number})과 일치하는 장비가 시스템에 없습니다. 연결 대상 장비를 직접 선택해 주세요.
                          </span>
                        </div>
                      )}
                    </div>
                    <span
                      style={{
                        fontSize: '0.72rem', fontWeight: 700, padding: '3px 9px', borderRadius: '12px', whiteSpace: 'nowrap',
                        color: isNeedsReview ? '#d97706' : 'rgb(10, 28, 143)',
                        background: isNeedsReview ? 'rgba(217, 119, 6, 0.12)' : 'rgba(10, 28, 143, 0.1)',
                        border: `1px solid ${isNeedsReview ? 'rgba(217, 119, 6, 0.35)' : 'rgba(10, 28, 143, 0.28)'}`
                      }}
                    >
                      {isNeedsReview
                        ? t('dispatch.pickup_doc_status_review', '검수 필요')
                        : t('dispatch.pickup_doc_status_auto', '자동 매칭')}
                    </span>
                  </div>

                  {isAdmin && (
                    <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '10px', alignItems: 'end' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                          {t('dispatch.review_queue_link_order', '연결 대상 장비 선택')}
                        </label>
                        <select
                          value={selectedOrderMap[item.id] || ''}
                          onChange={e => setSelectedOrderMap(prev => ({ ...prev, [item.id]: e.target.value }))}
                          style={{
                            width: '100%', padding: '6px 10px', borderRadius: '8px',
                            border: '1px solid var(--border-color)', background: 'var(--bg-input)',
                            color: 'var(--text-primary)', fontSize: '0.8rem'
                          }}
                        >
                          <option value="">{t('dispatch.review_queue_select_order', '-- 장비(P/O / S/N / 모델) 선택 --')}</option>
                          {item.order_id && !orders.some(o => o.id === item.order_id) && (
                            <option value={item.order_id}>
                              {item.order_reference_no || `#${item.order_id}`} | {item.order_model_name || '-'} | {item.order_serial_number || '-'}
                            </option>
                          )}
                          {orders.map(o => (
                            <option key={o.id} value={o.id}>
                              {o.reference_no} | {o.product_model?.model_name || '-'} | {o.serial_number || '-'} | {o.dealer_company?.name || '-'}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                          {t('dispatch.pickup_date_label', '픽업 날짜')}
                        </label>
                        <input
                          type="date"
                          value={pickupDateMap[item.id] || ''}
                          onChange={e => setPickupDateMap(prev => ({ ...prev, [item.id]: e.target.value }))}
                          style={{
                            width: '100%', padding: '5px 10px', borderRadius: '8px',
                            border: '1px solid var(--border-color)', background: 'var(--bg-input)',
                            color: 'var(--text-primary)', fontSize: '0.8rem'
                          }}
                        />
                      </div>
                    </div>
                  )}

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', paddingTop: '4px' }}>
                    {isAdmin ? (
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.76rem', color: 'var(--text-secondary)', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={Boolean(alsoDispatchMap[item.id])}
                          onChange={e => setAlsoDispatchMap(prev => ({ ...prev, [item.id]: e.target.checked }))}
                        />
                        <span>{t('dispatch.review_queue_also_dispatch', '확정 시 출고 완료(DISPATCHED) 상태로 함께 전환')}</span>
                      </label>
                    ) : <span />}

                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                      <button
                        type="button"
                        onClick={() => handleDownload(item)}
                        disabled={busyDocId === item.id}
                        className="btn btn-outline"
                        style={{ padding: '5px 10px', fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                      >
                        <Download size={13} /> PDF
                      </button>
                      {isAdmin && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleReprocessOcr(item)}
                            disabled={busyDocId === item.id}
                            className="btn btn-outline"
                            style={{
                              padding: '5px 10px',
                              fontSize: '0.78rem',
                              color: 'rgb(10, 28, 143)',
                              borderColor: 'rgba(10, 28, 143, 0.35)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              cursor: busyDocId === item.id ? 'wait' : 'pointer'
                            }}
                          >
                            <RefreshCw size={13} />
                            {reprocessingDocId === item.id
                              ? t('dispatch.review_queue_reprocessing', '재판독 중...')
                              : t('dispatch.review_queue_reprocess', '재판독')}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleReject(item)}
                            disabled={busyDocId === item.id}
                            className="btn btn-outline"
                            style={{ padding: '5px 10px', fontSize: '0.78rem', color: '#dc2626', borderColor: 'rgba(220, 38, 38, 0.35)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                          >
                            <Trash2 size={13} /> {t('dispatch.review_queue_reject', '제외')}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleConfirm(item)}
                            disabled={busyDocId === item.id}
                            className="btn btn-primary btn-wia-gold-hover"
                            style={{ padding: '5px 12px', fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                          >
                            <CheckCircle size={13} /> {t('dispatch.review_queue_confirm', '확정 반영')}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

const AGING_COLORS = {
  NORMAL: { color: 'rgb(4, 154, 67)', bg: 'rgba(4, 154, 67, 0.12)' },       // 일반 재고: rgb(4, 154, 67)
  LONG: { color: 'rgb(254, 151, 6)', bg: 'rgba(254, 151, 6, 0.12)' },       // 장기 재고: rgb(254, 151, 6)
  CRITICAL: { color: 'rgb(255, 25, 0)', bg: 'rgba(255, 25, 0, 0.12)' }     // 악성 재고: rgb(255, 25, 0)
};

const calculateAging = (etd) => {
  if (!etd) return { type: 'NORMAL', status: '일반', days: 0, ...AGING_COLORS.NORMAL };
  const etdDate = new Date(etd);
  const today = new Date();
  const diffTime = Math.abs(today - etdDate);
  const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));

  if (diffDays <= 180) return { type: 'NORMAL', status: '일반', days: diffDays, ...AGING_COLORS.NORMAL };
  if (diffDays <= 360) return { type: 'LONG', status: '장기', days: diffDays, ...AGING_COLORS.LONG };
  return { type: 'CRITICAL', status: '악성', days: diffDays, ...AGING_COLORS.CRITICAL };
};

export default function AdminDispatch({ isMobileView, currentRole = 'SCM_ADMIN' }) {
  const { t } = useTranslation();
  const { cardRef, toolbarRef } = useStickyTableHeader(!isMobileView);
  const isAdmin = currentRole === 'SCM_ADMIN';

  const getStandardPort = (rawPort) => {
    return matchStandardPort(rawPort, portCodes);
  };

  const getWarehouseDisplay = (order) => {
    return formatWarehouseLocation(order?.warehouse, order?.destination_port, order?.shipment?.pod);
  };

  const formatRentalPeriod = (startDate, endDate) => {
    if (!startDate && !endDate) return '-';
    const startStr = startDate ? new Date(startDate).toLocaleDateString() : '';
    const endStr = endDate ? new Date(endDate).toLocaleDateString() : '';
    if (startStr && endStr) return `${startStr} ~ ${endStr}`;
    if (endStr) return `~ ${endStr}`;
    return `${startStr} ~`;
  };

  const getAgingStatus = (etd) => {
    const raw = calculateAging(etd);
    let statusText = t('dispatch.aging_normal', '일반');
    if (raw.type === 'LONG') statusText = t('dispatch.aging_long', '장기');
    else if (raw.type === 'CRITICAL') statusText = t('dispatch.aging_critical', '악성');
    return { ...raw, statusText };
  };

  const getEffectiveStockType = (order) => {
    const raw = String(order?.stock_type || '').trim().toUpperCase();
    if (raw) return raw;
    const ref = String(order?.reference_no || '').trim().toUpperCase();
    if (order?.is_corporate_stock === false || ref.startsWith('A')) {
      return 'DEALER_ORDER';
    }
    return 'AVAILABLE';
  };

  const getStockTypeBadge = (rawType) => {
    const sType = rawType || 'AVAILABLE';
    switch (sType) {
      case 'AVAILABLE':
        return {
          label: t('menu2.type_available', '판매가능'),
          color: 'var(--status-stock)',
          bg: 'hsla(142, 76%, 46%, 0.15)',
          border: 'hsla(142, 76%, 46%, 0.3)'
        };
      case 'RESERVED':
        return {
          label: t('menu2.type_reserved', '예약'),
          color: '#7c3aed',
          bg: 'hsla(262, 83%, 58%, 0.15)',
          border: 'hsla(262, 83%, 58%, 0.3)'
        };
      case 'RENTAL':
        return {
          label: t('menu2.type_rental', '임대'),
          color: 'var(--status-production)',
          bg: 'hsla(45, 93%, 58%, 0.15)',
          border: 'hsla(45, 93%, 58%, 0.3)'
        };
      case 'SHOWROOM':
        return {
          label: t('menu2.type_showroom', '전시'),
          color: 'var(--accent-cyan)',
          bg: 'hsla(200, 90%, 60%, 0.15)',
          border: 'hsla(200, 90%, 60%, 0.3)'
        };
      case 'PROMOTION':
        return {
          label: t('menu2.type_promotion', '프로모션'),
          color: 'var(--accent-pink)',
          bg: 'hsla(340, 82%, 52%, 0.15)',
          border: 'hsla(340, 82%, 52%, 0.3)'
        };
      case 'DEALER_ORDER':
        return {
          label: t('menu2.type_dealer_order', '딜러주문'),
          color: 'var(--accent-cyan)',
          bg: 'hsla(200, 76%, 46%, 0.15)',
          border: 'hsla(200, 76%, 46%, 0.3)'
        };
      default:
        return {
          label: sType,
          color: 'var(--text-secondary)',
          bg: 'var(--bg-secondary)',
          border: 'var(--border-color)'
        };
    }
  };

  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  const [models, setModels] = useState([]);
  const [dealers, setDealers] = useState([]);
  const [ncCodes, setNcCodes] = useState([]);
  const [incotermCodes, setIncotermCodes] = useState([]);
  const [portCodes, setPortCodes] = useState([]);

  const [editingOrder, setEditingOrder] = useState(null);
  const [editForm, setEditForm] = useState({
    product_model_id: '',
    reference_no: '',
    nc: '',
    dealer_company_id: '',
    serial_number: '',
    so_no: '',
    price: '',
    destination_port: '',
    detail_spec: '',
    incoterms: '',
    warehouse: '-',
    etd: '',
    eta: '',
    remark: '',
    stock_type: 'AVAILABLE'
  });

  const [agingFilter, setAgingFilter] = useState('ALL');
  const [stockTypeFilter, setStockTypeFilter] = useState('ALL');

  const [expandedRows, setExpandedRows] = useState(new Set());

  const [modalOpen, setModalOpen] = useState(false);
  const [selectedSN, setSelectedSN] = useState(null);
  const [selectedModel, setSelectedModel] = useState(null);

  const [pickupModalOrder, setPickupModalOrder] = useState(null);
  const [reviewQueue, setReviewQueue] = useState([]);
  const [reviewModalOpen, setReviewModalOpen] = useState(false);

  const openCargoModal = (sn, model) => {
    if (!sn) return;
    setSelectedSN(sn);
    setSelectedModel(model);
    setModalOpen(true);
  };

  const openPickupModal = (order) => {
    if (!order) return;
    setPickupModalOrder(order);
  };

  const hasOrderPickupInfo = (order) => Boolean(order?.has_pickup_slip || order?.pickup_date);

  const fetchReviewQueue = async () => {
    try {
      const res = await fetch('/api/warehouse/documents/review-queue');
      if (res.ok) {
        const data = await res.json();
        setReviewQueue(Array.isArray(data) ? data : []);
      }
    } catch (err) {
      console.error("Failed to fetch pickup review queue:", err);
    }
  };

  const toggleRow = (orderId) => {
    setExpandedRows(prev => {
      const newSet = new Set(prev);
      if (newSet.has(orderId)) {
        newSet.delete(orderId);
      } else {
        newSet.add(orderId);
      }
      return newSet;
    });
  };

  const fetchDispatchOrders = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/orders?status_filter=IN_STOCK');
      const data = await res.json();
      if (Array.isArray(data)) {
        setOrders(data);
      }
    } catch (err) {
      console.error("Failed to fetch dispatch orders:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDispatchOrders();
    fetchReviewQueue();
    fetch('/api/models').then(res => res.json()).then(data => Array.isArray(data) && setModels(data)).catch(console.error);
    fetch('/api/dealers').then(res => res.json()).then(data => Array.isArray(data) && setDealers(data)).catch(console.error);
    fetch('/api/master-data/nc-codes').then(res => res.json()).then(data => Array.isArray(data) && setNcCodes(data)).catch(console.error);
    fetch('/api/master-data/incoterm-codes').then(res => res.json()).then(data => Array.isArray(data) && setIncotermCodes(data)).catch(console.error);
    fetch('/api/master-data/port-codes').then(res => res.json()).then(data => Array.isArray(data) && setPortCodes(data)).catch(console.error);
  }, []);

  const formatDateForInput = (dateVal) => {
    if (!dateVal) return '';
    try {
      const d = new Date(dateVal);
      if (isNaN(d.getTime())) return '';
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    } catch (e) {
      return '';
    }
  };

  const handleEditClick = (order) => {
    setEditingOrder(order);
    const initialWarehouse = matchWarehouseOption(order.warehouse, order.destination_port, order.shipment?.pod);
    const initialEtd = formatDateForInput(order.etd || order.shipment?.etd);
    const initialEta = formatDateForInput(order.eta || order.shipment?.eta);
    const matchedNc = matchMasterCode(order.nc, ncCodes, 'nc_code');
    const matchedIncoterm = matchMasterCode(order.incoterms, incotermCodes, 'incoterm_code');
    const matchedPort = matchStandardPort(order.destination_port, portCodes);

    setEditForm({
      product_model_id: order.product_model_id || '',
      reference_no: order.reference_no || '',
      nc: matchedNc,
      dealer_company_id: order.dealer_company_id || '',
      serial_number: order.serial_number || '',
      so_no: order.so_no || '',
      price: order.price || '',
      destination_port: matchedPort,
      detail_spec: order.detail_spec || '',
      incoterms: matchedIncoterm,
      warehouse: initialWarehouse,
      etd: initialEtd,
      eta: initialEta,
      remark: order.remark || '',
      stock_type: getEffectiveStockType(order)
    });
  };

  const handleUpdateSubmit = async (e) => {
    e.preventDefault();
    if (!editingOrder) return;
    try {
      const res = await fetch(`/api/orders/${editingOrder.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          product_model_id: parseInt(editForm.product_model_id) || null,
          reference_no: editForm.reference_no,
          nc: editForm.nc,
          dealer_company_id: parseInt(editForm.dealer_company_id) || null,
          serial_number: editForm.serial_number,
          so_no: editForm.so_no,
          price: editForm.price,
          destination_port: editForm.destination_port,
          detail_spec: editForm.detail_spec,
          incoterms: editForm.incoterms,
          warehouse: editForm.warehouse || '-',
          etd: editForm.etd ? `${editForm.etd}T00:00:00` : null,
          eta: editForm.eta ? `${editForm.eta}T00:00:00` : null,
          remark: editForm.remark,
          stock_type: editForm.stock_type
        })
      });
      if (res.ok) {
        alert("장비 정보가 성공적으로 업데이트되었습니다.");
        setEditingOrder(null);
        fetchDispatchOrders();
      } else {
        const errorData = await res.json();
        alert(`업데이트 실패: ${errorData.detail || "알 수 없는 오류"}`);
      }
    } catch (err) {
      alert("업데이트 중 오류가 발생했습니다.");
    }
  };

  const handleDispatchOrder = async (orderId) => {
    if (!isAdmin) return;
    if (!window.confirm("이 장비를 출고 처리하시겠습니까? (출고 처리 시 창고 리스트에서 제외됩니다)")) return;
    try {
      const res = await fetch(`/api/orders/${orderId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to_status: 'SOLD',
          direction: 'FORWARD',
          changed_by_id: 1 // Default to 1 for simplicity here
        })
      });
      if (res.ok) {
        fetchDispatchOrders();
      } else {
        const errData = await res.json().catch(() => ({}));
        alert(errData.detail || "출고 처리 중 오류가 발생했습니다.");
      }
    } catch (e) {
      console.error(e);
      alert("출고 처리 중 오류가 발생했습니다.");
    }
  };

  const filteredOrders = orders.filter(o => {
    const s = searchQuery.toLowerCase();
    const sn = o.serial_number ? o.serial_number.toLowerCase() : '';
    const mn = o.product_model && o.product_model.model_name ? o.product_model.model_name.toLowerCase() : '';
    const po = o.reference_no ? o.reference_no.toLowerCase() : '';
    const nc = o.nc ? o.nc.toLowerCase() : '';
    const dealerName = (o.dealer_company?.name || o.dealer?.name || '').toLowerCase();
    const wh = getWarehouseDisplay(o).toLowerCase();
    const matchesSearch = sn.includes(s) || mn.includes(s) || po.includes(s) || nc.includes(s) || dealerName.includes(s) || wh.includes(s);
    if (!matchesSearch) return false;

    if (agingFilter === 'LONG_DEAD') {
      const aging = getAgingStatus(o.etd);
      if (aging.status === '일반') return false;
    }

    if (stockTypeFilter !== 'ALL') {
      const type = getEffectiveStockType(o);
      if (type !== stockTypeFilter) return false;
    }

    return true;
  });

  // 정렬 (Sorting) 상태 및 핸들러
  const [sortConfig, setSortConfig] = useState({ key: null, direction: 'asc' });

  const handleSort = (key) => {
    setSortConfig(prev => {
      if (prev.key === key) {
        return { key, direction: prev.direction === 'asc' ? 'desc' : 'asc' };
      }
      return { key, direction: 'asc' };
    });
  };

  const sortedOrders = [...filteredOrders].sort((a, b) => {
    if (!sortConfig.key) return 0;
    let valA = '';
    let valB = '';

    switch (sortConfig.key) {
      case 'model':
        valA = a.product_model?.model_name || '';
        valB = b.product_model?.model_name || '';
        break;
      case 'nc':
        valA = a.nc || '';
        valB = b.nc || '';
        break;
      case 'sn':
        valA = a.serial_number || '';
        valB = b.serial_number || '';
        break;
      case 'po':
        valA = a.reference_no || '';
        valB = b.reference_no || '';
        break;
      case 'dealer':
        valA = a.dealer_company?.name || a.dealer?.name || '';
        valB = b.dealer_company?.name || b.dealer?.name || '';
        break;
      case 'stock_type':
      case 'status':
        valA = getEffectiveStockType(a);
        valB = getEffectiveStockType(b);
        break;
      case 'warehouse':
      case 'location':
        valA = getWarehouseDisplay(a);
        valB = getWarehouseDisplay(b);
        break;
      case 'aging': {
        const daysA = getAgingStatus(a.etd).days;
        const daysB = getAgingStatus(b.etd).days;
        return sortConfig.direction === 'asc' ? daysA - daysB : daysB - daysA;
      }
      default:
        return 0;
    }
    const cmp = String(valA).localeCompare(String(valB), undefined, { numeric: true, sensitivity: 'base' });
    return sortConfig.direction === 'asc' ? cmp : -cmp;
  });

  const renderSortHeader = (key, label, width = '10%', align = 'center') => {
    const isSorted = sortConfig.key === key;
    const justify = align === 'left' ? 'flex-start' : (align === 'right' ? 'flex-end' : 'center');
    return (
      <th
        style={{
          width,
          textAlign: align,
          fontWeight: 'bold',
          cursor: 'pointer',
          userSelect: 'none',
          transition: 'all 0.2s',
          whiteSpace: 'nowrap'
        }}
        onClick={() => handleSort(key)}
        className="sortable-th"
        title={`${label} ${isSorted ? (sortConfig.direction === 'asc' ? '내림차순 정렬' : '오름차순 정렬') : '정렬'}`}
      >
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: justify,
          width: '100%',
          gap: '5px'
        }}>
          <span>{label}</span>
          <span style={{
            fontSize: '11px',
            fontWeight: isSorted ? 'bold' : 'normal',
            color: isSorted ? 'var(--wia-blue)' : 'var(--text-muted)',
            opacity: isSorted ? 1 : 0.35,
            transition: 'all 0.15s ease'
          }}>
            {isSorted ? (sortConfig.direction === 'asc' ? '▲' : '▼') : '⇅'}
          </span>
        </div>
      </th>
    );
  };

  return (
    <div className="page-body">
      <CargoDetailModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        serialNumber={selectedSN}
        modelName={selectedModel}
      />
      <PickupDetailModal
        isOpen={Boolean(pickupModalOrder)}
        onClose={() => setPickupModalOrder(null)}
        order={orders.find(o => o.id === pickupModalOrder?.id) || pickupModalOrder}
        warehouseDisplay={pickupModalOrder ? getWarehouseDisplay(orders.find(o => o.id === pickupModalOrder?.id) || pickupModalOrder) : '-'}
        isAdmin={isAdmin}
        onConfirmed={async () => {
          await Promise.all([fetchDispatchOrders(), fetchReviewQueue()]);
        }}
      />
      <PickupReviewQueueModal
        isOpen={reviewModalOpen}
        onClose={() => setReviewModalOpen(false)}
        queueItems={reviewQueue}
        orders={orders}
        isAdmin={isAdmin}
        onRefresh={async () => {
          await Promise.all([fetchDispatchOrders(), fetchReviewQueue()]);
        }}
      />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', paddingTop: '4px', paddingLeft: '28px' }}>
        <div>
          <h1 style={{ fontSize: '1.8rem', marginBottom: '4px' }}>{t('dispatch.page_title', 'WIA 창고')}</h1>
          {t('dispatch.page_desc', '') && (
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem' }}>
              {t('dispatch.page_desc', '')}
            </p>
          )}
        </div>
      </div>

      <div ref={cardRef} className="glass-card no-hover-bg" style={{ padding: '28px', marginBottom: '32px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <h2 style={{ fontSize: '1.3rem', display: 'flex', alignItems: 'center', gap: '10px', margin: 0 }}>
              <Package size={20} color="var(--accent-blue)" />
              <span>{t('dispatch.list_title', '입고된 장비 목록')}</span>
            </h2>
          </div>
          {(reviewQueue.length > 0 || isAdmin) && (
            <button
              type="button"
              onClick={() => setReviewModalOpen(true)}
              className={reviewQueue.length > 0 ? 'btn-wia-gold-hover' : 'btn btn-outline'}
              style={{
                padding: '6px 12px',
                borderRadius: '10px',
                fontSize: '0.8rem',
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                cursor: 'pointer',
                background: reviewQueue.length > 0 ? 'rgba(10, 28, 143, 0.08)' : 'transparent',
                border: `1px solid ${reviewQueue.length > 0 ? 'rgba(10, 28, 143, 0.35)' : 'var(--border-color)'}`,
                color: reviewQueue.length > 0 ? 'rgb(10, 28, 143)' : 'var(--text-secondary)',
                transition: 'all 0.2s'
              }}
            >
              <Inbox size={15} />
              <span>{t('dispatch.review_queue_btn', '출고증 검수 함')}</span>
              {reviewQueue.length > 0 && (
                <span
                  style={{
                    minWidth: '18px',
                    height: '18px',
                    padding: '0 6px',
                    borderRadius: '999px',
                    background: reviewQueue.some(q => q.match_status === 'NEEDS_REVIEW') ? '#d97706' : 'rgb(10, 28, 143)',
                    color: '#ffffff',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}
                >
                  {reviewQueue.length}
                </span>
              )}
            </button>
          )}
        </div>

        {/* 리스트 재고 수량 통계 + 검색/필터 통합 Header (틀 고정 대상) */}
        <div ref={toolbarRef} className="sticky-freeze-toolbar">
        <div style={{
          padding: isMobileView ? '14px 16px' : '12px 20px', backgroundColor: 'var(--bg-card)',
          border: '1px solid var(--border-color)', borderRadius: '12px',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap',
          boxShadow: '0 4px 12px rgba(0, 0, 0, 0.05)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: isMobileView ? '14px' : '18px', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{t('dispatch.stat_total', '전체:')}</span>
              <span style={{ fontSize: '0.78rem', fontWeight: 'bold', color: 'var(--text-primary)' }}>{filteredOrders.length}</span>
            </div>
            <div style={{ height: '16px', width: '1px', backgroundColor: 'var(--border-color)' }}></div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '0.78rem', fontWeight: 600, color: AGING_COLORS.NORMAL.color }}>{t('dispatch.stat_normal', '일반 재고:')}</span>
              <span style={{ fontSize: '0.78rem', fontWeight: 'bold', color: AGING_COLORS.NORMAL.color }}>
                {filteredOrders.filter(o => getAgingStatus(o.etd).type === 'NORMAL').length}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '0.78rem', fontWeight: 600, color: AGING_COLORS.LONG.color }}>{t('dispatch.stat_long', '장기 재고:')}</span>
              <span style={{ fontSize: '0.78rem', fontWeight: 'bold', color: AGING_COLORS.LONG.color }}>
                {filteredOrders.filter(o => getAgingStatus(o.etd).type === 'LONG').length}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '0.78rem', fontWeight: 600, color: AGING_COLORS.CRITICAL.color }}>{t('dispatch.stat_critical', '악성 재고:')}</span>
              <span style={{ fontSize: '0.78rem', fontWeight: 'bold', color: AGING_COLORS.CRITICAL.color }}>
                {filteredOrders.filter(o => getAgingStatus(o.etd).type === 'CRITICAL').length}
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', width: isMobileView ? '100%' : 'auto', marginLeft: isMobileView ? 0 : 'auto' }}>
            <div style={{ position: 'relative', flex: isMobileView ? 1 : 'none' }}>
              <Search size={14} color="var(--text-muted)" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
              <input
                type="text"
                placeholder={t('dispatch.search_placeholder', '검색')}
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                style={{
                  background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-primary)',
                  padding: '6px 11px 6px 32px', borderRadius: '10px', fontSize: '0.78rem', width: isMobileView ? '100%' : '200px',
                  boxSizing: 'border-box'
                }}
              />
            </div>
            <select
              value={agingFilter}
              onChange={(e) => setAgingFilter(e.target.value)}
              style={{
                background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-primary)',
                padding: '6px 11px', borderRadius: '10px', fontSize: '0.78rem', cursor: 'pointer', flex: isMobileView ? 1 : 'none'
              }}
            >
              <option value="ALL">{t('dispatch.filter_aging_all', '전체 재고 (에이징)')}</option>
              <option value="LONG_DEAD">{t('dispatch.filter_aging_long_dead', '장기/악성 재고만 보기')}</option>
            </select>
            <select
              value={stockTypeFilter}
              onChange={(e) => setStockTypeFilter(e.target.value)}
              style={{
                background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-primary)',
                padding: '6px 11px', borderRadius: '10px', fontSize: '0.78rem', cursor: 'pointer', flex: isMobileView ? 1 : 'none'
              }}
            >
              <option value="ALL">{t('dispatch.filter_stock_type_all', '전체 상태')}</option>
              <option value="AVAILABLE">{t('menu2.type_available', '판매가능')}</option>
              <option value="RESERVED">{t('menu2.type_reserved', '예약')}</option>
              <option value="RENTAL">{t('menu2.type_rental', '임대')}</option>
              <option value="SHOWROOM">{t('menu2.type_showroom', '전시')}</option>
              <option value="PROMOTION">{t('menu2.type_promotion', '프로모션')}</option>
              <option value="DEALER_ORDER">{t('menu2.type_dealer_order', '딜러주문')}</option>
            </select>
            <select
              value={sortConfig.key ? `${sortConfig.key}_${sortConfig.direction}` : ""}
              onChange={e => {
                if (!e.target.value) {
                  setSortConfig({ key: null, direction: 'asc' });
                } else {
                  const [key, direction] = e.target.value.split('_');
                  setSortConfig({ key, direction });
                }
              }}
              style={{
                background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-primary)',
                padding: '6px 11px', borderRadius: '10px', fontSize: '0.78rem', cursor: 'pointer', outline: 'none', flex: isMobileView ? 1 : 'none'
              }}
              title={t('dispatch.sort_title', '정렬 기준')}
            >
              <option value="">{t('dispatch.sort_default', '기본 정렬')}</option>
              <option value="model_asc">{t('dispatch.sort_model_asc', '모델 ▲ (오름차순)')}</option>
              <option value="model_desc">{t('dispatch.sort_model_desc', '모델 ▼ (내림차순)')}</option>
              <option value="nc_asc">{t('dispatch.sort_nc_asc', 'NC ▲')}</option>
              <option value="nc_desc">{t('dispatch.sort_nc_desc', 'NC ▼')}</option>
              <option value="sn_asc">{t('dispatch.sort_sn_asc', 'S/N ▲')}</option>
              <option value="sn_desc">{t('dispatch.sort_sn_desc', 'S/N ▼')}</option>
              <option value="po_asc">{t('dispatch.sort_po_asc', 'P/O ▲')}</option>
              <option value="po_desc">{t('dispatch.sort_po_desc', 'P/O ▼')}</option>
              <option value="dealer_asc">{t('dispatch.sort_dealer_asc', '딜러 ▲')}</option>
              <option value="dealer_desc">{t('dispatch.sort_dealer_desc', '딜러 ▼')}</option>
              <option value="stock_type_asc">{t('dispatch.sort_status_asc', '상태 ▲')}</option>
              <option value="stock_type_desc">{t('dispatch.sort_status_desc', '상태 ▼')}</option>
              <option value="warehouse_asc">{t('dispatch.sort_location_asc', '위치 ▲ (오름차순)')}</option>
              <option value="warehouse_desc">{t('dispatch.sort_location_desc', '위치 ▼ (내림차순)')}</option>
              <option value="aging_asc">{t('dispatch.sort_aging_asc', '에이징 ▲ (일반순)')}</option>
              <option value="aging_desc">{t('dispatch.sort_aging_desc', '에이징 ▼ (장기순)')}</option>
            </select>
          </div>
        </div>
        </div>

        {isMobileView ? (
          <div className="mobile-cards-grid">
            {loading ? (
              <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>{t('common.loading', 'Loading data...')}</div>
            ) : sortedOrders.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>{t('dispatch.no_data', '조건에 맞는 입고 장비가 없습니다.')}</div>
            ) : (
              sortedOrders.map((order) => {
                const aging = getAgingStatus(order.etd);
                const stockBadge = getStockTypeBadge(getEffectiveStockType(order));
                const hasCargo = Boolean(order.serial_number && order.has_cargo_detail);
                const hasPickup = hasOrderPickupInfo(order);

                return (
                  <div key={order.id} className="mobile-order-card" onClick={() => toggleRow(order.id)} style={{ cursor: 'pointer' }}>
                    <div className="mobile-order-header">
                      <div style={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--text-primary)' }}>
                        {order.product_model ? order.product_model.model_name : 'Unknown Model'}
                      </div>
                      <div style={{ fontWeight: 700, color: 'var(--accent-cyan)', fontSize: '0.9rem' }}>
                        {order.reference_no || '-'}
                      </div>
                    </div>
                    <div className="mobile-order-meta" style={{ flexWrap: 'wrap', gap: '6px 12px' }}>
                      <span>{t('dispatch.header_nc', 'NC')}: <strong style={{ color: 'var(--text-primary)' }}>{order.nc || '-'}</strong></span>
                      <span>{t('dispatch.header_sn', 'S/N')}: <strong style={{ color: 'var(--text-primary)' }}>{order.serial_number || '-'}</strong></span>
                      <span>{t('dispatch.header_dealer', '딜러')}: <strong style={{ color: 'var(--text-primary)' }}>{order.dealer_company?.name || order.dealer?.name || '-'}</strong></span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        {t('dispatch.header_status', '상태')}: 
                        <span style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: '76px',
                          padding: '2px 0',
                          borderRadius: '12px',
                          fontSize: '10px',
                          fontWeight: 600,
                          color: stockBadge.color,
                          background: stockBadge.bg,
                          border: `1px solid ${stockBadge.border}`,
                          textAlign: 'center',
                          whiteSpace: 'nowrap',
                          boxSizing: 'border-box'
                        }}>
                          {stockBadge.label}
                        </span>
                      </span>
                      <span>{t('dispatch.header_location', '위치')}: <strong style={{ color: 'var(--text-primary)' }}>{getWarehouseDisplay(order)}</strong></span>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '12px', paddingBottom: '8px', borderBottom: '1px dashed var(--border-color)' }}>
                      <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{t('dispatch.header_aging', '에이징')}:</span>
                      <span
                        title={aging.statusText}
                        style={{
                          fontSize: '0.85rem',
                          fontWeight: 700,
                          color: aging.color
                        }}
                      >
                        {aging.days}{t('dispatch.days_suffix', '일')}
                      </span>
                    </div>

                    <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }} onClick={e => e.stopPropagation()}>
                      <button
                        onClick={() => hasCargo && openCargoModal(order.serial_number, order.product_model ? order.product_model.model_name : '')}
                        disabled={!hasCargo}
                        className="btn btn-wia-gold-hover"
                        style={{
                          flex: 1,
                          padding: '8px',
                          fontSize: '0.85rem',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px',
                          background: hasCargo ? 'rgb(10, 28, 143)' : 'transparent',
                          border: `1px solid ${hasCargo ? 'rgb(10, 28, 143)' : 'var(--border-color)'}`,
                          color: hasCargo ? '#ffffff' : 'var(--text-muted)',
                          fontWeight: hasCargo ? 600 : 400,
                          opacity: hasCargo ? 1 : 0.45,
                          cursor: hasCargo ? 'pointer' : 'not-allowed',
                          borderRadius: '8px',
                          whiteSpace: 'nowrap',
                          transition: 'all 0.2s'
                        }}
                      >
                        {t('dispatch.btn_dimension_text', 'cm/kg')}
                      </button>
                      <button
                        type="button"
                        onClick={() => hasPickup && openPickupModal(order)}
                        disabled={!hasPickup}
                        className={hasPickup ? 'btn btn-wia-gold-hover' : 'btn'}
                        title={
                          hasPickup
                            ? t('dispatch.pickup_completed_tooltip', '픽업 정보 및 창고 출고증 확인')
                            : t('dispatch.pickup_pending', '픽업 대기 중')
                        }
                        aria-label={t('dispatch.header_pickup', '픽업')}
                        style={{
                          padding: '8px 12px',
                          fontSize: '0.85rem',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '5px',
                          background: hasPickup ? 'rgb(10, 28, 143)' : 'transparent',
                          border: `1px solid ${hasPickup ? 'rgb(10, 28, 143)' : 'var(--border-color)'}`,
                          color: hasPickup ? '#ffffff' : 'var(--text-muted)',
                          fontWeight: hasPickup ? 600 : 400,
                          opacity: hasPickup ? 1 : 0.45,
                          cursor: hasPickup ? 'pointer' : 'not-allowed',
                          borderRadius: '8px',
                          transition: 'all 0.2s'
                        }}
                      >
                        <Truck size={15} />
                      </button>
                      {isAdmin && (
                        <button
                          onClick={() => handleDispatchOrder(order.id)}
                          className="btn btn-primary btn-wia-gold-hover"
                          style={{ flex: 1, padding: '8px', fontSize: '0.85rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                        >
                          <CheckCircle size={14} /> {t('dispatch.btn_dispatch', '출고 처리')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleEditClick(order)}
                        className="btn btn-outline"
                        title={t('dispatch.btn_edit', '수정')}
                        aria-label={t('dispatch.btn_edit', '수정')}
                        style={{ padding: '8px 12px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                      >
                        <EditDocumentIcon size={15} />
                      </button>
                    </div>

                    {expandedRows.has(order.id) && (
                      <div style={{ marginTop: '12px', paddingTop: '12px', borderTop: '1px dashed var(--border-color)', display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                        <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '100px' }}>{t('dispatch.detail_etd', 'ETD')}:</strong> <span>{order.etd ? new Date(order.etd).toLocaleDateString() : '-'}</span></div>
                        <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '100px' }}>{t('dispatch.detail_eta', 'ETA')}:</strong> <span>{order.eta ? new Date(order.eta).toLocaleDateString() : '-'}</span></div>
                        <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '100px' }}>{t('dispatch.detail_inbound_date', '입고일자')}:</strong> <span>{order.current_status_changed_at ? new Date(order.current_status_changed_at).toLocaleDateString() : '-'}</span></div>
                        <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '100px' }}>{t('dispatch.detail_port', '항구')}:</strong> <span>{getStandardPort(order.destination_port || order.shipment?.pod) || '-'}</span></div>
                        <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '100px' }}>{t('dispatch.detail_so', 'S/O')}:</strong> <span>{order.so_no || '-'}</span></div>
                        <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '100px' }}>{t('dispatch.detail_option', '옵션')}:</strong> <span>{order.detail_spec || '-'}</span></div>
                        <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '100px' }}>{t('dispatch.detail_buying', '구매가')}:</strong> <span>{order.price ? (!isNaN(order.price) ? `€ ${Number(order.price).toLocaleString()}` : order.price) : '-'}</span></div>
                        <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '100px' }}>{t('dispatch.detail_remark', 'REMARK')}:</strong> <span>{order.remark || '-'}</span></div>
                        {String(order.stock_type || '').trim().toUpperCase() === 'RENTAL' ? (
                          <>
                            <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '100px' }}>{t('dispatch.detail_rental_dealer', '임대 딜러')}:</strong> <span>{order.dealer_company?.name || order.dealer?.name || order.rental_dealer || '-'}</span></div>
                            <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '100px' }}>{t('dispatch.detail_rental_period', '임대 기간')}:</strong> <span>{formatRentalPeriod(order.rental_start_date, order.rental_expiry_date)}</span></div>
                          </>
                        ) : (
                          <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '100px' }}>{t('dispatch.detail_order_dealer', '주문 딜러')}:</strong> <span>{order.dealer_company?.name || order.dealer?.name || '-'}</span></div>
                        )}
                      </div>
                    )}
                  </div>
                );

              })
            )}
          </div>
        ) : (
          <div className="data-table-container full-bleed sticky-freeze-table">
            <table className="data-table">
              <thead>
                <tr>
                  <th 
                    style={{ width: '3%', textAlign: 'center', fontWeight: 'bold', cursor: 'pointer', userSelect: 'none' }}
                    onClick={() => setSortConfig({ key: null, direction: 'asc' })}
                    title={t('dispatch.sort_reset', '기본 순서로 리셋')}
                  >
                    {t('dispatch.header_no', '*')}
                  </th>
                  {renderSortHeader('model', t('dispatch.header_model', '모델'), '10%', 'center')}
                  {renderSortHeader('nc', t('dispatch.header_nc', 'NC'), '6%', 'center')}
                  {renderSortHeader('sn', t('dispatch.header_sn', 'S/N'), '10%')}
                  {renderSortHeader('po', t('dispatch.header_po', 'P/O'), '9%')}
                  {renderSortHeader('dealer', t('dispatch.header_dealer', '딜러'), '10%')}
                  {renderSortHeader('stock_type', t('dispatch.header_status', '상태'), '8%')}
                  {renderSortHeader('warehouse', t('dispatch.header_location', '위치'), '11%')}
                  {renderSortHeader('aging', t('dispatch.header_aging', '에이징'), '7%')}
                  <th style={{ width: '7%', textAlign: 'center', fontWeight: 'bold' }}>{t('dispatch.header_dimension', '화물정보')}</th>
                  <th style={{ width: '5%', textAlign: 'center', fontWeight: 'bold' }}>{t('dispatch.header_pickup', '픽업')}</th>
                  <th style={{ width: '14%', textAlign: 'center', fontWeight: 'bold' }}>{t('dispatch.header_progress', '진행')}</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={12} style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>{t('common.loading', 'Loading data...')}</td></tr>
                ) : sortedOrders.length === 0 ? (
                  <tr><td colSpan={12} style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>{t('dispatch.no_data', '조건에 맞는 입고 장비가 없습니다.')}</td></tr>
                ) : (
                  sortedOrders.map((order, index) => {
                    const aging = getAgingStatus(order.etd);
                    const stockBadge = getStockTypeBadge(getEffectiveStockType(order));
                    const hasCargo = Boolean(order.serial_number && order.has_cargo_detail);
                    const hasPickup = hasOrderPickupInfo(order);

                    return (
                      <React.Fragment key={order.id}>
                        <tr
                          onClick={() => toggleRow(order.id)}
                          style={{ cursor: 'pointer', transition: 'background-color 0.2s' }}
                          onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--bg-secondary)'}
                          onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                        >
                          {/* 1. * (NO.) */}
                          <td style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '5px', paddingTop: '5px', textAlign: 'center' }}>
                            <span style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 500 }}>{index + 1}</span>
                          </td>
                          {/* 2. 모델 */}
                          <td style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '5px', paddingTop: '5px', textAlign: 'center' }}>
                            <div style={{ fontWeight: 600, fontSize: '12px', textAlign: 'center', display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%' }}>
                              {order.product_model?.model_name || '-'}
                            </div>
                          </td>
                          {/* 3. NC */}
                          <td style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '5px', paddingTop: '5px', textAlign: 'center' }}>
                            <div style={{ fontSize: '12px', textAlign: 'center', display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%' }}>
                              {order.nc || '-'}
                            </div>
                          </td>
                          {/* 4. S/N */}
                          <td style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '5px', paddingTop: '5px', textAlign: 'center' }}>
                            <div style={{ fontSize: '12px' }}>{order.serial_number || '-'}</div>
                          </td>
                          {/* 5. P/O */}
                          <td style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '5px', paddingTop: '5px', textAlign: 'center' }}>
                            <div style={{ fontWeight: 700, color: 'var(--accent-cyan)', fontSize: '11px' }}>{order.reference_no || '-'}</div>
                          </td>
                          {/* 6. 딜러 */}
                          <td style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '5px', paddingTop: '5px', textAlign: 'center' }}>
                            <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)' }}>{order.dealer_company?.name || order.dealer?.name || '-'}</div>
                          </td>
                          {/* 7. 상태 */}
                          <td style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '5px', paddingTop: '5px', textAlign: 'center' }}>
                            <span style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              width: '80px',
                              padding: '4px 0',
                              borderRadius: '12px',
                              fontSize: '11px',
                              fontWeight: 600,
                              color: stockBadge.color,
                              background: stockBadge.bg,
                              border: `1px solid ${stockBadge.border}`,
                              textAlign: 'center',
                              whiteSpace: 'nowrap',
                              boxSizing: 'border-box'
                            }}>
                              {stockBadge.label}
                            </span>
                          </td>
                          {/* 8. 위치 */}
                          <td style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '5px', paddingTop: '5px', textAlign: 'center' }}>
                            <div style={{ fontSize: '12px', fontWeight: 600 }}>{getWarehouseDisplay(order)}</div>
                          </td>
                          {/* 9. 에이징 */}
                          <td style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '5px', paddingTop: '5px', textAlign: 'center' }}>
                            <span
                              title={aging.statusText}
                              style={{
                                fontSize: '12px',
                                fontWeight: 700,
                                color: aging.color
                              }}
                            >
                              {aging.days}{t('dispatch.days_suffix', '일')}
                            </span>
                          </td>
                          {/* 10. 화물정보 */}
                          <td onClick={e => e.stopPropagation()} style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '5px', paddingTop: '5px', textAlign: 'center' }}>
                            <button
                              onClick={() => hasCargo && openCargoModal(order.serial_number, order.product_model ? order.product_model.model_name : '')}
                              disabled={!hasCargo}
                              className="btn-wia-gold-hover"
                              style={{
                                background: hasCargo ? 'rgb(10, 28, 143)' : 'transparent',
                                border: `1px solid ${hasCargo ? 'rgb(10, 28, 143)' : 'var(--border-color)'}`,
                                color: hasCargo ? '#ffffff' : 'var(--text-muted)',
                                fontFamily: 'SUITE, sans-serif',
                                fontWeight: hasCargo ? 600 : 400,
                                opacity: hasCargo ? 1 : 0.45,
                                padding: '5px 10px', borderRadius: '6px', fontSize: '11px',
                                cursor: hasCargo ? 'pointer' : 'not-allowed',
                                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                                whiteSpace: 'nowrap',
                                transition: 'all 0.2s'
                              }}
                            >
                              {t('dispatch.btn_dimension_text', 'cm/kg')}
                            </button>
                          </td>
                          {/* 11. 픽업 */}
                          <td onClick={e => e.stopPropagation()} style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '5px', paddingTop: '5px', textAlign: 'center' }}>
                            <button
                              type="button"
                              onClick={() => hasPickup && openPickupModal(order)}
                              disabled={!hasPickup}
                              className={hasPickup ? 'btn-wia-gold-hover' : undefined}
                              title={
                                hasPickup
                                  ? t('dispatch.pickup_completed_tooltip', '픽업 정보 및 창고 출고증 확인')
                                  : t('dispatch.pickup_pending', '픽업 대기 중')
                              }
                              aria-label={t('dispatch.header_pickup', '픽업')}
                              style={{
                                background: hasPickup ? 'rgb(10, 28, 143)' : 'transparent',
                                border: `1px solid ${hasPickup ? 'rgb(10, 28, 143)' : 'var(--border-color)'}`,
                                color: hasPickup ? '#ffffff' : 'var(--text-muted)',
                                fontFamily: 'SUITE, sans-serif',
                                fontWeight: hasPickup ? 600 : 400,
                                opacity: hasPickup ? 1 : 0.45,
                                padding: '5px 10px', borderRadius: '6px', fontSize: '11px',
                                cursor: hasPickup ? 'pointer' : 'not-allowed',
                                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                                transition: 'all 0.2s'
                              }}
                            >
                              <Truck size={15} />
                            </button>
                          </td>
                          {/* 12. 진행 */}
                          <td onClick={e => e.stopPropagation()} style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '5px', paddingTop: '5px', textAlign: 'center' }}>
                            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', justifyContent: 'center' }}>
                              {isAdmin && (
                                <button
                                  onClick={() => handleDispatchOrder(order.id)}
                                  className="btn btn-primary btn-wia-gold-hover"
                                  style={{ padding: '4px 12px', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                >
                                  <CheckCircle size={13} /> {t('dispatch.btn_dispatch', '출고 처리')}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleEditClick(order)}
                                className="btn btn-outline"
                                title={t('dispatch.btn_edit', '수정')}
                                aria-label={t('dispatch.btn_edit', '수정')}
                                style={{ padding: '6px 9px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                              >
                                <EditDocumentIcon size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                        {expandedRows.has(order.id) && (
                          <tr>
                            <td colSpan={12} style={{ backgroundColor: 'var(--bg-card)', paddingTop: '14px', borderTop: '1px dashed var(--border-color)', paddingBottom: '16px', borderBottom: '1px solid var(--border-color)' }}>
                              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '32px', paddingLeft: '16px', paddingRight: '16px' }}>
                                {/* [왼쪽] */}
                                <div style={{
                                  fontSize: '12px', color: 'var(--text-secondary)', lineHeight: '1.9', textAlign: 'left',
                                  paddingLeft: '16px', borderLeft: '3px solid var(--wia-blue)',
                                  display: 'flex', flexDirection: 'column', gap: '4px'
                                }}>
                                  <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '110px' }}>{t('dispatch.detail_etd', 'ETD')}:</span> {order.etd ? new Date(order.etd).toLocaleDateString() : '-'}</div>
                                  <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '110px' }}>{t('dispatch.detail_eta', 'ETA')}:</span> {order.eta ? new Date(order.eta).toLocaleDateString() : '-'}</div>
                                  <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '110px' }}>{t('dispatch.detail_inbound_date', '입고일자')}:</span> {order.current_status_changed_at ? new Date(order.current_status_changed_at).toLocaleDateString() : '-'}</div>
                                  <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '110px' }}>{t('dispatch.detail_port', '항구')}:</span> {getStandardPort(order.destination_port || order.shipment?.pod) || '-'}</div>
                                  <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '110px' }}>{t('dispatch.detail_so', 'S/O')}:</span> {order.so_no || '-'}</div>
                                </div>
                                {/* [오른쪽] */}
                                <div style={{
                                  fontSize: '12px', color: 'var(--text-secondary)', lineHeight: '1.9', textAlign: 'left',
                                  paddingLeft: '16px', borderLeft: '3px solid var(--wia-blue)',
                                  display: 'flex', flexDirection: 'column', gap: '4px'
                                }}>
                                  <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '110px' }}>{t('dispatch.detail_option', '옵션')}:</span> {order.detail_spec || '-'}</div>
                                  <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '110px' }}>{t('dispatch.detail_buying', '구매가')}:</span> {order.price ? (!isNaN(order.price) ? `€ ${Number(order.price).toLocaleString()}` : order.price) : '-'}</div>
                                  <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '110px' }}>{t('dispatch.detail_remark', 'REMARK')}:</span> {order.remark || '-'}</div>
                                  {String(order.stock_type || '').trim().toUpperCase() === 'RENTAL' ? (
                                    <>
                                      <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '110px' }}>{t('dispatch.detail_rental_dealer', '임대 딜러')}:</span> {order.dealer_company?.name || order.dealer?.name || order.rental_dealer || '-'}</div>
                                      <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '110px' }}>{t('dispatch.detail_rental_period', '임대 기간')}:</span> {formatRentalPeriod(order.rental_start_date, order.rental_expiry_date)}</div>
                                    </>
                                  ) : (
                                    <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '110px' }}>{t('dispatch.detail_order_dealer', '주문 딜러')}:</span> {order.dealer_company?.name || order.dealer?.name || '-'}</div>
                                  )}
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 장비 정보 수정 모달 */}
      {editingOrder && (
        <div className="modal-overlay" onClick={() => setEditingOrder(null)}>
          <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: '600px', padding: 0 }}>
            <div className="modal-header" style={{ padding: '20px 24px', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>장비 정보 수정</h3>
              <button onClick={() => setEditingOrder(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}><X size={20} /></button>
            </div>
            <div className="modal-body" style={{ padding: '24px', maxHeight: '70vh', overflowY: 'auto' }}>
              <form onSubmit={handleUpdateSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px' }}>{t('menu1.edit_modal.model', '모델')}</label>
                    <select
                      value={editForm.product_model_id}
                      onChange={e => setEditForm({ ...editForm, product_model_id: e.target.value })}
                      style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }}
                    >
                      <option value="">모델 선택</option>
                      {models.map(m => (
                        <option key={m.id} value={m.id}>{m.model_name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px' }}>{t('dispatch.header_po', 'P/O')}</label>
                    <CopyableField value={editForm.reference_no}>
                      <input type="text" value={editForm.reference_no} onChange={e => setEditForm({ ...editForm, reference_no: e.target.value })} placeholder={t('dispatch.header_po', 'P/O')} style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }} />
                    </CopyableField>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px' }}>{t('dispatch.header_nc', 'NC')}</label>
                    <select
                      value={editForm.nc || ''}
                      onChange={e => setEditForm({ ...editForm, nc: e.target.value })}
                      style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }}
                    >
                      <option value="">{t('menu4.edit_modal.select_nc', '-- NC 선택 --')}</option>
                      {editForm.nc && !ncCodes.some(item => item.nc_code === editForm.nc) && (
                        <option value={editForm.nc}>{editForm.nc}</option>
                      )}
                      {ncCodes.map(nc => (
                        <option key={nc.nc_code} value={nc.nc_code}>{nc.nc_code}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px' }}>{t('menu1.header_dealer', '딜러사')}</label>
                    <select
                      value={editForm.dealer_company_id}
                      onChange={e => setEditForm({ ...editForm, dealer_company_id: e.target.value })}
                      style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }}
                    >
                      <option value="">딜러 선택</option>
                      {dealers.map(d => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px' }}>{t('menu1.edit_modal.sn', 'S/N')}</label>
                    <CopyableField value={editForm.serial_number}>
                      <input type="text" value={editForm.serial_number} onChange={e => setEditForm({ ...editForm, serial_number: e.target.value })} placeholder={t('menu1.edit_modal.sn_placeholder', 'S/N 입력')} style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }} />
                    </CopyableField>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px' }}>{t('menu1.edit_modal.so', 'S/O')}</label>
                    <CopyableField value={editForm.so_no}>
                      <input type="text" value={editForm.so_no} onChange={e => setEditForm({ ...editForm, so_no: e.target.value })} placeholder={t('menu1.edit_modal.so_placeholder', 'S/O 입력')} style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }} />
                    </CopyableField>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px' }}>구매가</label>
                    <CopyableField value={editForm.price}>
                      <input type="text" value={editForm.price} onChange={e => setEditForm({ ...editForm, price: e.target.value })} placeholder="구매가(€)" style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }} />
                    </CopyableField>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px' }}>{t('menu1.edit_modal.port', '도착항')}</label>
                    <select
                      value={editForm.destination_port || ''}
                      onChange={e => setEditForm({ ...editForm, destination_port: e.target.value })}
                      style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }}
                    >
                      <option value="">{t('menu4.edit_modal.select_port', '-- 항구 선택 --')}</option>
                      {editForm.destination_port && !portCodes.some(item => item.port_code === editForm.destination_port) && (
                        <option value={editForm.destination_port}>{editForm.destination_port}</option>
                      )}
                      {portCodes.map(port => (
                        <option key={port.port_code} value={port.port_code}>
                          {port.port_code}{port.country ? ` (${port.country})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px' }}>{t('menu1.edit_modal.detail_spec', '상세 스펙')}</label>
                  <CopyableField value={editForm.detail_spec}>
                    <input type="text" value={editForm.detail_spec} onChange={e => setEditForm({ ...editForm, detail_spec: e.target.value })} placeholder={t('menu1.edit_modal.detail_placeholder', '스펙 입력')} style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }} />
                  </CopyableField>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '16px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px' }}>{t('menu1.edit_modal.incoterms', '인코텀즈')}</label>
                    <select
                      value={editForm.incoterms || ''}
                      onChange={e => setEditForm({ ...editForm, incoterms: e.target.value })}
                      style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }}
                    >
                      <option value="">{t('menu4.edit_modal.select_incoterms', '-- Incoterms 선택 --')}</option>
                      {editForm.incoterms && !incotermCodes.some(item => item.incoterm_code === editForm.incoterms) && (
                        <option value={editForm.incoterms}>{editForm.incoterms}</option>
                      )}
                      {incotermCodes.map(term => (
                        <option key={term.incoterm_code} value={term.incoterm_code}>{term.incoterm_code}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px' }}>{t('dispatch.header_location', '위치')}</label>
                    <select
                      value={editForm.warehouse || '-'}
                      onChange={e => setEditForm({ ...editForm, warehouse: e.target.value })}
                      style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }}
                    >
                      {WAREHOUSE_OPTIONS.map(opt => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px' }}>{t('dispatch.header_status', '상태')}</label>
                    <select
                      value={editForm.stock_type || 'AVAILABLE'}
                      onChange={e => setEditForm({ ...editForm, stock_type: e.target.value })}
                      style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }}
                    >
                      <option value="AVAILABLE">{t('menu2.type_available', '판매가능')}</option>
                      <option value="RESERVED">{t('menu2.type_reserved', '예약')}</option>
                      <option value="RENTAL">{t('menu2.type_rental', '임대')}</option>
                      <option value="SHOWROOM">{t('menu2.type_showroom', '전시')}</option>
                      <option value="PROMOTION">{t('menu2.type_promotion', '프로모션')}</option>
                      <option value="DEALER_ORDER">{t('menu2.type_dealer_order', '딜러주문')}</option>
                    </select>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                      <label style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)' }}>{t('menu1.edit_modal.etd', 'ETD')}</label>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>선적정보: <strong style={{ color: editForm.etd ? 'var(--text-primary)' : 'var(--text-muted)' }}>{editForm.etd || '-'}</strong></span>
                    </div>
                    <input
                      type="date"
                      value={editForm.etd}
                      onChange={e => setEditForm({ ...editForm, etd: e.target.value })}
                      style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }}
                    />
                  </div>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                      <label style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)' }}>{t('menu1.edit_modal.eta', 'ETA')}</label>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>선적정보: <strong style={{ color: editForm.eta ? 'var(--text-primary)' : 'var(--text-muted)' }}>{editForm.eta || '-'}</strong></span>
                    </div>
                    <input
                      type="date"
                      value={editForm.eta}
                      onChange={e => setEditForm({ ...editForm, eta: e.target.value })}
                      style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }}
                    />
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px' }}>{t('menu1.edit_modal.remark', '비고')}</label>
                  <CopyableField value={editForm.remark} multiline>
                    <textarea value={editForm.remark} onChange={e => setEditForm({ ...editForm, remark: e.target.value })} placeholder={t('menu1.edit_modal.remark_placeholder', '비고 입력')} style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)', resize: 'vertical', minHeight: '80px' }} />
                  </CopyableField>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '16px' }}>
                  <button type="button" onClick={() => setEditingOrder(null)} className="btn btn-outline" style={{ padding: '6px 12px', fontSize: '0.85rem' }}>{t('menu1.edit_modal.cancel', '취소')}</button>
                  <button type="submit" className="btn btn-primary" style={{ padding: '6px 12px', fontSize: '0.85rem' }}>{t('menu1.edit_modal.save', '저장')}</button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
