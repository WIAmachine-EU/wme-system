import React, { useState, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { X, ArrowRightCircle, CheckCircle2, Package, Factory } from 'lucide-react';

export default function ConvertToOrderModal({
  isOpen,
  onClose,
  inquiry,
  portCodes = [],
  incotermCodes = [],
  onConverted,
  onJumpToOrders,
}) {
  const { i18n } = useTranslation();
  const isKo = i18n.language?.startsWith('ko');

  const [mode, setMode] = useState('NEW_A_ORDER');
  const [basePo, setBasePo] = useState('');
  const [newOrderRows, setNewOrderRows] = useState([]);
  const [dealerOrderNo, setDealerOrderNo] = useState('');
  const [commonPort, setCommonPort] = useState('Hamburg');
  const [commonIncoterms, setCommonIncoterms] = useState('FCA');
  const [remark, setRemark] = useState('');

  const [fStockList, setFStockList] = useState([]);
  const [sameModelOnly, setSameModelOnly] = useState(true);
  const [selectedOrderIds, setSelectedOrderIds] = useState([]);
  const [loadingStock, setLoadingStock] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [convertedResult, setConvertedResult] = useState(null);

  const qty = Math.max(1, Number(inquiry?.qty) || 1);

  const buildDefaultBasePo = (inq) => {
    const ym = String(inq?.expected_order_yymm || inq?.inquiry_yymm || '').replace(/\D/g, '');
    const yy = ym.length === 4 ? ym.slice(0, 2) : String(new Date().getFullYear()).slice(2);
    const mm = ym.length === 4 ? ym.slice(2, 4) : String(new Date().getMonth() + 1).padStart(2, '0');
    return `A${yy}-${mm}-01`;
  };

  const generateSequentialRows = (seedPo, count, port, incoterm) => {
    const trimmed = String(seedPo || '').trim().toUpperCase();
    const match = trimmed.match(/^(.*?)(\d+)$/);
    return Array.from({ length: count }, (_, idx) => {
      let refNo = trimmed;
      if (count > 1) {
        if (match) {
          const prefix = match[1];
          const width = Math.max(2, match[2].length);
          const startNum = parseInt(match[2], 10);
          refNo = `${prefix}${String(startNum + idx).padStart(width, '0')}`;
        } else if (trimmed) {
          refNo = `${trimmed}-${String(idx + 1).padStart(2, '0')}`;
        }
      }
      return {
        reference_no: refNo,
        serial_number: '',
        destination_port: port,
        incoterms: incoterm,
        packing_date: '',
      };
    });
  };

  useEffect(() => {
    if (!isOpen || !inquiry) return;
    setErrorMsg('');
    setConvertedResult(null);
    const initialMode = inquiry.hq_order_required === false ? 'EXISTING_F_STOCK' : 'NEW_A_ORDER';
    setMode(initialMode);
    const defaultPo = buildDefaultBasePo(inquiry);
    setBasePo(defaultPo);
    setCommonPort('Hamburg');
    setCommonIncoterms('FCA');
    setDealerOrderNo('');
    setRemark('');
    setSelectedOrderIds([]);
    setSameModelOnly(true);
    setNewOrderRows(generateSequentialRows(defaultPo, Math.max(1, Number(inquiry.qty) || 1), 'Hamburg', 'FCA'));
  }, [isOpen, inquiry]);

  useEffect(() => {
    if (!isOpen || !inquiry || mode !== 'EXISTING_F_STOCK') return;
    let cancelled = false;
    setLoadingStock(true);
    const params = new URLSearchParams();
    if (sameModelOnly && inquiry.product_model_id) {
      params.set('product_model_id', String(inquiry.product_model_id));
    }
    if (inquiry.dealer_company_id) {
      params.set('dealer_company_id', String(inquiry.dealer_company_id));
    }
    fetch(`/api/v1/inquiries/eligible-f-stock?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : []))
      .then((list) => {
        if (!cancelled) setFStockList(Array.isArray(list) ? list : []);
      })
      .catch(() => {
        if (!cancelled) setFStockList([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingStock(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, inquiry, mode, sameModelOnly]);

  const portOptions = useMemo(() => {
    if (portCodes && portCodes.length > 0) return portCodes.map((p) => p.port_code);
    return ['Hamburg', 'Istanbul', 'Rotterdam', 'Trieste', 'Ambarli', 'Le Havre', 'Barcelona', 'Oslo'];
  }, [portCodes]);

  const incotermOptions = useMemo(() => {
    if (incotermCodes && incotermCodes.length > 0) return incotermCodes.map((c) => c.incoterm_code);
    return ['FCA', 'CIF', 'DAP', 'FOB', 'EXW'];
  }, [incotermCodes]);

  if (!isOpen || !inquiry) return null;

  const handleApplyBatchPo = () => {
    setNewOrderRows(generateSequentialRows(basePo, qty, commonPort, commonIncoterms));
  };

  const toggleSelectFStock = (orderId) => {
    setSelectedOrderIds((prev) => {
      if (prev.includes(orderId)) return prev.filter((id) => id !== orderId);
      if (prev.length >= qty) {
        if (qty === 1) return [orderId];
        return prev;
      }
      return [...prev, orderId];
    });
  };

  const handleConvert = async () => {
    setErrorMsg('');
    const body = {
      conversion_mode: mode,
      destination_port: commonPort,
      incoterms: commonIncoterms,
      dealer_order_no: dealerOrderNo.trim() || null,
      remark: remark.trim() || null,
    };

    if (mode === 'NEW_A_ORDER') {
      const cleaned = newOrderRows.map((r) => ({
        reference_no: String(r.reference_no || '').trim().toUpperCase(),
        serial_number: String(r.serial_number || '').trim() || null,
        destination_port: r.destination_port || commonPort,
        incoterms: r.incoterms || commonIncoterms,
        packing_date: String(r.packing_date || '').trim() || null,
      }));
      if (cleaned.some((r) => !r.reference_no)) {
        setErrorMsg(isKo ? '모든 장비의 신규 P/O 번호를 입력해 주세요.' : 'Please enter a P/O number for every unit.');
        return;
      }
      body.new_orders = cleaned;
    } else {
      if (selectedOrderIds.length !== qty) {
        setErrorMsg(
          isKo
            ? `인콰이어리 수량(${qty}대)에 맞춰 법인 재고 장비를 ${qty}대 선택해 주세요.`
            : `Please select exactly ${qty} stock unit(s) matching the inquiry quantity.`
        );
        return;
      }
      body.existing_order_ids = selectedOrderIds;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/v1/inquiries/${inquiry.id}/convert-to-order`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || (isKo ? '발주 전환에 실패했습니다.' : 'Failed to convert inquiry to order.'));
      }
      setConvertedResult(data);
      if (onConverted) onConverted(data);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1150,
        backgroundColor: 'rgba(15, 23, 42, 0.62)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '840px',
          maxHeight: '88vh',
          background: 'var(--bg-card)',
          borderRadius: '16px',
          border: '1px solid var(--border-color)',
          boxShadow: '0 24px 48px rgba(15, 23, 42, 0.3)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '16px 22px',
            borderBottom: '1px solid var(--border-color)',
            background: 'var(--bg-secondary)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              {isKo ? `확정 발주 전환 (${inquiry.inquiry_no})` : `Convert Inquiry to Order (${inquiry.inquiry_no})`}
            </h3>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '3px' }}>
              <strong>{inquiry.dealer_company?.name}</strong> · <strong>{inquiry.product_model?.model_name}</strong> ·{' '}
              <strong>{qty}{isKo ? '대' : ' unit(s)'}</strong> · €{Number(inquiry.total_price || 0).toLocaleString()}
            </div>
          </div>
          <button type="button" onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}>
            <X size={20} />
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: '20px 22px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {convertedResult ? (
            <div style={{ padding: '24px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '14px' }}>
              <CheckCircle2 size={46} color="#059669" />
              <div style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                {isKo ? '발주(Order) 원자적 전환이 완료되었습니다!' : 'Successfully converted to confirmed Order(s)!'}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'center' }}>
                {(convertedResult.orders || []).map((o) => (
                  <span
                    key={o.id}
                    style={{
                      padding: '5px 12px',
                      borderRadius: '999px',
                      background: 'rgba(10, 28, 143, 0.1)',
                      color: '#0A1C8F',
                      fontWeight: 700,
                      fontSize: '0.86rem',
                    }}
                  >
                    P/O: {o.reference_no}
                  </span>
                ))}
              </div>
              <div style={{ display: 'flex', gap: '10px', marginTop: '8px' }}>
                <button type="button" className="btn btn-outline" onClick={onClose}>
                  {isKo ? '닫기' : 'Close'}
                </button>
                {onJumpToOrders && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      onClose();
                      onJumpToOrders();
                    }}
                    style={{ background: '#0A1C8F', borderColor: '#0A1C8F', color: '#fff', fontWeight: 700 }}
                  >
                    {isKo ? '주문/배송현황에서 확인하기' : 'View in Orders & Delivery'}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              {errorMsg && (
                <div style={{ padding: '10px 14px', borderRadius: '8px', background: 'rgba(239, 68, 68, 0.12)', color: '#DC2626', fontSize: '0.84rem', fontWeight: 600 }}>
                  {errorMsg}
                </div>
              )}

              {/* Branch Selector */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <button
                  type="button"
                  onClick={() => setMode('NEW_A_ORDER')}
                  style={{
                    padding: '12px 14px',
                    borderRadius: '12px',
                    border: mode === 'NEW_A_ORDER' ? '2px solid #0A1C8F' : '1px solid var(--border-color)',
                    background: mode === 'NEW_A_ORDER' ? 'rgba(10, 28, 143, 0.07)' : 'var(--bg-secondary)',
                    cursor: 'pointer',
                    textAlign: 'left',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                  }}
                >
                  <Factory size={20} color="#0A1C8F" />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-primary)' }}>
                      {isKo ? '분기 A: 본사 신규 발주 (A주문)' : 'Branch A: New HQ Order (A-Order)'}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      {isKo ? `신규 P/O ${qty}건 분할 생성 (CONFIRMED)` : `Create ${qty} new Order record(s)`}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setMode('EXISTING_F_STOCK')}
                  style={{
                    padding: '12px 14px',
                    borderRadius: '12px',
                    border: mode === 'EXISTING_F_STOCK' ? '2px solid #059669' : '1px solid var(--border-color)',
                    background: mode === 'EXISTING_F_STOCK' ? 'rgba(5, 150, 105, 0.08)' : 'var(--bg-secondary)',
                    cursor: 'pointer',
                    textAlign: 'left',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                  }}
                >
                  <Package size={20} color="#059669" />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-primary)' }}>
                      {isKo ? '분기 B: 유럽 법인재고/프로모션 (F주문)' : 'Branch B: Local F-Stock / Promotion'}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      {isKo ? '기존 F번호 가용재고에 딜러 배정' : 'Assign existing F-stock order(s)'}
                    </div>
                  </div>
                </button>
              </div>

              {mode === 'NEW_A_ORDER' ? (
                <div style={{ padding: '14px', borderRadius: '12px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'flex-end', marginBottom: '12px' }}>
                    <div style={{ flex: '1 1 160px' }}>
                      <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 600, marginBottom: '4px', color: 'var(--text-secondary)' }}>
                        {isKo ? '시작 P/O 번호' : 'Starting P/O No.'}
                      </label>
                      <input
                        type="text"
                        value={basePo}
                        onChange={(e) => setBasePo(e.target.value)}
                        placeholder="A26-07-01"
                        style={{ width: '100%', padding: '7px 10px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-primary)', color: 'var(--text-primary)' }}
                      />
                    </div>
                    <div style={{ flex: '1 1 130px' }}>
                      <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 600, marginBottom: '4px', color: 'var(--text-secondary)' }}>
                        {isKo ? '기본 도착항' : 'Default POD'}
                      </label>
                      <select
                        value={commonPort}
                        onChange={(e) => setCommonPort(e.target.value)}
                        style={{ width: '100%', padding: '7px 10px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-primary)', color: 'var(--text-primary)' }}
                      >
                        {portOptions.map((p) => (
                          <option key={p} value={p}>{p}</option>
                        ))}
                      </select>
                    </div>
                    <div style={{ flex: '0 0 110px' }}>
                      <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 600, marginBottom: '4px', color: 'var(--text-secondary)' }}>
                        Incoterms
                      </label>
                      <select
                        value={commonIncoterms}
                        onChange={(e) => setCommonIncoterms(e.target.value)}
                        style={{ width: '100%', padding: '7px 10px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-primary)', color: 'var(--text-primary)' }}
                      >
                        {incotermOptions.map((ic) => (
                          <option key={ic} value={ic}>{ic}</option>
                        ))}
                      </select>
                    </div>
                    <button type="button" className="btn btn-outline" onClick={handleApplyBatchPo} style={{ padding: '7px 12px', fontSize: '0.8rem' }}>
                      {isKo ? '일괄 번호/항구 적용' : 'Apply to All'}
                    </button>
                  </div>

                  <div style={{ overflowX: 'auto' }}>
                    <table className="data-table" style={{ width: '100%', fontSize: '0.82rem' }}>
                      <thead>
                        <tr>
                          <th style={{ width: '44px' }}>#</th>
                          <th>{isKo ? '신규 P/O 번호 *' : 'New P/O No. *'}</th>
                          <th>S/N ({isKo ? '선택' : 'Optional'})</th>
                          <th>{isKo ? '도착항' : 'Port'}</th>
                          <th>Incoterms</th>
                        </tr>
                      </thead>
                      <tbody>
                        {newOrderRows.map((row, idx) => (
                          <tr key={idx}>
                            <td>{idx + 1}</td>
                            <td>
                              <input
                                type="text"
                                value={row.reference_no}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setNewOrderRows((prev) => prev.map((r, i) => (i === idx ? { ...r, reference_no: val } : r)));
                                }}
                                style={{ width: '100%', padding: '5px 8px', borderRadius: '6px', border: '1px solid var(--border-color)', fontWeight: 700 }}
                              />
                            </td>
                            <td>
                              <input
                                type="text"
                                value={row.serial_number}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setNewOrderRows((prev) => prev.map((r, i) => (i === idx ? { ...r, serial_number: val } : r)));
                                }}
                                placeholder="-"
                                style={{ width: '100%', padding: '5px 8px', borderRadius: '6px', border: '1px solid var(--border-color)' }}
                              />
                            </td>
                            <td>
                              <select
                                value={row.destination_port}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setNewOrderRows((prev) => prev.map((r, i) => (i === idx ? { ...r, destination_port: val } : r)));
                                }}
                                style={{ width: '100%', padding: '5px 8px', borderRadius: '6px', border: '1px solid var(--border-color)' }}
                              >
                                {portOptions.map((p) => (
                                  <option key={p} value={p}>{p}</option>
                                ))}
                              </select>
                            </td>
                            <td>
                              <select
                                value={row.incoterms}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setNewOrderRows((prev) => prev.map((r, i) => (i === idx ? { ...r, incoterms: val } : r)));
                                }}
                                style={{ width: '100%', padding: '5px 8px', borderRadius: '6px', border: '1px solid var(--border-color)' }}
                              >
                                {incotermOptions.map((ic) => (
                                  <option key={ic} value={ic}>{ic}</option>
                                ))}
                              </select>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div style={{ padding: '14px', borderRadius: '12px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                    <div style={{ fontSize: '0.84rem', fontWeight: 700 }}>
                      {isKo
                        ? `가용 법인재고 선택 (${selectedOrderIds.length} / ${qty}대 선택됨)`
                        : `Select Available F-Stock (${selectedOrderIds.length} / ${qty} selected)`}
                    </div>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={sameModelOnly}
                        onChange={(e) => setSameModelOnly(e.target.checked)}
                      />
                      <span>{isKo ? `동일 모델(${inquiry.product_model?.model_name})만 보기` : 'Same model only'}</span>
                    </label>
                  </div>

                  {loadingStock ? (
                    <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)' }}>
                      {isKo ? '가용 재고 조회 중...' : 'Loading available F-stock...'}
                    </div>
                  ) : fStockList.length === 0 ? (
                    <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
                      {isKo
                        ? '조건에 맞는 가용 F번호 법인재고가 없습니다. (동일 모델 필터를 해제해 보세요.)'
                        : 'No matching eligible F-stock found. Try unchecking "Same model only".'}
                    </div>
                  ) : (
                    <div style={{ maxHeight: '240px', overflowY: 'auto' }}>
                      <table className="data-table" style={{ width: '100%', fontSize: '0.81rem' }}>
                        <thead>
                          <tr>
                            <th style={{ width: '36px' }}></th>
                            <th>P/O</th>
                            <th>Model</th>
                            <th>NC</th>
                            <th>S/N</th>
                            <th>Port</th>
                            <th>{isKo ? '상태' : 'Type'}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {fStockList.map((st) => {
                            const checked = selectedOrderIds.includes(st.order_id);
                            return (
                              <tr
                                key={st.order_id}
                                onClick={() => toggleSelectFStock(st.order_id)}
                                style={{ cursor: 'pointer', background: checked ? 'rgba(5, 150, 105, 0.1)' : undefined }}
                              >
                                <td>
                                  <input type="checkbox" checked={checked} readOnly />
                                </td>
                                <td style={{ fontWeight: 700, color: '#0A1C8F' }}>{st.reference_no}</td>
                                <td>{st.model_name}</td>
                                <td>{st.nc || '-'}</td>
                                <td>{st.serial_number || '-'}</td>
                                <td>{st.destination_port || '-'}</td>
                                <td>
                                  <span style={{ fontWeight: 600 }}>
                                    {st.stock_type}
                                    {st.promotion_price ? ` (€${Number(st.promotion_price).toLocaleString()})` : ''}
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* Common order metadata */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: '4px', color: 'var(--text-secondary)' }}>
                    {isKo ? '딜러 주문번호 (Dealer Order No, 선택)' : 'Dealer Order No (Optional)'}
                  </label>
                  <input
                    type="text"
                    value={dealerOrderNo}
                    onChange={(e) => setDealerOrderNo(e.target.value)}
                    placeholder="e.g. PO-DEALER-2026-88"
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-primary)', color: 'var(--text-primary)' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: '4px', color: 'var(--text-secondary)' }}>
                    {isKo ? '전환 비고 (선택)' : 'Conversion Note (Optional)'}
                  </label>
                  <input
                    type="text"
                    value={remark}
                    onChange={(e) => setRemark(e.target.value)}
                    placeholder={isKo ? '발주서 전달 특이사항' : 'Optional order note'}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-primary)', color: 'var(--text-primary)' }}
                  />
                </div>
              </div>

              {/* Footer */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', paddingTop: '6px' }}>
                <button type="button" className="btn btn-outline" onClick={onClose} disabled={submitting}>
                  {isKo ? '취소' : 'Cancel'}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleConvert}
                  disabled={submitting}
                  style={{ background: '#059669', borderColor: '#059669', color: '#fff', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  <ArrowRightCircle size={16} />
                  <span>{submitting ? (isKo ? '전환 처리 중...' : 'Converting...') : (isKo ? '확정 발주로 원자적 전환' : 'Convert to Order')}</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
