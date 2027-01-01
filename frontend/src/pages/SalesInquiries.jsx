import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Search,
  Plus,
  Download,
  Upload,
  ArrowRightCircle,
  Edit2,
  Trash2,
  History,
  Settings,
  TrendingUp,
  Target,
  Award,
  Factory,
  X,
  CheckCircle2,
} from 'lucide-react';
import InquiryFormModal from '../components/InquiryFormModal';
import ConvertToOrderModal from '../components/ConvertToOrderModal';

const STATUS_BADGE_MAP = {
  RECEIVED: { bg: '#EFF6FF', color: '#1D4ED8', ko: '접수', en: 'RECEIVED' },
  QUOTATION_SENT: { bg: '#FEF3C7', color: '#B45309', ko: '견적발송', en: 'QUOTATION SENT' },
  NEGOTIATING: { bg: '#F3E8FF', color: '#7E22CE', ko: '협상중', en: 'NEGOTIATING' },
  WON_CONVERTED: { bg: '#DCFCE7', color: '#15803D', ko: '발주전환', en: 'WON CONVERTED' },
  ON_HOLD: { bg: '#F1F5F9', color: '#475569', ko: '보류', en: 'ON HOLD' },
  LOST: { bg: '#FEE2E2', color: '#B91C1C', ko: '실주', en: 'LOST' },
};

const GRADE_BADGE_MAP = {
  A: { bg: '#DCFCE7', color: '#166534' },
  B: { bg: '#DBEAFE', color: '#1E40AF' },
  C: { bg: '#F1F5F9', color: '#475569' },
};

export function formatYymmDisplay(yymm) {
  const s = String(yymm || '').replace(/\D/g, '');
  if (s.length !== 4) return yymm || '-';
  return `20${s.slice(0, 2)}.${s.slice(2, 4)}`;
}

export default function SalesInquiries({ isMobileView, currentRole, setActiveTab }) {
  const { i18n } = useTranslation();
  const isKo = i18n.language?.startsWith('ko');
  const isAdmin = currentRole === 'SCM_ADMIN';
  const isRsm = currentRole === 'RSM';

  const [inquiries, setInquiries] = useState([]);
  const [forecastData, setForecastData] = useState(null);
  const [hqDemand, setHqDemand] = useState({ total_scheduled_qty: 0, items: [] });
  const [dealers, setDealers] = useState([]);
  const [models, setModels] = useState([]);
  const [rsmUsers, setRsmUsers] = useState([]);
  const [ncCodes, setNcCodes] = useState([]);
  const [portCodes, setPortCodes] = useState([]);
  const [incotermCodes, setIncotermCodes] = useState([]);
  const [fxRates, setFxRates] = useState({ EUR: 1594.6, USD: 1340.0, CNY: 190.1 });

  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [gradeFilter, setGradeFilter] = useState('ALL');
  const [dealerFilter, setDealerFilter] = useState('ALL');
  const [hqFilter, setHqFilter] = useState('ALL');
  const [onlyMine, setOnlyMine] = useState(false);

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingInquiry, setEditingInquiry] = useState(null);
  const [convertTarget, setConvertTarget] = useState(null);

  const [historyTarget, setHistoryTarget] = useState(null);
  const [historyRows, setHistoryRows] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const [hqDemandModalOpen, setHqDemandModalOpen] = useState(false);
  const [fxModalOpen, setFxModalOpen] = useState(false);
  const [fxEditYear, setFxEditYear] = useState(2026);
  const [fxForm, setFxForm] = useState({ EUR: 1594.6, USD: 1340.0, CNY: 190.1 });

  const fileInputRef = useRef(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importFile, setImportFile] = useState(null);
  const [importPreview, setImportPreview] = useState(null);
  const [importing, setImporting] = useState(false);

  const loadMasterData = async () => {
    try {
      const [dRes, mRes, nRes, pRes, iRes, fxRes] = await Promise.all([
        fetch('/api/dealers'),
        fetch('/api/models'),
        fetch('/api/master-data/nc-codes'),
        fetch('/api/master-data/port-codes'),
        fetch('/api/master-data/incoterm-codes'),
        fetch('/api/v1/settings/exchange-rates?year=2026'),
      ]);
      if (dRes.ok) setDealers(await dRes.json());
      if (mRes.ok) setModels(await mRes.json());
      if (nRes.ok) setNcCodes(await nRes.json());
      if (pRes.ok) setPortCodes(await pRes.json());
      if (iRes.ok) setIncotermCodes(await iRes.json());
      if (fxRes.ok) {
        const fxList = await fxRes.json();
        const map = { EUR: 1594.6, USD: 1340.0, CNY: 190.1 };
        fxList.forEach((r) => {
          map[String(r.currency).toUpperCase()] = Number(r.krw_rate);
        });
        setFxRates(map);
        setFxForm(map);
      }
      if (isAdmin) {
        const uRes = await fetch('/api/users');
        if (uRes.ok) {
          const uList = await uRes.json();
          setRsmUsers(uList.filter((u) => u.role === 'RSM' && u.is_active !== false));
        }
      }
    } catch (e) {
      console.error('Failed to load inquiry master data:', e);
    }
  };

  const loadInquiriesAndKpi = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (isRsm && onlyMine) params.set('only_mine', 'true');
      const [listRes, fcRes, hqRes] = await Promise.all([
        fetch(`/api/v1/inquiries?${params.toString()}`),
        fetch(`/api/v1/inquiries/analytics/forecast?year=2027&${params.toString()}`),
        fetch('/api/v1/inquiries/analytics/hq-demand'),
      ]);
      if (listRes.ok) setInquiries(await listRes.json());
      if (fcRes.ok) setForecastData(await fcRes.json());
      if (hqRes.ok) setHqDemand(await hqRes.json());
    } catch (e) {
      console.error('Failed to load inquiries:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMasterData();
  }, []);

  useEffect(() => {
    loadInquiriesAndKpi();
  }, [onlyMine]);

  const filteredInquiries = useMemo(() => {
    return inquiries.filter((inq) => {
      if (statusFilter !== 'ALL' && inq.status !== statusFilter) return false;
      if (gradeFilter !== 'ALL' && inq.grade !== gradeFilter) return false;
      if (dealerFilter !== 'ALL' && String(inq.dealer_company_id) !== String(dealerFilter)) return false;
      if (hqFilter === 'YES' && !inq.hq_order_required) return false;
      if (hqFilter === 'NO' && inq.hq_order_required) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const hay = [
          inq.inquiry_no,
          inq.dealer_company?.name,
          inq.customer_name,
          inq.product_model?.model_name,
          inq.machine_type,
          inq.nc_code,
          inq.detail_spec,
          inq.promo_ref_no,
          inq.remarks,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [inquiries, statusFilter, gradeFilter, dealerFilter, hqFilter, searchQuery]);

  const handleInlineUpdate = async (inq, patchFields) => {
    let payload = { ...patchFields };
    if (payload.status === 'LOST' && !inq.lost_reason) {
      const reason = window.prompt(
        isKo
          ? '실주 사유 코드를 입력해 주세요 (PRICE / LEAD_TIME / SPEC / COMPETITOR / PROJECT_CANCELED):'
          : 'Enter lost reason (PRICE / LEAD_TIME / SPEC / COMPETITOR / PROJECT_CANCELED):',
        'PRICE'
      );
      if (!reason) return;
      payload.lost_reason = reason.trim().toUpperCase();
    }
    try {
      const res = await fetch(`/api/v1/inquiries/${inq.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        loadInquiriesAndKpi();
      } else {
        const err = await res.json().catch(() => ({}));
        alert(err.detail || 'Update failed');
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleDelete = async (inq) => {
    if (!window.confirm(isKo ? `인콰이어리 ${inq.inquiry_no}를 삭제하시겠습니까?` : `Delete inquiry ${inq.inquiry_no}?`)) {
      return;
    }
    const res = await fetch(`/api/v1/inquiries/${inq.id}`, { method: 'DELETE' });
    if (res.ok) {
      loadInquiriesAndKpi();
    } else {
      const err = await res.json().catch(() => ({}));
      alert(err.detail || 'Delete failed');
    }
  };

  const handleOpenHistory = async (inq) => {
    setHistoryTarget(inq);
    setHistoryLoading(true);
    try {
      const res = await fetch(`/api/v1/inquiries/${inq.id}/history`);
      if (res.ok) setHistoryRows(await res.json());
      else setHistoryRows([]);
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleExportHqReport = async () => {
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (gradeFilter !== 'ALL') params.set('grade', gradeFilter);
      if (dealerFilter !== 'ALL') params.set('dealer_company_id', dealerFilter);
      if (hqFilter === 'YES') params.set('hq_order_required', 'true');
      if (hqFilter === 'NO') params.set('hq_order_required', 'false');
      if (isRsm && onlyMine) params.set('only_mine', 'true');

      const res = await fetch(`/api/v1/inquiries/export/hq-report?${params.toString()}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Export failed');
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      a.href = url;
      a.download = `WMEINS_HQ_Inquiry_Report_${today}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      alert(err.message);
    }
  };

  const handleFileSelected = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportFile(file);
    setImportPreview(null);
    setImportModalOpen(true);
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/v1/inquiries/import-excel?dry_run=true', {
        method: 'POST',
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Dry-run failed');
      setImportPreview(data);
    } catch (err) {
      alert(err.message);
      setImportModalOpen(false);
    } finally {
      setImporting(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!importFile) return;
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append('file', importFile);
      const res = await fetch('/api/v1/inquiries/import-excel?dry_run=false', {
        method: 'POST',
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Import failed');
      setImportModalOpen(false);
      setImportFile(null);
      setImportPreview(null);
      loadInquiriesAndKpi();
    } catch (err) {
      alert(err.message);
    } finally {
      setImporting(false);
    }
  };

  const handleSaveFxRates = async () => {
    try {
      const res = await fetch('/api/v1/settings/exchange-rates', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          year: Number(fxEditYear),
          rates: [
            { currency: 'EUR', krw_rate: Number(fxForm.EUR) },
            { currency: 'USD', krw_rate: Number(fxForm.USD) },
            { currency: 'CNY', krw_rate: Number(fxForm.CNY) },
          ],
        }),
      });
      if (!res.ok) throw new Error('Failed to save exchange rates');
      setFxRates({ ...fxForm });
      setFxModalOpen(false);
      loadInquiriesAndKpi();
    } catch (err) {
      alert(err.message);
    }
  };

  const kpi = forecastData?.kpi || {
    total_pipeline_eur: 0,
    total_pipeline_krw: 0,
    weighted_forecast_eur: 0,
    weighted_forecast_krw: 0,
    grade_ab_share_pct: 0,
    win_rate_pct: 0,
    won_count: 0,
    lost_count: 0,
    hq_order_scheduled_qty: 0,
  };

  const formatEokKrw = (krw) => `${(Number(krw || 0) / 100000000).toFixed(1)}억 ₩`;

  return (
    <div className="page-body">
      {/* Page Title & Top Actions */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '22px',
          flexWrap: 'wrap',
          gap: '14px',
        }}
      >
        <div style={{ paddingLeft: isMobileView ? '4px' : '16px' }}>
          <h1 style={{ fontSize: isMobileView ? '1.45rem' : '1.75rem', marginBottom: '4px' }}>
            {isKo ? '영업 인콰이어리 관리 (Sales Inquiries)' : 'Sales Inquiry Management'}
          </h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', margin: 0 }}>
            {isKo
              ? '사전 영업 견적 파이프라인 · 본사 월간 보고(INQUIRY) · 확정 발주(Order) 전환 통합 관리'
              : 'Pre-sales quote pipeline, HQ monthly INQUIRY report & atomic Order conversion'}
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
          {isAdmin && (
            <>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setFxModalOpen(true)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem' }}
              >
                <Settings size={15} />
                <span>{isKo ? '사업환율' : 'FX Rates'}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xlsm"
                style={{ display: 'none' }}
                onChange={handleFileSelected}
              />
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => fileInputRef.current?.click()}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem' }}
              >
                <Upload size={15} />
                <span>{isKo ? '엑셀 적재' : 'Excel Import'}</span>
              </button>
            </>
          )}
          <button
            type="button"
            className="btn btn-outline"
            onClick={handleExportHqReport}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem', borderColor: '#0A1C8F', color: '#0A1C8F', fontWeight: 700 }}
          >
            <Download size={15} />
            <span>{isKo ? '본사 보고 엑셀 (.xlsx)' : 'HQ Report (.xlsx)'}</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setEditingInquiry(null);
              setFormModalOpen(true);
            }}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.84rem', background: '#0A1C8F', borderColor: '#0A1C8F', color: '#fff', fontWeight: 700 }}
          >
            <Plus size={16} />
            <span>{isKo ? '신규 인콰이어리' : 'New Inquiry'}</span>
          </button>
        </div>
      </div>

      {/* 5 Core KPI Cards */}
      <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(205px, 1fr))', marginBottom: '22px' }}>
        <div className="glass-card kpi-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="kpi-title">{isKo ? '총 활성 파이프라인' : 'Active Pipeline'}</span>
            <TrendingUp size={20} color="#2563EB" />
          </div>
          <div className="kpi-value" style={{ fontSize: '1.35rem' }}>
            €{Number(kpi.total_pipeline_eur || 0).toLocaleString()}
          </div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '2px' }}>
            {formatEokKrw(kpi.total_pipeline_krw)}
          </div>
        </div>

        <div className="glass-card kpi-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="kpi-title">{isKo ? '가중 예상 매출 (Forecast)' : 'Weighted Forecast'}</span>
            <Target size={20} color="#059669" />
          </div>
          <div className="kpi-value" style={{ fontSize: '1.35rem', color: '#059669' }}>
            €{Number(kpi.weighted_forecast_eur || 0).toLocaleString()}
          </div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '2px' }}>
            {formatEokKrw(kpi.weighted_forecast_krw)} (A:80% · B:50% · C:20%)
          </div>
        </div>

        <div className="glass-card kpi-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="kpi-title">{isKo ? 'Grade A/B 유력 비중' : 'Grade A/B Share'}</span>
            <Award size={20} color="#D97706" />
          </div>
          <div className="kpi-value" style={{ fontSize: '1.35rem', color: '#D97706' }}>
            {kpi.grade_ab_share_pct}%
          </div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '2px' }}>
            {isKo ? `전체 ${inquiries.length}건 중 유력 파이프라인` : `Out of ${inquiries.length} total inquiries`}
          </div>
        </div>

        <div className="glass-card kpi-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="kpi-title">{isKo ? '수주 전환율 (Win Rate)' : 'Win Rate'}</span>
            <CheckCircle2 size={20} color="#7C3AED" />
          </div>
          <div className="kpi-value" style={{ fontSize: '1.35rem', color: '#7C3AED' }}>
            {kpi.win_rate_pct}%
          </div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '2px' }}>
            {isKo ? `전환 ${kpi.won_count}건 / 실주 ${kpi.lost_count}건` : `Won ${kpi.won_count} / Lost ${kpi.lost_count}`}
          </div>
        </div>

        <div
          className="glass-card kpi-card"
          onClick={() => setHqDemandModalOpen(true)}
          style={{ cursor: 'pointer' }}
          title={isKo ? '클릭하여 월별/기종별 본사 발주 예정 수요 보기' : 'Click to view monthly HQ production demand'}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="kpi-title">{isKo ? '본사 발주 예정 (A주문)' : 'HQ Order Demand'}</span>
            <Factory size={20} color="#0A1C8F" />
          </div>
          <div className="kpi-value" style={{ fontSize: '1.35rem', color: '#0A1C8F' }}>
            {kpi.hq_order_scheduled_qty} <span style={{ fontSize: '0.9rem', color: 'var(--text-muted)' }}>{isKo ? '대' : 'units'}</span>
          </div>
          <div style={{ fontSize: '0.76rem', color: '#2563EB', marginTop: '2px', fontWeight: 600 }}>
            {isKo ? '기종별 발주 수요 상세 보기 →' : 'View model demand breakdown →'}
          </div>
        </div>
      </div>

      {/* Main List Card */}
      <div className="glass-card no-hover-bg" style={{ padding: isMobileView ? '16px' : '22px' }}>
        {/* Filter Toolbar */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '10px',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 16px',
            borderRadius: '12px',
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border-color)',
            marginBottom: '16px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.84rem', fontWeight: 700 }}>
              {isKo ? `조회 결과: ${filteredInquiries.length}건` : `Showing: ${filteredInquiries.length}`}
            </span>
            {isRsm && (
              <div style={{ display: 'inline-flex', borderRadius: '8px', overflow: 'hidden', border: '1px solid var(--border-color)' }}>
                <button
                  type="button"
                  onClick={() => setOnlyMine(false)}
                  style={{
                    padding: '5px 10px',
                    fontSize: '0.76rem',
                    border: 'none',
                    cursor: 'pointer',
                    fontWeight: 700,
                    background: !onlyMine ? '#0A1C8F' : 'var(--bg-card)',
                    color: !onlyMine ? '#fff' : 'var(--text-secondary)',
                  }}
                >
                  {isKo ? '전체 열람' : 'All'}
                </button>
                <button
                  type="button"
                  onClick={() => setOnlyMine(true)}
                  style={{
                    padding: '5px 10px',
                    fontSize: '0.76rem',
                    border: 'none',
                    cursor: 'pointer',
                    fontWeight: 700,
                    background: onlyMine ? '#0A1C8F' : 'var(--bg-card)',
                    color: onlyMine ? '#fff' : 'var(--text-secondary)',
                  }}
                >
                  {isKo ? '내 담당 건' : 'My Inquiries'}
                </button>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', flex: isMobileView ? '1 1 100%' : 'none' }}>
            <div style={{ position: 'relative', flex: isMobileView ? '1 1 100%' : 'none' }}>
              <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isKo ? 'INQ 번호, 딜러, 고객사, 모델, 비고 검색' : 'Search INQ No, dealer, customer, model...'}
                style={{
                  padding: '6px 10px 6px 30px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-color)',
                  background: 'var(--bg-card)',
                  color: 'var(--text-primary)',
                  fontSize: '0.8rem',
                  width: isMobileView ? '100%' : '230px',
                }}
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              style={{ padding: '6px 10px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-card)', fontSize: '0.8rem' }}
            >
              <option value="ALL">{isKo ? '전체 상태' : 'All Status'}</option>
              <option value="RECEIVED">{isKo ? '접수 (RECEIVED)' : 'RECEIVED'}</option>
              <option value="QUOTATION_SENT">{isKo ? '견적발송 (QUOTATION SENT)' : 'QUOTATION SENT'}</option>
              <option value="NEGOTIATING">{isKo ? '협상중 (NEGOTIATING)' : 'NEGOTIATING'}</option>
              <option value="WON_CONVERTED">{isKo ? '발주전환 (WON)' : 'WON CONVERTED'}</option>
              <option value="ON_HOLD">{isKo ? '보류 (ON HOLD)' : 'ON HOLD'}</option>
              <option value="LOST">{isKo ? '실주 (LOST)' : 'LOST'}</option>
            </select>

            <select
              value={gradeFilter}
              onChange={(e) => setGradeFilter(e.target.value)}
              style={{ padding: '6px 10px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-card)', fontSize: '0.8rem' }}
            >
              <option value="ALL">{isKo ? '전체 등급' : 'All Grades'}</option>
              <option value="A">Grade A</option>
              <option value="B">Grade B</option>
              <option value="C">Grade C</option>
            </select>

            <select
              value={dealerFilter}
              onChange={(e) => setDealerFilter(e.target.value)}
              style={{ padding: '6px 10px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-card)', fontSize: '0.8rem' }}
            >
              <option value="ALL">{isKo ? '전체 딜러' : 'All Dealers'}</option>
              {dealers
                .filter((d) => d.name !== 'WME')
                .map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
            </select>

            <select
              value={hqFilter}
              onChange={(e) => setHqFilter(e.target.value)}
              style={{ padding: '6px 10px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-card)', fontSize: '0.8rem' }}
            >
              <option value="ALL">{isKo ? '공급 구분 전체' : 'All Supply'}</option>
              <option value="YES">{isKo ? '본사 A주문 (Yes)' : 'HQ Order (Yes)'}</option>
              <option value="NO">{isKo ? '재고/프로모션 (No)' : 'Stock/Promo (No)'}</option>
            </select>
          </div>
        </div>

        {/* Table / Mobile Cards */}
        {loading ? (
          <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>
            {isKo ? '인콰이어리 데이터를 불러오는 중...' : 'Loading inquiries...'}
          </div>
        ) : filteredInquiries.length === 0 ? (
          <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>
            {isKo ? '조건에 일치하는 인콰이어리가 없습니다.' : 'No inquiries match the selected filters.'}
          </div>
        ) : isMobileView ? (
          <div className="mobile-cards-grid">
            {filteredInquiries.map((inq) => {
              const st = STATUS_BADGE_MAP[inq.status] || STATUS_BADGE_MAP.RECEIVED;
              const gr = GRADE_BADGE_MAP[inq.grade] || GRADE_BADGE_MAP.B;
              return (
                <div key={inq.id} className="mobile-order-card">
                  <div className="mobile-order-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={{ fontWeight: 800, fontSize: '1rem', color: 'var(--text-primary)' }}>
                        {inq.product_model?.model_name || '-'}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: '#0A1C8F', fontWeight: 700 }}>{inq.inquiry_no}</div>
                    </div>
                    <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                      <span style={{ padding: '2px 8px', borderRadius: '999px', background: gr.bg, color: gr.color, fontWeight: 800, fontSize: '0.74rem' }}>
                        Grade {inq.grade}
                      </span>
                      <span style={{ padding: '3px 9px', borderRadius: '999px', background: st.bg, color: st.color, fontWeight: 700, fontSize: '0.74rem' }}>
                        {isKo ? st.ko : st.en}
                      </span>
                    </div>
                  </div>

                  <div className="mobile-order-meta" style={{ flexDirection: 'column', gap: '6px', marginBottom: '12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Dealer: <strong>{inq.dealer_company?.name}</strong></span>
                      <span>Qty: <strong>{inq.qty}</strong></span>
                    </div>
                    {inq.customer_name && (
                      <div>Customer: <strong>{inq.customer_name}</strong></div>
                    )}
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Price: <strong>€{Number(inq.total_price || 0).toLocaleString()}</strong></span>
                      <span>Sales: <strong>{formatYymmDisplay(inq.expected_sales_yymm)}</strong></span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    {inq.status !== 'WON_CONVERTED' && (
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => setConvertTarget(inq)}
                        style={{ flex: 1, padding: '7px 10px', fontSize: '0.78rem', background: '#059669', borderColor: '#059669', color: '#fff' }}
                      >
                        {isKo ? '발주 전환' : 'Convert'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => {
                        setEditingInquiry(inq);
                        setFormModalOpen(true);
                      }}
                      style={{ flex: 1, padding: '7px 10px', fontSize: '0.78rem' }}
                    >
                      {isKo ? '수정' : 'Edit'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => handleOpenHistory(inq)}
                      style={{ padding: '7px 10px', fontSize: '0.78rem' }}
                    >
                      {isKo ? '이력' : 'History'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="data-table-container full-bleed">
            <table className="data-table" style={{ width: '100%', fontSize: '0.8rem' }}>
              <thead>
                <tr>
                  <th style={{ textAlign: 'left' }}>INQ NO.</th>
                  <th style={{ textAlign: 'left' }}>{isKo ? '딜러 / 고객사' : 'Dealer / Customer'}</th>
                  <th style={{ textAlign: 'left' }}>{isKo ? '기종 / 사양' : 'Model / Spec'}</th>
                  <th style={{ textAlign: 'center' }}>{isKo ? '일정 (발주/납기/매출)' : 'Schedule (Ord/Del/Sal)'}</th>
                  <th style={{ textAlign: 'right' }}>QTY</th>
                  <th style={{ textAlign: 'right' }}>{isKo ? '총 견적가 / 원화' : 'Total / KRW'}</th>
                  <th style={{ textAlign: 'center' }}>Grade</th>
                  <th style={{ textAlign: 'center' }}>{isKo ? '진행 상태' : 'Status'}</th>
                  <th style={{ textAlign: 'center' }}>{isKo ? '본사발주' : 'HQ Order'}</th>
                  <th style={{ textAlign: 'center' }}>{isKo ? '발주전환 / 관리' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredInquiries.map((inq) => {
                  const st = STATUS_BADGE_MAP[inq.status] || STATUS_BADGE_MAP.RECEIVED;
                  const gr = GRADE_BADGE_MAP[inq.grade] || GRADE_BADGE_MAP.B;
                  return (
                    <tr key={inq.id}>
                      <td style={{ fontWeight: 700, color: '#0A1C8F', whiteSpace: 'nowrap' }}>
                        <div>{inq.inquiry_no}</div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 500 }}>
                          INQ: {formatYymmDisplay(inq.inquiry_yymm)}
                        </div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{inq.dealer_company?.name || '-'}</div>
                        <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)', maxWidth: '185px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={inq.customer_name || ''}>
                          {inq.customer_name || '-'}
                        </div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                          {inq.product_model?.model_name || '-'}
                          {inq.nc_code && (
                            <span style={{ marginLeft: '6px', fontSize: '0.7rem', padding: '1px 6px', borderRadius: '4px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
                              {inq.nc_code}
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', maxWidth: '210px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={inq.remarks || inq.detail_spec || ''}>
                          {inq.detail_spec || inq.remarks || inq.machine_type || '-'}
                        </div>
                      </td>
                      <td style={{ textAlign: 'center', whiteSpace: 'nowrap', fontSize: '0.75rem' }}>
                        <span>{formatYymmDisplay(inq.expected_order_yymm)}</span>
                        <span style={{ color: 'var(--text-muted)', margin: '0 3px' }}>→</span>
                        <span>{formatYymmDisplay(inq.required_delivery_yymm)}</span>
                        <span style={{ color: 'var(--text-muted)', margin: '0 3px' }}>→</span>
                        <strong style={{ color: '#0A1C8F' }}>{formatYymmDisplay(inq.expected_sales_yymm)}</strong>
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 700 }}>
                        {inq.qty}
                        {inq.project_potential_qty ? (
                          <div style={{ fontSize: '0.68rem', color: '#D97706' }}>PRJ:{inq.project_potential_qty}</div>
                        ) : null}
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ fontWeight: 700 }}>
                          {Number(inq.total_price || 0).toLocaleString()} {inq.currency}
                        </div>
                        <div style={{ fontSize: '0.71rem', color: 'var(--text-muted)' }}>
                          ₩{Math.round(Number(inq.krw_equivalent || 0)).toLocaleString()}
                        </div>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <select
                          value={inq.grade}
                          onChange={(e) => handleInlineUpdate(inq, { grade: e.target.value })}
                          style={{
                            padding: '3px 7px',
                            borderRadius: '999px',
                            border: 'none',
                            background: gr.bg,
                            color: gr.color,
                            fontWeight: 800,
                            fontSize: '0.74rem',
                            cursor: 'pointer',
                          }}
                        >
                          <option value="A">A (80%)</option>
                          <option value="B">B (50%)</option>
                          <option value="C">C (20%)</option>
                        </select>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        {inq.status === 'WON_CONVERTED' ? (
                          <span style={{ padding: '4px 10px', borderRadius: '999px', background: st.bg, color: st.color, fontWeight: 700, fontSize: '0.73rem', whiteSpace: 'nowrap' }}>
                            {isKo ? st.ko : st.en}
                          </span>
                        ) : (
                          <select
                            value={inq.status}
                            onChange={(e) => handleInlineUpdate(inq, { status: e.target.value })}
                            style={{
                              padding: '4px 8px',
                              borderRadius: '999px',
                              border: 'none',
                              background: st.bg,
                              color: st.color,
                              fontWeight: 700,
                              fontSize: '0.73rem',
                              cursor: 'pointer',
                            }}
                          >
                            <option value="RECEIVED">{isKo ? '접수' : 'RECEIVED'}</option>
                            <option value="QUOTATION_SENT">{isKo ? '견적발송' : 'QUOTATION SENT'}</option>
                            <option value="NEGOTIATING">{isKo ? '협상중' : 'NEGOTIATING'}</option>
                            <option value="ON_HOLD">{isKo ? '보류' : 'ON HOLD'}</option>
                            <option value="LOST">{isKo ? '실주' : 'LOST'}</option>
                          </select>
                        )}
                      </td>
                      <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                        {inq.hq_order_required ? (
                          <span style={{ fontSize: '0.73rem', fontWeight: 700, color: '#0A1C8F' }}>Yes (A)</span>
                        ) : (
                          <span style={{ fontSize: '0.73rem', fontWeight: 700, color: '#DB2777' }}>
                            No ({inq.promo_ref_no || 'Stock'})
                          </span>
                        )}
                      </td>
                      <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                          {inq.status === 'WON_CONVERTED' ? (
                            <button
                              type="button"
                              onClick={() => setActiveTab && setActiveTab('admin-dashboard')}
                              style={{
                                padding: '3px 8px',
                                borderRadius: '6px',
                                border: '1px solid #86EFAC',
                                background: '#F0FDF4',
                                color: '#15803D',
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                              title={(inq.converted_orders || []).map((o) => o.reference_no).join(', ')}
                            >
                              {(inq.converted_orders || [])[0]?.reference_no || 'Order'}
                              {(inq.converted_orders || []).length > 1 ? ` +${inq.converted_orders.length - 1}` : ''}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConvertTarget(inq)}
                              style={{
                                padding: '4px 8px',
                                borderRadius: '6px',
                                border: 'none',
                                background: '#059669',
                                color: '#fff',
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                              }}
                              title={isKo ? '확정 발주(Order)로 전환' : 'Convert to Order'}
                            >
                              <ArrowRightCircle size={13} />
                              <span>{isKo ? '전환' : 'Convert'}</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setEditingInquiry(inq);
                              setFormModalOpen(true);
                            }}
                            style={{ padding: '4px 6px', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'var(--bg-card)', cursor: 'pointer', color: 'var(--text-secondary)' }}
                            title={isKo ? '수정' : 'Edit'}
                          >
                            <Edit2 size={13} />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleOpenHistory(inq)}
                            style={{ padding: '4px 6px', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'var(--bg-card)', cursor: 'pointer', color: 'var(--text-secondary)' }}
                            title={isKo ? '변경 이력' : 'Audit History'}
                          >
                            <History size={13} />
                          </button>

                          {isAdmin && inq.status !== 'WON_CONVERTED' && (
                            <button
                              type="button"
                              onClick={() => handleDelete(inq)}
                              style={{ padding: '4px 6px', borderRadius: '6px', border: '1px solid #FECACA', background: '#FEF2F2', cursor: 'pointer', color: '#DC2626' }}
                              title={isKo ? '삭제' : 'Delete'}
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      <InquiryFormModal
        isOpen={formModalOpen}
        onClose={() => setFormModalOpen(false)}
        onSaved={loadInquiriesAndKpi}
        editingInquiry={editingInquiry}
        dealers={dealers}
        models={models}
        rsmUsers={rsmUsers}
        ncCodes={ncCodes}
        fxRates={fxRates}
      />

      {/* Convert to Order Modal */}
      <ConvertToOrderModal
        isOpen={Boolean(convertTarget)}
        onClose={() => setConvertTarget(null)}
        inquiry={convertTarget}
        portCodes={portCodes}
        incotermCodes={incotermCodes}
        onConverted={loadInquiriesAndKpi}
        onJumpToOrders={setActiveTab ? () => setActiveTab('admin-dashboard') : undefined}
      />

      {/* History Modal */}
      {historyTarget && (
        <div
          onClick={() => setHistoryTarget(null)}
          style={{ position: 'fixed', inset: 0, zIndex: 1150, background: 'rgba(15,23,42,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ width: '100%', maxWidth: '560px', maxHeight: '80vh', background: 'var(--bg-card)', borderRadius: '14px', border: '1px solid var(--border-color)', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}
          >
            <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--bg-secondary)' }}>
              <strong>{isKo ? `변경 감사 타임라인 (${historyTarget.inquiry_no})` : `Audit Timeline (${historyTarget.inquiry_no})`}</strong>
              <button type="button" onClick={() => setHistoryTarget(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>
            <div style={{ padding: '16px 18px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {historyLoading ? (
                <div style={{ textAlign: 'center', padding: '20px', color: 'var(--text-muted)' }}>Loading...</div>
              ) : historyRows.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '20px', color: 'var(--text-muted)' }}>No history records</div>
              ) : (
                historyRows.map((h) => (
                  <div key={h.id} style={{ padding: '10px 12px', borderRadius: '10px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', fontSize: '0.81rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                      <strong>
                        {h.from_status ? `${h.from_status} → ` : ''}{h.to_status}
                        {h.to_grade ? ` (Grade ${h.to_grade})` : ''}
                      </strong>
                      <span style={{ color: 'var(--text-muted)', fontSize: '0.74rem' }}>
                        {new Date(h.changed_at).toLocaleString()}
                      </span>
                    </div>
                    <div style={{ color: 'var(--text-secondary)' }}>{h.reason || '-'}</div>
                    {h.changed_by_name && (
                      <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                        By: {h.changed_by_name}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* HQ Order Demand Breakdown Modal */}
      {hqDemandModalOpen && (
        <div
          onClick={() => setHqDemandModalOpen(false)}
          style={{ position: 'fixed', inset: 0, zIndex: 1150, background: 'rgba(15,23,42,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ width: '100%', maxWidth: '680px', maxHeight: '82vh', background: 'var(--bg-card)', borderRadius: '14px', border: '1px solid var(--border-color)', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}
          >
            <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--bg-secondary)' }}>
              <strong>
                {isKo
                  ? `월별·기종별 본사 발주 예정 대수 (총 ${hqDemand.total_scheduled_qty}대)`
                  : `HQ Production Demand Schedule (${hqDemand.total_scheduled_qty} units)`}
              </strong>
              <button type="button" onClick={() => setHqDemandModalOpen(false)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>
            <div style={{ padding: '16px 18px', overflowY: 'auto' }}>
              <table className="data-table" style={{ width: '100%', fontSize: '0.82rem' }}>
                <thead>
                  <tr>
                    <th>{isKo ? '예상 발주월' : 'Expected Order Month'}</th>
                    <th>Model</th>
                    <th>Machine Type</th>
                    <th style={{ textAlign: 'right' }}>Grade A</th>
                    <th style={{ textAlign: 'right' }}>Grade B</th>
                    <th style={{ textAlign: 'right' }}>{isKo ? '총 대수' : 'Total Qty'}</th>
                  </tr>
                </thead>
                <tbody>
                  {(hqDemand.items || []).map((it, idx) => (
                    <tr key={idx}>
                      <td style={{ fontWeight: 700 }}>{formatYymmDisplay(it.expected_order_yymm)}</td>
                      <td style={{ fontWeight: 700, color: '#0A1C8F' }}>{it.model_name}</td>
                      <td>{it.machine_type}</td>
                      <td style={{ textAlign: 'right' }}>{it.grade_a_qty}</td>
                      <td style={{ textAlign: 'right' }}>{it.grade_b_qty}</td>
                      <td style={{ textAlign: 'right', fontWeight: 800 }}>{it.total_qty}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Exchange Rate Config Modal (ADMIN) */}
      {fxModalOpen && (
        <div
          onClick={() => setFxModalOpen(false)}
          style={{ position: 'fixed', inset: 0, zIndex: 1150, background: 'rgba(15,23,42,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ width: '100%', maxWidth: '420px', background: 'var(--bg-card)', borderRadius: '14px', border: '1px solid var(--border-color)', padding: '18px 20px' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <strong>{isKo ? '연도별 사업계획 기준환율 설정' : 'Business Plan Exchange Rates'}</strong>
              <button type="button" onClick={() => setFxModalOpen(false)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div>
                <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>{isKo ? '적용 연도' : 'Year'}</label>
                <input
                  type="number"
                  value={fxEditYear}
                  onChange={async (e) => {
                    const yr = Number(e.target.value);
                    setFxEditYear(yr);
                    const r = await fetch(`/api/v1/settings/exchange-rates?year=${yr}`);
                    if (r.ok) {
                      const list = await r.json();
                      if (list.length > 0) {
                        const m = { ...fxForm };
                        list.forEach((it) => {
                          m[it.currency] = it.krw_rate;
                        });
                        setFxForm(m);
                      }
                    }
                  }}
                  style={{ width: '100%', padding: '7px 10px', borderRadius: '8px', border: '1px solid var(--border-color)', marginTop: '4px' }}
                />
              </div>
              {['EUR', 'USD', 'CNY'].map((curr) => (
                <div key={curr}>
                  <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>{curr} → KRW</label>
                  <input
                    type="number"
                    step="0.1"
                    value={fxForm[curr]}
                    onChange={(e) => setFxForm((p) => ({ ...p, [curr]: e.target.value }))}
                    style={{ width: '100%', padding: '7px 10px', borderRadius: '8px', border: '1px solid var(--border-color)', marginTop: '4px' }}
                  />
                </div>
              ))}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '8px' }}>
                <button type="button" className="btn btn-outline" onClick={() => setFxModalOpen(false)}>
                  {isKo ? '취소' : 'Cancel'}
                </button>
                <button type="button" className="btn btn-primary" onClick={handleSaveFxRates} style={{ background: '#0A1C8F', borderColor: '#0A1C8F', color: '#fff' }}>
                  {isKo ? '저장' : 'Save'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Excel Dry-Run Import Preview Modal */}
      {importModalOpen && (
        <div
          onClick={() => !importing && setImportModalOpen(false)}
          style={{ position: 'fixed', inset: 0, zIndex: 1150, background: 'rgba(15,23,42,0.58)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ width: '100%', maxWidth: '780px', maxHeight: '85vh', background: 'var(--bg-card)', borderRadius: '14px', border: '1px solid var(--border-color)', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}
          >
            <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--bg-secondary)' }}>
              <strong>{isKo ? '본사 인콰이어리 엑셀 업로드 검증 (Dry-Run 미리보기)' : 'Excel Import Dry-Run Preview'}</strong>
              <button type="button" onClick={() => setImportModalOpen(false)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>
            <div style={{ padding: '16px 18px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {!importPreview ? (
                <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)' }}>
                  {isKo ? '엑셀 파일 구조 및 마스터 매칭 검증 중...' : 'Validating Excel rows and master codes...'}
                </div>
              ) : (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '10px' }}>
                    <div style={{ padding: '10px', borderRadius: '8px', background: 'var(--bg-secondary)', textAlign: 'center' }}>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>{isKo ? '유효 행 / 전체' : 'Valid / Total'}</div>
                      <strong style={{ fontSize: '1.05rem' }}>{importPreview.valid_rows} / {importPreview.total_rows}</strong>
                    </div>
                    <div style={{ padding: '10px', borderRadius: '8px', background: 'var(--bg-secondary)', textAlign: 'center' }}>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>{isKo ? '견적 합계 (EUR)' : 'Total EUR'}</div>
                      <strong style={{ fontSize: '1.05rem', color: '#0A1C8F' }}>€{Number(importPreview.summary?.total_eur || 0).toLocaleString()}</strong>
                    </div>
                    <div style={{ padding: '10px', borderRadius: '8px', background: 'var(--bg-secondary)', textAlign: 'center' }}>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>A주문 / 프로모션</div>
                      <strong style={{ fontSize: '1.05rem' }}>{importPreview.summary?.hq_order_true_count} / {importPreview.summary?.promo_false_count}</strong>
                    </div>
                    <div style={{ padding: '10px', borderRadius: '8px', background: 'var(--bg-secondary)', textAlign: 'center' }}>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>GDPR PII 정제</div>
                      <strong style={{ fontSize: '1.05rem', color: '#059669' }}>{importPreview.summary?.pii_redacted_count || 0}건</strong>
                    </div>
                  </div>

                  {importPreview.errors?.length > 0 && (
                    <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#FEF2F2', color: '#B91C1C', fontSize: '0.8rem' }}>
                      <strong>{isKo ? '매칭 오류 내역:' : 'Validation Errors:'}</strong>
                      <ul style={{ margin: '4px 0 0 18px', padding: 0 }}>
                        {importPreview.errors.map((err, i) => (
                          <li key={i}>{err}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div style={{ maxHeight: '260px', overflowY: 'auto' }}>
                    <table className="data-table" style={{ width: '100%', fontSize: '0.78rem' }}>
                      <thead>
                        <tr>
                          <th>Action</th>
                          <th>INQ NO.</th>
                          <th>Dealer</th>
                          <th>Model</th>
                          <th style={{ textAlign: 'right' }}>Total (€)</th>
                          <th>HQ Order</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(importPreview.items || []).map((it, idx) => (
                          <tr key={idx}>
                            <td style={{ fontWeight: 700, color: it.action === 'CREATE' ? '#059669' : '#2563EB' }}>{it.action}</td>
                            <td>{it.inquiry_no}</td>
                            <td>{it.dealer_name}</td>
                            <td>{it.model_name}</td>
                            <td style={{ textAlign: 'right' }}>€{Number(it.total_price || 0).toLocaleString()}</td>
                            <td>{it.hq_order_required ? 'Yes' : `No (${it.promo_ref_no || 'Stock'})`}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
                    <button type="button" className="btn btn-outline" onClick={() => setImportModalOpen(false)} disabled={importing}>
                      {isKo ? '취소' : 'Cancel'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={handleConfirmImport}
                      disabled={importing || importPreview.valid_rows === 0}
                      style={{ background: '#0A1C8F', borderColor: '#0A1C8F', color: '#fff', fontWeight: 700 }}
                    >
                      {importing ? (isKo ? '적재 중...' : 'Importing...') : (isKo ? `${importPreview.valid_rows}건 확정 적재` : `Commit ${importPreview.valid_rows} Rows`)}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
