import React, { useState, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Search, Plus, FileText, Clock, CheckCircle2, MessageSquare } from 'lucide-react';
import SubmitInquiryModal from '../../components/SubmitInquiryModal';
import { formatYymmDisplay } from '../SalesInquiries';

const DEALER_STATUS_UI = {
  RECEIVED: { bg: '#EFF6FF', color: '#1D4ED8', ko: '접수 완료', en: 'Received' },
  QUOTATION_SENT: { bg: '#FEF3C7', color: '#B45309', ko: '견적 발송됨', en: 'Quotation Sent' },
  NEGOTIATING: { bg: '#F3E8FF', color: '#7E22CE', ko: '협의 진행 중', en: 'In Negotiation' },
  WON_CONVERTED: { bg: '#DCFCE7', color: '#15803D', ko: '발주 확정', en: 'Order Confirmed' },
  ON_HOLD: { bg: '#F1F5F9', color: '#475569', ko: '보류', en: 'On Hold' },
  LOST: { bg: '#FEE2E2', color: '#B91C1C', ko: '종료', en: 'Closed' },
};

export default function DealerInquiries({ isMobileView, dealerCompanyName, setActiveTab }) {
  const { i18n } = useTranslation();
  const isKo = i18n.language?.startsWith('ko');

  const [inquiries, setInquiries] = useState([]);
  const [models, setModels] = useState([]);
  const [ncCodes, setNcCodes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [submitModalOpen, setSubmitModalOpen] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [inqRes, modRes, ncRes] = await Promise.all([
        fetch('/api/v1/inquiries'),
        fetch('/api/models'),
        fetch('/api/master-data/nc-codes'),
      ]);
      if (inqRes.ok) setInquiries(await inqRes.json());
      if (modRes.ok) setModels(await modRes.json());
      if (ncRes.ok) setNcCodes(await ncRes.json());
    } catch (e) {
      console.error('Failed to load dealer inquiries:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filtered = useMemo(() => {
    return inquiries.filter((inq) => {
      if (statusFilter !== 'ALL' && inq.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const hay = [
          inq.inquiry_no,
          inq.product_model?.model_name,
          inq.machine_type,
          inq.customer_name,
          inq.nc_code,
          inq.detail_spec,
          inq.remarks,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [inquiries, statusFilter, searchQuery]);

  const counts = useMemo(() => {
    return {
      total: inquiries.length,
      received: inquiries.filter((i) => i.status === 'RECEIVED').length,
      quoted: inquiries.filter((i) => i.status === 'QUOTATION_SENT' || i.status === 'NEGOTIATING').length,
      converted: inquiries.filter((i) => i.status === 'WON_CONVERTED').length,
    };
  }, [inquiries]);

  return (
    <div className="page-body">
      {/* Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '22px',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div style={{ paddingLeft: isMobileView ? '4px' : '16px' }}>
          <h1 style={{ fontSize: isMobileView ? '1.45rem' : '1.75rem', marginBottom: '4px' }}>
            {isKo ? '견적 문의 현황 (Quote Inquiries)' : 'Quote Inquiries'}
          </h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', margin: 0 }}>
            {isKo
              ? '신규 공작기계 견적을 요청하고 담당 RSM의 견적 회신 및 발주 확정 상태를 조회합니다.'
              : 'Request new machine quotations and track quotation responses and order confirmations.'}
          </p>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          onClick={() => setSubmitModalOpen(true)}
          style={{
            background: '#0A1C8F',
            borderColor: '#0A1C8F',
            color: '#fff',
            fontWeight: 700,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '0.86rem',
          }}
        >
          <Plus size={16} />
          <span>{isKo ? '신규 견적 요청' : 'Submit Inquiry'}</span>
        </button>
      </div>

      {/* Summary KPI Bar */}
      <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))', marginBottom: '22px' }}>
        <div className="glass-card kpi-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="kpi-title">{isKo ? '전체 문의 건수' : 'Total Inquiries'}</span>
            <FileText size={19} color="#2563EB" />
          </div>
          <div className="kpi-value" style={{ fontSize: '1.4rem' }}>{counts.total}</div>
        </div>
        <div className="glass-card kpi-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="kpi-title">{isKo ? '견적 검토 대기' : 'Awaiting Quote'}</span>
            <Clock size={19} color="#D97706" />
          </div>
          <div className="kpi-value" style={{ fontSize: '1.4rem', color: '#D97706' }}>{counts.received}</div>
        </div>
        <div className="glass-card kpi-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="kpi-title">{isKo ? '견적 발송 / 협의 중' : 'Quoted / Negotiating'}</span>
            <MessageSquare size={19} color="#7C3AED" />
          </div>
          <div className="kpi-value" style={{ fontSize: '1.4rem', color: '#7C3AED' }}>{counts.quoted}</div>
        </div>
        <div className="glass-card kpi-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="kpi-title">{isKo ? '발주 확정 완료' : 'Order Confirmed'}</span>
            <CheckCircle2 size={19} color="#059669" />
          </div>
          <div className="kpi-value" style={{ fontSize: '1.4rem', color: '#059669' }}>{counts.converted}</div>
        </div>
      </div>

      {/* Main Card */}
      <div className="glass-card no-hover-bg" style={{ padding: isMobileView ? '16px' : '24px' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '10px',
            padding: '12px 16px',
            borderRadius: '12px',
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border-color)',
            marginBottom: '16px',
          }}
        >
          <span style={{ fontSize: '0.85rem', fontWeight: 700 }}>
            {isKo ? `내 견적 문의 목록 (${filtered.length}건)` : `My Quote Inquiries (${filtered.length})`}
          </span>

          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', width: isMobileView ? '100%' : 'auto' }}>
            <div style={{ position: 'relative', flex: isMobileView ? 1 : 'none' }}>
              <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isKo ? '문의번호, 모델, 고객사 검색' : 'Search INQ No, model, customer...'}
                style={{
                  padding: '7px 12px 7px 32px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-color)',
                  background: 'var(--bg-card)',
                  color: 'var(--text-primary)',
                  fontSize: '0.83rem',
                  width: isMobileView ? '100%' : '230px',
                }}
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              style={{
                padding: '7px 12px',
                borderRadius: '8px',
                border: '1px solid var(--border-color)',
                background: 'var(--bg-card)',
                color: 'var(--text-primary)',
                fontSize: '0.83rem',
              }}
            >
              <option value="ALL">{isKo ? '전체 상태' : 'All Status'}</option>
              <option value="RECEIVED">{isKo ? '접수 완료' : 'Received'}</option>
              <option value="QUOTATION_SENT">{isKo ? '견적 발송됨' : 'Quotation Sent'}</option>
              <option value="NEGOTIATING">{isKo ? '협의 진행 중' : 'In Negotiation'}</option>
              <option value="WON_CONVERTED">{isKo ? '발주 확정' : 'Order Confirmed'}</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>
            {isKo ? '데이터를 불러오는 중...' : 'Loading inquiries...'}
          </div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: '44px 20px', textAlign: 'center', color: 'var(--text-muted)' }}>
            {isKo ? '등록된 견적 문의 내역이 없습니다.' : 'No quote inquiries found.'}
          </div>
        ) : isMobileView ? (
          <div className="mobile-cards-grid">
            {filtered.map((inq) => {
              const st = DEALER_STATUS_UI[inq.status] || DEALER_STATUS_UI.RECEIVED;
              const hasQuote = Number(inq.total_price || 0) > 0;
              return (
                <div key={inq.id} className="mobile-order-card">
                  <div className="mobile-order-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={{ fontWeight: 800, fontSize: '1.02rem' }}>{inq.product_model?.model_name || '-'}</div>
                      <div style={{ fontSize: '0.78rem', color: '#0A1C8F', fontWeight: 700 }}>{inq.inquiry_no}</div>
                    </div>
                    <span style={{ padding: '3px 10px', borderRadius: '999px', background: st.bg, color: st.color, fontWeight: 700, fontSize: '0.75rem' }}>
                      {isKo ? st.ko : st.en}
                    </span>
                  </div>

                  <div className="mobile-order-meta" style={{ flexDirection: 'column', gap: '6px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Qty: <strong>{inq.qty}</strong></span>
                      <span>
                        {isKo ? '견적가:' : 'Quoted:'}{' '}
                        <strong>
                          {hasQuote ? `${Number(inq.total_price).toLocaleString()} ${inq.currency}` : (isKo ? '산출 중' : 'Pending')}
                        </strong>
                      </span>
                    </div>
                    {inq.customer_name && (
                      <div>Customer: <strong>{inq.customer_name}</strong></div>
                    )}
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>{isKo ? '예상발주:' : 'Order:'} <strong>{formatYymmDisplay(inq.expected_order_yymm)}</strong></span>
                      <span>{isKo ? '희망납기:' : 'Delivery:'} <strong>{formatYymmDisplay(inq.required_delivery_yymm)}</strong></span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="data-table-container full-bleed">
            <table className="data-table" style={{ width: '100%', fontSize: '0.82rem' }}>
              <thead>
                <tr>
                  <th style={{ textAlign: 'left' }}>INQ NO.</th>
                  <th style={{ textAlign: 'left' }}>Model / Type</th>
                  <th style={{ textAlign: 'left' }}>Customer</th>
                  <th style={{ textAlign: 'right' }}>Qty</th>
                  <th style={{ textAlign: 'center' }}>{isKo ? '예상 발주 / 희망 납기' : 'Expected Order / Delivery'}</th>
                  <th style={{ textAlign: 'right' }}>{isKo ? '회신 견적가 (€)' : 'Quoted Price (€)'}</th>
                  <th style={{ textAlign: 'center' }}>Status</th>
                  <th style={{ textAlign: 'center' }}>{isKo ? '연결 발주 (P/O)' : 'Confirmed P/O'}</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((inq) => {
                  const st = DEALER_STATUS_UI[inq.status] || DEALER_STATUS_UI.RECEIVED;
                  const hasQuote = Number(inq.total_price || 0) > 0;
                  return (
                    <tr key={inq.id}>
                      <td style={{ fontWeight: 700, color: '#0A1C8F', whiteSpace: 'nowrap' }}>
                        <div>{inq.inquiry_no}</div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 500 }}>
                          {formatYymmDisplay(inq.inquiry_yymm)}
                        </div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 700 }}>
                          {inq.product_model?.model_name || '-'}
                          {inq.nc_code && (
                            <span style={{ marginLeft: '6px', fontSize: '0.7rem', padding: '1px 6px', borderRadius: '4px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
                              {inq.nc_code}
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                          {inq.detail_spec || inq.machine_type || '-'}
                        </div>
                      </td>
                      <td>{inq.customer_name || '-'}</td>
                      <td style={{ textAlign: 'right', fontWeight: 700 }}>{inq.qty}</td>
                      <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                        {formatYymmDisplay(inq.expected_order_yymm)} / <strong>{formatYymmDisplay(inq.required_delivery_yymm)}</strong>
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 700, whiteSpace: 'nowrap' }}>
                        {hasQuote ? (
                          <span style={{ color: '#0A1C8F' }}>
                            {Number(inq.total_price).toLocaleString()} {inq.currency}
                          </span>
                        ) : (
                          <span style={{ color: 'var(--text-muted)', fontWeight: 500, fontSize: '0.76rem' }}>
                            {isKo ? '견적 검토 중' : 'Under Review'}
                          </span>
                        )}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <span style={{ padding: '4px 10px', borderRadius: '999px', background: st.bg, color: st.color, fontWeight: 700, fontSize: '0.74rem', whiteSpace: 'nowrap' }}>
                          {isKo ? st.ko : st.en}
                        </span>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        {(inq.converted_orders || []).length > 0 ? (
                          <button
                            type="button"
                            onClick={() => setActiveTab && setActiveTab('dealer-orders')}
                            style={{
                              padding: '3px 9px',
                              borderRadius: '6px',
                              border: '1px solid #86EFAC',
                              background: '#F0FDF4',
                              color: '#15803D',
                              fontWeight: 700,
                              fontSize: '0.74rem',
                              cursor: 'pointer',
                            }}
                          >
                            {inq.converted_orders.map((o) => o.reference_no).join(', ')}
                          </button>
                        ) : (
                          <span style={{ color: 'var(--text-muted)' }}>-</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <SubmitInquiryModal
        isOpen={submitModalOpen}
        onClose={() => setSubmitModalOpen(false)}
        onSubmitted={loadData}
        dealerCompanyName={dealerCompanyName}
        models={models}
        ncCodes={ncCodes}
      />
    </div>
  );
}
