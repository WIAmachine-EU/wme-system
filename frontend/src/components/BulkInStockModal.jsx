import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  X,
  Search,
  PackageCheck,
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  BellOff,
  History,
  Filter,
} from 'lucide-react';

const STATUS_LABELS = {
  CONFIRMED: { ko: '주문확정', en: 'Confirmed', bg: '#f1f5f9', color: '#475569' },
  IN_PRODUCTION: { ko: '생산 중', en: 'In Production', bg: '#fef3c7', color: '#92400e' },
  SHIPPING: { ko: '배송 중', en: 'Shipping', bg: '#dbeafe', color: '#1d4ed8' },
  ARRIVED: { ko: '항구도착', en: 'Arrived', bg: '#ede9fe', color: '#6d28d9' },
  IN_STOCK: { ko: '입고', en: 'In Stock', bg: '#dcfce7', color: '#15803d' },
};

export default function BulkInStockModal({ isOpen, onClose, onSuccess }) {
  const { i18n } = useTranslation();
  const isKo = i18n.language?.startsWith('ko');

  // Dry-Run 조회 조건
  const [etaBefore, setEtaBefore] = useState('2026-09-01');
  const [etdBefore, setEtdBefore] = useState('');
  const [orderPrefix, setOrderPrefix] = useState('ALL');
  const [onlyActiveTimeline, setOnlyActiveTimeline] = useState(true);

  // 조회 결과 및 선택 상태
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewData, setPreviewData] = useState(null);
  const [selectedIds, setSelectedIds] = useState({});
  const [viewFilter, setViewFilter] = useState('ALL'); // ALL | A | F | WARNING
  const [searchQuery, setSearchQuery] = useState('');

  // 전환 옵션
  const [markTimelineCompleted, setMarkTimelineCompleted] = useState(false);
  const [useEtaAsInboundDate, setUseEtaAsInboundDate] = useState(true);
  const [fillWarehouseFromPort, setFillWarehouseFromPort] = useState(true);
  const [reason, setReason] = useState('ETA 기준 과거 도착 주문 일괄 입고(IN_STOCK) 전환');

  // 실행 상태
  const [confirmStep, setConfirmStep] = useState(false);
  const [applying, setApplying] = useState(false);
  const [applyResult, setApplyResult] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) {
      setConfirmStep(false);
      setErrorMsg('');
    }
  }, [isOpen]);

  const rows = previewData?.orders || [];

  const visibleRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((r) => {
      if (viewFilter === 'A' && r.order_type !== 'A') return false;
      if (viewFilter === 'F' && r.order_type !== 'F') return false;
      if (viewFilter === 'WARNING' && (!r.warnings || r.warnings.length === 0)) return false;

      if (q) {
        const hay = [
          r.reference_no,
          r.serial_number,
          r.so_no,
          r.model_name,
          r.dealer_name,
          r.destination_port,
          r.warehouse,
          r.vessel,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, viewFilter, searchQuery]);

  const selectedStats = useMemo(() => {
    let total = 0;
    let aCount = 0;
    let fCount = 0;
    let warnCount = 0;
    for (const r of rows) {
      if (selectedIds[r.id]) {
        total += 1;
        if (r.order_type === 'A') aCount += 1;
        else if (r.order_type === 'F') fCount += 1;
        if (r.warnings && r.warnings.length > 0) warnCount += 1;
      }
    }
    return { total, aCount, fCount, warnCount };
  }, [rows, selectedIds]);

  const allVisibleSelected = useMemo(
    () => visibleRows.length > 0 && visibleRows.every((r) => Boolean(selectedIds[r.id])),
    [visibleRows, selectedIds]
  );

  if (!isOpen) return null;

  const handleRunPreview = async () => {
    if (!etaBefore) {
      setErrorMsg(isKo ? '기준 ETA 날짜를 선택해 주세요.' : 'Please select a cutoff ETA date.');
      return;
    }
    setLoadingPreview(true);
    setErrorMsg('');
    setApplyResult(null);
    setConfirmStep(false);

    try {
      const res = await fetch('/api/orders/bulk-in-stock/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eta_before: etaBefore,
          etd_before: etdBefore || null,
          order_prefix: orderPrefix,
          only_active_timeline: onlyActiveTimeline,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.detail || `Preview failed (HTTP ${res.status})`);
      }

      const initSel = {};
      for (const r of data.orders || []) {
        initSel[r.id] = Boolean(r.recommended_selected);
      }
      setPreviewData(data);
      setSelectedIds(initSel);
      setViewFilter('ALL');
      setSearchQuery('');
    } catch (err) {
      setErrorMsg(err.message || (isKo ? '대상 조회 중 오류가 발생했습니다.' : 'Failed to preview orders.'));
    } finally {
      setLoadingPreview(false);
    }
  };

  const toggleSelectAllVisible = (checked) => {
    setSelectedIds((prev) => {
      const next = { ...prev };
      for (const r of visibleRows) {
        next[r.id] = checked;
      }
      return next;
    });
  };

  const selectByPredicate = (predicate) => {
    const next = {};
    for (const r of rows) {
      next[r.id] = Boolean(predicate(r));
    }
    setSelectedIds(next);
  };

  const handleApply = async () => {
    const chosenIds = rows.filter((r) => selectedIds[r.id]).map((r) => r.id);
    if (chosenIds.length === 0) {
      setErrorMsg(isKo ? '전환할 주문을 1건 이상 선택해 주세요.' : 'Select at least one order.');
      setConfirmStep(false);
      return;
    }

    setApplying(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/orders/bulk-in-stock/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_ids: chosenIds,
          mark_timeline_completed: markTimelineCompleted,
          use_eta_as_inbound_date: useEtaAsInboundDate,
          fill_warehouse_from_port: fillWarehouseFromPort,
          reason: reason.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.detail || `Apply failed (HTTP ${res.status})`);
      }

      setApplyResult(data);
      setConfirmStep(false);
      // 전환 완료된 건을 현재 미리보기 목록에서 제거해 중복 실행 방지
      const appliedSet = new Set(data.updated_reference_nos || []);
      setPreviewData((prev) => {
        if (!prev) return prev;
        const remaining = (prev.orders || []).filter((o) => !appliedSet.has(o.reference_no));
        return {
          ...prev,
          orders: remaining,
          summary: {
            ...prev.summary,
            total_matched: remaining.length,
            a_order_count: remaining.filter((o) => o.order_type === 'A').length,
            f_order_count: remaining.filter((o) => o.order_type === 'F').length,
            warning_count: remaining.filter((o) => o.warnings?.length > 0).length,
          },
        };
      });
      setSelectedIds({});
      if (onSuccess) onSuccess(data);
    } catch (err) {
      setErrorMsg(err.message || (isKo ? '일괄 전환 중 오류가 발생했습니다.' : 'Bulk apply failed.'));
      setConfirmStep(false);
    } finally {
      setApplying(false);
    }
  };

  return (
    <div
      className="modal-overlay"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1300,
        background: 'rgba(15, 23, 42, 0.62)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
    >
      <div
        className="modal-content"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '1180px',
          maxHeight: '92vh',
          display: 'flex',
          flexDirection: 'column',
          background: '#ffffff',
          borderRadius: '16px',
          overflow: 'hidden',
          boxShadow: '0 24px 60px rgba(15, 23, 42, 0.35)',
          padding: 0,
          color: '#0f172a',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '18px 24px',
            borderBottom: '1px solid #e2e8f0',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: '12px',
            background: 'linear-gradient(135deg, rgba(10, 28, 143, 0.05), #ffffff)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '11px',
                background: 'rgba(10, 28, 143, 0.1)',
                color: 'var(--wia-blue, #0A1C8F)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <PackageCheck size={22} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: '#0f172a' }}>
                {isKo
                  ? '관리자 전용 · 과거 도착 주문 일괄 입고(IN_STOCK) 전환 (Dry-Run)'
                  : 'Admin Bulk IN_STOCK Transition Tool (Dry-Run Preview)'}
              </h3>
              <p style={{ margin: '4px 0 0', fontSize: '0.8rem', color: '#64748b', lineHeight: 1.45 }}>
                {isKo
                  ? '기준 ETA 이전의 미입고 주문을 먼저 미리보기·검수(A/F 구분, 이미 출고된 건 제외)한 뒤, 선택된 건만 이메일 알림 없이 안전하게 입고(IN_STOCK) 상태로 전환합니다.'
                  : 'Preview pre-stock orders before a cutoff ETA (separate A/F orders, exclude already-dispatched units), then atomically transition selected rows to IN_STOCK without sending email notifications.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: '#64748b',
              padding: '4px',
            }}
            aria-label="Close"
          >
            <X size={20} />
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: '18px 24px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {/* 안전 보장 배지 */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '8px',
              padding: '10px 14px',
              borderRadius: '10px',
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              fontSize: '0.76rem',
              color: '#334155',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontWeight: 700, color: '#047857' }}>
              <BellOff size={14} /> {isKo ? '이메일 알림 미발송 (과거 데이터 정리 전용)' : 'No Emails Sent'}
            </span>
            <span style={{ color: '#cbd5e1' }}>|</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontWeight: 700, color: '#1d4ed8' }}>
              <ShieldCheck size={14} /> {isKo ? '이미 출고(SOLD/DISPATCHED)·입고(IN_STOCK) 건 자동 제외 & 역행 차단' : 'Auto-excludes SOLD/DISPATCHED/IN_STOCK'}
            </span>
            <span style={{ color: '#cbd5e1' }}>|</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontWeight: 700, color: '#475569' }}>
              <History size={14} /> {isKo ? 'OrderStatusHistory 이력 자동 기록' : 'Recorded in OrderStatusHistory'}
            </span>
          </div>

          {/* 1단계: 조회 조건 */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: '12px',
              alignItems: 'end',
              padding: '14px 16px',
              borderRadius: '12px',
              border: '1px solid #e2e8f0',
              background: '#ffffff',
            }}
          >
            <div>
              <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 700, color: '#334155', marginBottom: '5px' }}>
                {isKo ? '기준 ETA (해당 날짜 이전 <) *' : 'Cutoff ETA (Strictly Before <) *'}
              </label>
              <input
                type="date"
                value={etaBefore}
                onChange={(e) => setEtaBefore(e.target.value)}
                style={{
                  width: '100%',
                  height: '36px',
                  padding: '6px 10px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  fontSize: '0.82rem',
                }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 700, color: '#334155', marginBottom: '5px' }}>
                {isKo ? '(선택) 기준 ETD 이전 (<)' : '(Optional) Cutoff ETD (<)'}
              </label>
              <input
                type="date"
                value={etdBefore}
                onChange={(e) => setEtdBefore(e.target.value)}
                style={{
                  width: '100%',
                  height: '36px',
                  padding: '6px 10px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  fontSize: '0.82rem',
                }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 700, color: '#334155', marginBottom: '5px' }}>
                {isKo ? '주문 구분 (A / F)' : 'Order Type (A / F)'}
              </label>
              <select
                value={orderPrefix}
                onChange={(e) => setOrderPrefix(e.target.value)}
                style={{
                  width: '100%',
                  height: '36px',
                  padding: '6px 10px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  fontSize: '0.82rem',
                  background: '#ffffff',
                }}
              >
                <option value="ALL">{isKo ? '전체 (A번호 + F번호)' : 'All (A + F Orders)'}</option>
                <option value="F">{isKo ? 'F번호만 (법인 재고)' : 'F-Orders Only (Corporate Stock)'}</option>
                <option value="A">{isKo ? 'A번호만 (딜러 주문)' : 'A-Orders Only (Dealer Orders)'}</option>
              </select>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.75rem', color: '#475569', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={onlyActiveTimeline}
                  onChange={(e) => setOnlyActiveTimeline(e.target.checked)}
                />
                <span>{isKo ? '타임라인 활성 건만 조회' : 'Active timeline only'}</span>
              </label>
              <button
                type="button"
                onClick={handleRunPreview}
                disabled={loadingPreview}
                className="btn btn-primary"
                style={{
                  height: '36px',
                  padding: '0 16px',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                }}
              >
                <Filter size={14} />
                <span>
                  {loadingPreview
                    ? isKo ? '조회 중...' : 'Scanning...'
                    : isKo ? '대상 조회 (Dry-Run 미리보기)' : 'Run Dry-Run Preview'}
                </span>
              </button>
            </div>
          </div>

          {/* 오류 / 성공 알림 */}
          {errorMsg && (
            <div
              style={{
                padding: '12px 14px',
                borderRadius: '10px',
                background: '#fff1f2',
                border: '1px solid #fecdd3',
                color: '#9f1239',
                fontSize: '0.8rem',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <AlertTriangle size={16} />
              <span>{errorMsg}</span>
            </div>
          )}

          {applyResult && (
            <div
              style={{
                padding: '12px 16px',
                borderRadius: '10px',
                background: '#ecfdf5',
                border: '1px solid #a7f3d0',
                color: '#065f46',
                fontSize: '0.82rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800 }}>
                <CheckCircle2 size={16} />
                <span>
                  {isKo
                    ? `일괄 입고(IN_STOCK) 전환 완료: ${applyResult.updated_count}건 반영 (건너뜀 ${applyResult.skipped_count}건, 이메일 미발송)`
                    : `Bulk IN_STOCK complete: ${applyResult.updated_count} updated (${applyResult.skipped_count} skipped, no emails sent)`}
                </span>
              </div>
              {applyResult.skipped_orders?.length > 0 && (
                <div style={{ marginTop: '6px', fontSize: '0.75rem', color: '#92400e' }}>
                  {applyResult.skipped_orders.map((s) => `${s.reference_no || `#${s.id}`}: ${s.reason}`).join(' / ')}
                </div>
              )}
            </div>
          )}

          {/* 2단계: Dry-Run 결과 및 체크박스 선택 */}
          {previewData && (
            <>
              {/* 요약 KPI 카드 */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() => setViewFilter('ALL')}
                  style={{
                    padding: '10px 12px',
                    borderRadius: '10px',
                    border: viewFilter === 'ALL' ? '2px solid #0f172a' : '1px solid #e2e8f0',
                    background: '#ffffff',
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 600 }}>
                    {isKo ? '전환 대상 합계' : 'Total Matched'}
                  </div>
                  <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#0f172a', marginTop: '2px' }}>
                    {previewData.summary.total_matched}{isKo ? '건' : ''}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setViewFilter('A')}
                  style={{
                    padding: '10px 12px',
                    borderRadius: '10px',
                    border: viewFilter === 'A' ? '2px solid #0369a1' : '1px solid #bae6fd',
                    background: '#f0f9ff',
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontSize: '0.7rem', color: '#0369a1', fontWeight: 600 }}>
                    {isKo ? 'A번호 (딜러 주문)' : 'A-Orders (Dealer)'}
                  </div>
                  <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#0c4a6e', marginTop: '2px' }}>
                    {previewData.summary.a_order_count}{isKo ? '건' : ''}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setViewFilter('F')}
                  style={{
                    padding: '10px 12px',
                    borderRadius: '10px',
                    border: viewFilter === 'F' ? '2px solid #6b21a8' : '1px solid #e9d5ff',
                    background: '#faf5ff',
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontSize: '0.7rem', color: '#6b21a8', fontWeight: 600 }}>
                    {isKo ? 'F번호 (법인 재고)' : 'F-Orders (Stock)'}
                  </div>
                  <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#581c87', marginTop: '2px' }}>
                    {previewData.summary.f_order_count}{isKo ? '건' : ''}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setViewFilter('WARNING')}
                  style={{
                    padding: '10px 12px',
                    borderRadius: '10px',
                    border: viewFilter === 'WARNING' ? '2px solid #b45309' : '1px solid #fde68a',
                    background: '#fffbeb',
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontSize: '0.7rem', color: '#92400e', fontWeight: 600 }}>
                    {isKo ? '주의 확인 필요' : 'With Warnings'}
                  </div>
                  <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#92400e', marginTop: '2px' }}>
                    {previewData.summary.warning_count}{isKo ? '건' : ''}
                  </div>
                </button>

                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: '10px',
                    border: '1px solid #e2e8f0',
                    background: '#f8fafc',
                  }}
                >
                  <div style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 600 }}>
                    {isKo ? '자동 제외 (기출고/기입고)' : 'Auto-Excluded'}
                  </div>
                  <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginTop: '5px' }}>
                    {isKo
                      ? `출고·판매 ${previewData.summary.excluded_already_sold_or_dispatched} / 입고 ${previewData.summary.excluded_already_in_stock}`
                      : `Sold ${previewData.summary.excluded_already_sold_or_dispatched} / Stock ${previewData.summary.excluded_already_in_stock}`}
                  </div>
                </div>
              </div>

              {/* 검색 & 빠른 선택 툴바 */}
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <div style={{ position: 'relative', flex: '1 1 220px', maxWidth: '300px' }}>
                  <Search size={14} color="#94a3b8" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={isKo ? 'P/O, S/N, 모델, 딜러, 항구 검색...' : 'Search P/O, S/N, Model, Dealer...'}
                    style={{
                      width: '100%',
                      height: '32px',
                      padding: '4px 10px 4px 30px',
                      borderRadius: '8px',
                      border: '1px solid #cbd5e1',
                      fontSize: '0.78rem',
                    }}
                  />
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  <button
                    type="button"
                    onClick={() => toggleSelectAllVisible(true)}
                    className="btn btn-outline"
                    style={{ padding: '4px 10px', fontSize: '0.74rem' }}
                  >
                    {isKo ? '표시 전체 선택' : 'Select Visible'}
                  </button>
                  <button
                    type="button"
                    onClick={() => selectByPredicate((r) => r.order_type === 'F')}
                    className="btn btn-outline"
                    style={{ padding: '4px 10px', fontSize: '0.74rem' }}
                  >
                    {isKo ? 'F번호만 선택' : 'F-Orders Only'}
                  </button>
                  <button
                    type="button"
                    onClick={() => selectByPredicate((r) => r.order_type === 'A' && !r.pickup_date)}
                    className="btn btn-outline"
                    style={{ padding: '4px 10px', fontSize: '0.74rem' }}
                  >
                    {isKo ? 'A번호만 선택' : 'A-Orders Only'}
                  </button>
                  <button
                    type="button"
                    onClick={() => selectByPredicate((r) => !r.warnings || r.warnings.length === 0)}
                    className="btn btn-outline"
                    style={{ padding: '4px 10px', fontSize: '0.74rem' }}
                  >
                    {isKo ? '주의 항목 제외' : 'Exclude Warnings'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedIds({})}
                    className="btn btn-outline"
                    style={{ padding: '4px 10px', fontSize: '0.74rem' }}
                  >
                    {isKo ? '전체 해제' : 'Clear'}
                  </button>
                </div>
              </div>

              {/* 대상 테이블 */}
              <div
                style={{
                  border: '1px solid #e2e8f0',
                  borderRadius: '10px',
                  overflow: 'auto',
                  maxHeight: '300px',
                }}
              >
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.76rem' }}>
                  <thead style={{ position: 'sticky', top: 0, background: '#f8fafc', zIndex: 1 }}>
                    <tr style={{ borderBottom: '1px solid #e2e8f0', color: '#475569' }}>
                      <th style={{ padding: '8px', width: '36px', textAlign: 'center' }}>
                        <input
                          type="checkbox"
                          checked={allVisibleSelected}
                          onChange={(e) => toggleSelectAllVisible(e.target.checked)}
                        />
                      </th>
                      <th style={{ padding: '8px', textAlign: 'left' }}>P/O</th>
                      <th style={{ padding: '8px', textAlign: 'left' }}>{isKo ? '모델 / S/N' : 'Model / S/N'}</th>
                      <th style={{ padding: '8px', textAlign: 'left' }}>{isKo ? '딜러사' : 'Dealer'}</th>
                      <th style={{ padding: '8px', textAlign: 'center' }}>{isKo ? '현재 상태' : 'Status'}</th>
                      <th style={{ padding: '8px', textAlign: 'center' }}>ETD / ETA</th>
                      <th style={{ padding: '8px', textAlign: 'left' }}>{isKo ? '항구 / 창고' : 'Port / Warehouse'}</th>
                      <th style={{ padding: '8px', textAlign: 'left' }}>{isKo ? '주의 확인' : 'Warnings'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.length === 0 ? (
                      <tr>
                        <td colSpan={8} style={{ padding: '28px', textAlign: 'center', color: '#94a3b8' }}>
                          {isKo ? '조건에 해당하는 미입고 주문이 없습니다.' : 'No eligible orders match the criteria.'}
                        </td>
                      </tr>
                    ) : (
                      visibleRows.map((row) => {
                        const checked = Boolean(selectedIds[row.id]);
                        const st = STATUS_LABELS[row.current_status] || {
                          ko: row.current_status,
                          en: row.current_status,
                          bg: '#f1f5f9',
                          color: '#475569',
                        };
                        return (
                          <tr
                            key={row.id}
                            onClick={() => setSelectedIds((p) => ({ ...p, [row.id]: !p[row.id] }))}
                            style={{
                              borderBottom: '1px solid #f1f5f9',
                              cursor: 'pointer',
                              background: checked ? '#f8fbff' : '#ffffff',
                            }}
                          >
                            <td style={{ padding: '8px', textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setSelectedIds((p) => ({ ...p, [row.id]: e.target.checked }))
                                }
                              />
                            </td>
                            <td style={{ padding: '8px', whiteSpace: 'nowrap' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                                <span style={{ fontWeight: 700, fontFamily: 'monospace' }}>{row.reference_no}</span>
                                <span
                                  style={{
                                    padding: '1px 5px',
                                    borderRadius: '4px',
                                    fontSize: '0.65rem',
                                    fontWeight: 700,
                                    background: row.order_type === 'F' ? '#f3e8ff' : '#e0f2fe',
                                    color: row.order_type === 'F' ? '#6b21a8' : '#075985',
                                  }}
                                >
                                  {row.order_type}
                                </span>
                              </div>
                            </td>
                            <td style={{ padding: '8px' }}>
                              <div style={{ fontWeight: 600 }}>{row.model_name}</div>
                              <div style={{ fontSize: '0.7rem', color: '#64748b' }}>{row.serial_number || '-'}</div>
                            </td>
                            <td style={{ padding: '8px' }}>{row.dealer_name}</td>
                            <td style={{ padding: '8px', textAlign: 'center' }}>
                              <span
                                style={{
                                  display: 'inline-block',
                                  padding: '2px 7px',
                                  borderRadius: '6px',
                                  fontSize: '0.68rem',
                                  fontWeight: 700,
                                  background: st.bg,
                                  color: st.color,
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {isKo ? st.ko : st.en}
                              </span>
                            </td>
                            <td style={{ padding: '8px', textAlign: 'center', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
                              <div>{row.etd || '-'}</div>
                              <div style={{ fontWeight: 700, color: 'var(--wia-blue, #0A1C8F)' }}>
                                {row.eta}
                                {row.eta_source === 'shipment' && (
                                  <span style={{ fontSize: '0.62rem', color: '#64748b', marginLeft: '3px' }}>(BL)</span>
                                )}
                              </div>
                            </td>
                            <td style={{ padding: '8px' }}>
                              <div>{row.destination_port || '-'}</div>
                              <div style={{ fontSize: '0.7rem', color: row.warehouse ? '#047857' : '#94a3b8' }}>
                                {row.warehouse || (isKo ? '- (미지정)' : '- (Unassigned)')}
                              </div>
                            </td>
                            <td style={{ padding: '8px', maxWidth: '280px' }}>
                              {row.warnings && row.warnings.length > 0 ? (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                                  {row.warnings.map((w, idx) => (
                                    <span
                                      key={idx}
                                      style={{
                                        display: 'inline-block',
                                        padding: '2px 6px',
                                        borderRadius: '5px',
                                        background: w.includes('출고일') ? '#ffe4e6' : '#fef3c7',
                                        color: w.includes('출고일') ? '#9f1239' : '#92400e',
                                        fontSize: '0.67rem',
                                        lineHeight: 1.35,
                                      }}
                                    >
                                      ⚠ {w}
                                    </span>
                                  ))}
                                </div>
                              ) : (
                                <span style={{ color: '#059669', fontSize: '0.7rem', fontWeight: 600 }}>
                                  ✓ {isKo ? '정상' : 'Clean'}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* 3단계: 안전 전환 옵션 */}
              <div
                style={{
                  padding: '14px 16px',
                  borderRadius: '12px',
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#0f172a' }}>
                  {isKo ? '전환 세부 옵션' : 'Transition Options'}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '7px', fontSize: '0.78rem', color: '#334155' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={useEtaAsInboundDate}
                      onChange={(e) => setUseEtaAsInboundDate(e.target.checked)}
                    />
                    <span>
                      <strong>{isKo ? '입고일자 = 각 주문의 ETA 날짜로 반영' : 'Set Inbound Date = Order ETA'}</strong>{' '}
                      <span style={{ color: '#64748b' }}>
                        {isKo
                          ? '([WIA 창고] 입고일자에 오늘 날짜 대신 ETA 기록)'
                          : '(Records ETA instead of today as inbound date)'}
                      </span>
                    </span>
                  </label>

                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={markTimelineCompleted}
                      onChange={(e) => setMarkTimelineCompleted(e.target.checked)}
                    />
                    <span>
                      <strong>{isKo ? '타임라인 완료(is_timeline_completed) 동시 처리' : 'Also mark timeline completed'}</strong>{' '}
                      <span style={{ color: '#64748b' }}>
                        {isKo
                          ? '(체크 시 [주문 배송 타임라인] 목록에서 즉시 정리됨 · 미체크 시 "입고" 단계로 유지)'
                          : '(Hides orders from active Timeline immediately when checked)'}
                      </span>
                    </span>
                  </label>

                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={fillWarehouseFromPort}
                      onChange={(e) => setFillWarehouseFromPort(e.target.checked)}
                    />
                    <span>
                      <strong>
                        {isKo
                          ? "창고 위치 공란 시 도착항 기준 자동 매핑 (Hamburg / Istanbul / Rotterdam만 적용, 그 외 항구는 '-')"
                          : "Auto-map blank warehouse from Port (Hamburg / Istanbul / Rotterdam only; others '-')"}
                      </strong>
                    </span>
                  </label>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>
                    {isKo ? '상태 변경 이력 사유 (OrderStatusHistory 기록용)' : 'Audit History Reason'}
                  </label>
                  <input
                    type="text"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    style={{
                      width: '100%',
                      height: '34px',
                      padding: '4px 10px',
                      borderRadius: '8px',
                      border: '1px solid #cbd5e1',
                      fontSize: '0.78rem',
                      background: '#ffffff',
                    }}
                  />
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer / Confirm Bar */}
        <div
          style={{
            padding: '14px 24px',
            borderTop: '1px solid #e2e8f0',
            background: '#0f172a',
            color: '#ffffff',
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          <div style={{ fontSize: '0.8rem' }}>
            {previewData ? (
              <>
                {isKo ? '선택됨:' : 'Selected:'}{' '}
                <strong style={{ color: '#34d399', fontSize: '0.96rem' }}>
                  {selectedStats.total}{isKo ? '건' : ''}
                </strong>{' '}
                <span style={{ color: '#cbd5e1' }}>
                  (A: {selectedStats.aCount} / F: {selectedStats.fCount}
                  {selectedStats.warnCount > 0
                    ? isKo
                      ? ` · 주의 ${selectedStats.warnCount}건 포함`
                      : ` · ${selectedStats.warnCount} warnings`
                    : ''}
                  )
                </span>
              </>
            ) : (
              <span style={{ color: '#94a3b8' }}>
                {isKo ? '먼저 [대상 조회 (Dry-Run 미리보기)]를 실행해 주세요.' : 'Run Dry-Run Preview first.'}
              </span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {confirmStep ? (
              <>
                <span style={{ fontSize: '0.76rem', color: '#fde68a', fontWeight: 600 }}>
                  {isKo
                    ? `${selectedStats.total}건을 알림 없이 입고(IN_STOCK) 전환할까요?`
                    : `Confirm transitioning ${selectedStats.total} order(s) to IN_STOCK?`}
                </span>
                <button
                  type="button"
                  onClick={() => setConfirmStep(false)}
                  disabled={applying}
                  className="btn btn-outline"
                  style={{ padding: '7px 12px', fontSize: '0.78rem', color: '#e2e8f0', borderColor: '#475569' }}
                >
                  {isKo ? '취소' : 'Cancel'}
                </button>
                <button
                  type="button"
                  onClick={handleApply}
                  disabled={applying}
                  className="btn"
                  style={{
                    padding: '7px 16px',
                    fontSize: '0.8rem',
                    fontWeight: 800,
                    background: '#10b981',
                    color: '#022c22',
                    borderRadius: '8px',
                    border: 'none',
                    cursor: applying ? 'not-allowed' : 'pointer',
                  }}
                >
                  {applying
                    ? isKo ? '전환 실행 중...' : 'Applying...'
                    : isKo ? '확인 및 일괄 전환 실행' : 'Confirm & Apply'}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="btn btn-outline"
                  style={{ padding: '7px 14px', fontSize: '0.78rem', color: '#e2e8f0', borderColor: '#475569' }}
                >
                  {isKo ? '닫기' : 'Close'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmStep(true)}
                  disabled={!previewData || selectedStats.total === 0 || applying}
                  className="btn"
                  style={{
                    padding: '8px 18px',
                    fontSize: '0.82rem',
                    fontWeight: 800,
                    background: !previewData || selectedStats.total === 0 ? '#475569' : '#10b981',
                    color: !previewData || selectedStats.total === 0 ? '#cbd5e1' : '#022c22',
                    borderRadius: '8px',
                    border: 'none',
                    cursor: !previewData || selectedStats.total === 0 ? 'not-allowed' : 'pointer',
                  }}
                >
                  {isKo
                    ? `선택 ${selectedStats.total}건 일괄 입고(IN_STOCK) 전환`
                    : `Transition ${selectedStats.total} Order(s) to IN_STOCK`}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
