import React, { useState, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { X, ShieldAlert, Sparkles } from 'lucide-react';

const GRADE_DEFAULTS = { A: 80, B: 50, C: 20 };

const LOST_REASONS = [
  { value: 'PRICE', ko: '가격 경쟁력 부족 (PRICE)', en: 'Price Competitiveness (PRICE)' },
  { value: 'LEAD_TIME', ko: '납기 지연/불충족 (LEAD_TIME)', en: 'Delivery Lead Time (LEAD_TIME)' },
  { value: 'SPEC', ko: '기술 사양 미충족 (SPEC)', en: 'Specification Mismatch (SPEC)' },
  { value: 'COMPETITOR', ko: '경쟁사 수주 (COMPETITOR)', en: 'Lost to Competitor (COMPETITOR)' },
  { value: 'PROJECT_CANCELED', ko: '고객 프로젝트 취소/보류 (PROJECT_CANCELED)', en: 'Customer Project Canceled' },
];

const QUICK_SPEC_CHIPS = [
  '15,000 RPM Spindle',
  'Big Chuck',
  'Chip Conveyor',
  '20BAR High Pressure Coolant',
  'Tool Setter / Renishaw Probe',
  'Automation Ready',
];

export function yymmToMonthInput(yymm) {
  const s = String(yymm || '').replace(/\D/g, '');
  if (s.length !== 4) return '';
  return `20${s.slice(0, 2)}-${s.slice(2, 4)}`;
}

export function monthInputToYymm(monthVal) {
  if (!monthVal) return '';
  const m = String(monthVal).match(/^(\d{4})-(\d{2})/);
  if (!m) return '';
  return `${m[1].slice(2, 4)}${m[2]}`;
}

export function addMonthsToMonthInput(monthVal, add = 2) {
  const m = String(monthVal || '').match(/^(\d{4})-(\d{2})/);
  if (!m) return '';
  const total = Number(m[1]) * 12 + (Number(m[2]) - 1) + add;
  const yr = Math.floor(total / 12);
  const mo = (total % 12) + 1;
  return `${yr}-${String(mo).padStart(2, '0')}`;
}

export function inferMachineTypeLabel(modelObj) {
  if (!modelObj) return '-';
  if (modelObj.category && modelObj.category.name) return modelObj.category.name;
  const code = String(modelObj.model_code || modelObj.model_name || '').toUpperCase();
  if (code.startsWith('XF') || code.includes('/5A')) return '5-Axis Machining Center';
  if (code.startsWith('XM')) return 'Multi-tasking Machine';
  if (code.startsWith('HS') || code.startsWith('KH') || code.startsWith('KB')) return 'Horizontal Machining Center';
  if (code.startsWith('KF') || code.startsWith('I-CUT') || code.startsWith('F')) return 'Vertical Machining Center';
  if (code.startsWith('LV')) return 'Vertical Turning Center';
  return 'CNC Turning Center';
}

export default function InquiryFormModal({
  isOpen,
  onClose,
  onSaved,
  editingInquiry,
  dealers = [],
  models = [],
  rsmUsers = [],
  ncCodes = [],
  fxRates = { EUR: 1594.6, USD: 1340.0, CNY: 190.1 },
}) {
  const { i18n } = useTranslation();
  const isKo = i18n.language?.startsWith('ko');

  const nowMonthInput = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }, []);

  const [form, setForm] = useState({
    inquiry_no: '',
    inquiry_month: nowMonthInput,
    expected_order_month: '',
    required_delivery_month: '',
    expected_sales_month: '',
    status: 'RECEIVED',
    grade: 'B',
    win_probability: 50,
    lost_reason: '',
    office: 'EU',
    dealer_company_id: '',
    customer_name: '',
    rsm_user_id: '',
    rsm_number: '',
    product_model_id: '',
    nc_code: '',
    detail_spec: '',
    qty: 1,
    currency: 'EUR',
    unit_price: 0,
    hq_order_required: true,
    promo_ref_no: '',
    project_group_code: '',
    project_potential_qty: '',
    remarks: '',
  });
  const [salesMonthTouched, setSalesMonthTouched] = useState(false);
  const [modelQuery, setModelQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    setModelQuery('');
    if (editingInquiry) {
      setSalesMonthTouched(Boolean(editingInquiry.expected_sales_yymm));
      setForm({
        inquiry_no: editingInquiry.inquiry_no || '',
        inquiry_month: yymmToMonthInput(editingInquiry.inquiry_yymm) || nowMonthInput,
        expected_order_month: yymmToMonthInput(editingInquiry.expected_order_yymm),
        required_delivery_month: yymmToMonthInput(editingInquiry.required_delivery_yymm),
        expected_sales_month: yymmToMonthInput(editingInquiry.expected_sales_yymm),
        status: editingInquiry.status || 'RECEIVED',
        grade: editingInquiry.grade || 'B',
        win_probability: editingInquiry.win_probability ?? editingInquiry.effective_win_probability ?? 50,
        lost_reason: editingInquiry.lost_reason || '',
        office: editingInquiry.office || 'EU',
        dealer_company_id: editingInquiry.dealer_company_id ? String(editingInquiry.dealer_company_id) : '',
        customer_name: editingInquiry.customer_name || '',
        rsm_user_id: editingInquiry.rsm_user_id ? String(editingInquiry.rsm_user_id) : '',
        rsm_number: editingInquiry.rsm_number || '',
        product_model_id: editingInquiry.product_model_id ? String(editingInquiry.product_model_id) : '',
        nc_code: editingInquiry.nc_code || '',
        detail_spec: editingInquiry.detail_spec || '',
        qty: editingInquiry.qty || 1,
        currency: editingInquiry.currency || 'EUR',
        unit_price: editingInquiry.unit_price || 0,
        hq_order_required: editingInquiry.hq_order_required !== false,
        promo_ref_no: editingInquiry.promo_ref_no || '',
        project_group_code: editingInquiry.project_group_code || '',
        project_potential_qty: editingInquiry.project_potential_qty ?? '',
        remarks: editingInquiry.remarks || '',
      });
    } else {
      setSalesMonthTouched(false);
      setForm({
        inquiry_no: '',
        inquiry_month: nowMonthInput,
        expected_order_month: '',
        required_delivery_month: '',
        expected_sales_month: '',
        status: 'RECEIVED',
        grade: 'B',
        win_probability: 50,
        lost_reason: '',
        office: 'EU',
        dealer_company_id: '',
        customer_name: '',
        rsm_user_id: '',
        rsm_number: '',
        product_model_id: '',
        nc_code: '',
        detail_spec: '',
        qty: 1,
        currency: 'EUR',
        unit_price: 0,
        hq_order_required: true,
        promo_ref_no: '',
        project_group_code: '',
        project_potential_qty: '',
        remarks: '',
      });
    }
  }, [isOpen, editingInquiry, nowMonthInput]);

  const nonWmeDealers = useMemo(
    () => dealers.filter((d) => String(d.name || '').trim().toUpperCase() !== 'WME'),
    [dealers]
  );

  const filteredModels = useMemo(() => {
    const q = modelQuery.trim().toLowerCase();
    if (!q) return models;
    return models.filter(
      (m) =>
        String(m.model_name || '').toLowerCase().includes(q) ||
        String(m.model_code || '').toLowerCase().includes(q) ||
        String(m.category?.name || '').toLowerCase().includes(q)
    );
  }, [models, modelQuery]);

  const selectedModel = useMemo(
    () => models.find((m) => String(m.id) === String(form.product_model_id)) || null,
    [models, form.product_model_id]
  );

  const machineType = useMemo(() => inferMachineTypeLabel(selectedModel), [selectedModel]);

  const computedTotal = useMemo(() => {
    const q = Math.max(1, Number(form.qty) || 1);
    const u = Math.max(0, Number(form.unit_price) || 0);
    return q * u;
  }, [form.qty, form.unit_price]);

  const activeFxRate = useMemo(() => {
    const c = String(form.currency || 'EUR').toUpperCase();
    return fxRates[c] || 1594.6;
  }, [fxRates, form.currency]);

  const computedKrw = useMemo(() => Math.round(computedTotal * activeFxRate), [computedTotal, activeFxRate]);

  if (!isOpen) return null;

  const handleDealerChange = (dealerIdStr) => {
    const selectedDealer = nonWmeDealers.find((d) => String(d.id) === String(dealerIdStr));
    let autoRsmId = form.rsm_user_id;
    if (!autoRsmId && selectedDealer && rsmUsers.length > 0) {
      const matched = rsmUsers.find(
        (u) =>
          u.region &&
          selectedDealer.country &&
          u.region.toLowerCase().includes(selectedDealer.country.toLowerCase())
      );
      if (matched) autoRsmId = String(matched.id);
      else if (rsmUsers.length === 1) autoRsmId = String(rsmUsers[0].id);
    }
    setForm((prev) => ({ ...prev, dealer_company_id: dealerIdStr, rsm_user_id: autoRsmId }));
  };

  const handleDeliveryMonthChange = (val) => {
    setForm((prev) => ({
      ...prev,
      required_delivery_month: val,
      expected_sales_month: !salesMonthTouched && val ? addMonthsToMonthInput(val, 2) : prev.expected_sales_month,
    }));
  };

  const appendSpecChip = (chip) => {
    setForm((prev) => {
      const cur = (prev.detail_spec || '').trim();
      if (cur.toLowerCase().includes(chip.toLowerCase())) return prev;
      return { ...prev, detail_spec: cur ? `${cur}, ${chip}` : chip };
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (!form.dealer_company_id) {
      setErrorMsg(isKo ? '딜러사를 선택해 주세요.' : 'Please select a dealer.');
      return;
    }
    if (!form.product_model_id) {
      setErrorMsg(isKo ? '기종(Model)을 선택해 주세요.' : 'Please select a machine model.');
      return;
    }
    if (form.status === 'LOST' && !form.lost_reason) {
      setErrorMsg(isKo ? '실주(LOST) 선택 시 실주 사유를 지정해 주세요.' : 'Please select a lost reason for LOST status.');
      return;
    }

    const payload = {
      inquiry_yymm: monthInputToYymm(form.inquiry_month) || undefined,
      expected_order_yymm: monthInputToYymm(form.expected_order_month) || null,
      required_delivery_yymm: monthInputToYymm(form.required_delivery_month) || null,
      expected_sales_yymm: monthInputToYymm(form.expected_sales_month) || null,
      status: form.status,
      grade: form.grade,
      win_probability: form.win_probability !== '' ? Number(form.win_probability) : null,
      lost_reason: form.status === 'LOST' ? form.lost_reason : null,
      office: form.office || 'EU',
      dealer_company_id: Number(form.dealer_company_id),
      customer_name: form.customer_name.trim() || null,
      rsm_user_id: form.rsm_user_id ? Number(form.rsm_user_id) : null,
      rsm_number: form.rsm_number.trim() || null,
      product_model_id: Number(form.product_model_id),
      nc_code: form.nc_code.trim() || null,
      detail_spec: form.detail_spec.trim() || null,
      qty: Math.max(1, Number(form.qty) || 1),
      currency: form.currency || 'EUR',
      unit_price: Math.max(0, Number(form.unit_price) || 0),
      hq_order_required: Boolean(form.hq_order_required),
      promo_ref_no: !form.hq_order_required && form.promo_ref_no.trim() ? form.promo_ref_no.trim() : null,
      project_group_code: form.project_group_code.trim() || null,
      project_potential_qty: form.project_potential_qty !== '' ? Number(form.project_potential_qty) : null,
      remarks: form.remarks.trim() || null,
    };

    if (!editingInquiry && form.inquiry_no.trim()) {
      payload.inquiry_no = form.inquiry_no.trim();
    }

    setSaving(true);
    try {
      const url = editingInquiry ? `/api/v1/inquiries/${editingInquiry.id}` : '/api/v1/inquiries';
      const method = editingInquiry ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || (isKo ? '저장에 실패했습니다.' : 'Failed to save inquiry.'));
      }
      if (onSaved) onSaved(data);
      onClose();
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setSaving(false);
    }
  };

  const labelStyle = { display: 'block', fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '5px' };
  const inputStyle = {
    width: '100%',
    padding: '8px 11px',
    borderRadius: '8px',
    border: '1px solid var(--border-color)',
    background: 'var(--bg-primary)',
    color: 'var(--text-primary)',
    fontSize: '0.86rem',
  };

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1100,
        backgroundColor: 'rgba(15, 23, 42, 0.58)',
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
          maxWidth: '860px',
          maxHeight: '90vh',
          background: 'var(--bg-card)',
          borderRadius: '16px',
          border: '1px solid var(--border-color)',
          boxShadow: '0 24px 48px rgba(15, 23, 42, 0.28)',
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
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            background: 'var(--bg-secondary)',
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              {editingInquiry
                ? (isKo ? `인콰이어리 수정 (${editingInquiry.inquiry_no})` : `Edit Inquiry (${editingInquiry.inquiry_no})`)
                : (isKo ? '신규 영업 인콰이어리 등록' : 'Register New Sales Inquiry')}
            </h3>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '2px' }}>
              {isKo
                ? '본사 월간 인콰이어리 보고 규격(INQUIRY) 및 매출 예측 파이프라인에 실시간 연동됩니다.'
                : 'Synced directly with HQ Monthly Inquiry Report & Weighted Sales Forecast.'}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: '4px' }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} style={{ padding: '20px 22px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* GDPR Banner */}
          <div
            style={{
              padding: '10px 14px',
              borderRadius: '10px',
              background: 'rgba(37, 99, 235, 0.08)',
              border: '1px solid rgba(37, 99, 235, 0.25)',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              fontSize: '0.8rem',
              color: 'var(--text-primary)',
            }}
          >
            <ShieldAlert size={17} color="#2563EB" style={{ flexShrink: 0 }} />
            <span>
              {isKo
                ? 'GDPR 안내: 고객사명과 비고란에는 법인명 및 기술 사양만 입력하고, 담당자 개인 성명·이메일·전화번호는 기입하지 마세요.'
                : 'GDPR Notice: Enter corporate entity names and technical specs only. Do NOT enter personal names, emails, or phone numbers.'}
            </span>
          </div>

          {errorMsg && (
            <div style={{ padding: '10px 14px', borderRadius: '8px', background: 'rgba(239, 68, 68, 0.12)', color: '#DC2626', fontSize: '0.84rem', fontWeight: 600 }}>
              {errorMsg}
            </div>
          )}

          {/* Section 1: Dealer, Customer, RSM */}
          <div style={{ padding: '14px 16px', borderRadius: '12px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
            <div style={{ fontSize: '0.84rem', fontWeight: 700, marginBottom: '12px', color: 'var(--text-primary)' }}>
              {isKo ? '1. 거래처 및 담당 조직 정보' : '1. Dealer, Customer & RSM'}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
              <div>
                <label style={labelStyle}>{isKo ? '딜러사 (DEALER) *' : 'Dealer *'}</label>
                <select
                  value={form.dealer_company_id}
                  onChange={(e) => handleDealerChange(e.target.value)}
                  style={inputStyle}
                  required
                >
                  <option value="">{isKo ? '딜러사 선택' : 'Select Dealer'}</option>
                  {nonWmeDealers.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.country})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label style={labelStyle}>{isKo ? '최종 고객사 법인명 (CUSTOMER)' : 'End Customer (Corporate)'}</label>
                <input
                  type="text"
                  value={form.customer_name}
                  onChange={(e) => setForm((p) => ({ ...p, customer_name: e.target.value }))}
                  placeholder={isKo ? '예: Wennerstens Mekaniska AB' : 'e.g. Wennerstens Mekaniska AB'}
                  style={inputStyle}
                />
              </div>
              <div>
                <label style={labelStyle}>{isKo ? '담당 RSM' : 'Assigned RSM'}</label>
                <select
                  value={form.rsm_user_id}
                  onChange={(e) => setForm((p) => ({ ...p, rsm_user_id: e.target.value }))}
                  style={inputStyle}
                >
                  <option value="">{isKo ? '미지정 (자동)' : 'Unassigned (Auto)'}</option>
                  {rsmUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.username || u.email}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label style={labelStyle}>{isKo ? 'RSM 사번/코드 (선택)' : 'RSM Number (Optional)'}</label>
                <input
                  type="text"
                  value={form.rsm_number}
                  onChange={(e) => setForm((p) => ({ ...p, rsm_number: e.target.value }))}
                  placeholder="e.g. RSM-EU-01"
                  style={inputStyle}
                />
              </div>
            </div>
          </div>

          {/* Section 2: Machine & Specifications */}
          <div style={{ padding: '14px 16px', borderRadius: '12px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
            <div style={{ fontSize: '0.84rem', fontWeight: 700, marginBottom: '12px', color: 'var(--text-primary)' }}>
              {isKo ? '2. 장비 기종 및 기술 사양' : '2. Machine Model & Technical Specifications'}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px', marginBottom: '12px' }}>
              <div>
                <label style={labelStyle}>{isKo ? '모델 검색 필터' : 'Filter Models'}</label>
                <input
                  type="text"
                  value={modelQuery}
                  onChange={(e) => setModelQuery(e.target.value)}
                  placeholder={isKo ? '모델명 빠른 검색 (예: SE2200, HS5000)' : 'Quick model filter...'}
                  style={inputStyle}
                />
              </div>
              <div>
                <label style={labelStyle}>{isKo ? '기종 선택 (MODEL) *' : 'Model *'}</label>
                <select
                  value={form.product_model_id}
                  onChange={(e) => setForm((p) => ({ ...p, product_model_id: e.target.value }))}
                  style={inputStyle}
                  required
                >
                  <option value="">{isKo ? '기종 선택' : 'Select Model'}</option>
                  {filteredModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.model_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label style={labelStyle}>{isKo ? '기종 분류 (MACHINE TYPE · 자동)' : 'Machine Type (Auto)'}</label>
                <div
                  style={{
                    ...inputStyle,
                    background: 'rgba(10, 28, 143, 0.06)',
                    fontWeight: 700,
                    color: '#0A1C8F',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <Sparkles size={14} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{machineType}</span>
                </div>
              </div>
              <div>
                <label style={labelStyle}>{isKo ? '제어기 (NC)' : 'NC Controller'}</label>
                <input
                  type="text"
                  list="inquiry-nc-options"
                  value={form.nc_code}
                  onChange={(e) => setForm((p) => ({ ...p, nc_code: e.target.value }))}
                  placeholder="FANUC / SIEMENS / F0iP"
                  style={inputStyle}
                />
                <datalist id="inquiry-nc-options">
                  <option value="FANUC" />
                  <option value="SIEMENS" />
                  <option value="HEIDENHAIN" />
                  {ncCodes.map((n) => (
                    <option key={n.id || n.nc_code} value={n.nc_code} />
                  ))}
                </datalist>
              </div>
            </div>

            <div style={{ marginBottom: '8px' }}>
              <label style={labelStyle}>{isKo ? '상세 기술 사양 (퀵 옵션 칩 클릭 가능)' : 'Detailed Specifications (Quick Chips)'}</label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
                {QUICK_SPEC_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => appendSpecChip(chip)}
                    style={{
                      padding: '3px 10px',
                      fontSize: '0.75rem',
                      borderRadius: '999px',
                      border: '1px solid var(--border-color)',
                      background: 'var(--bg-card)',
                      color: 'var(--text-secondary)',
                      cursor: 'pointer',
                    }}
                  >
                    + {chip}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={form.detail_spec}
                onChange={(e) => setForm((p) => ({ ...p, detail_spec: e.target.value }))}
                placeholder={isKo ? '스핀들, 척 사이즈, 칩 컨베이어 등 요청 옵션' : 'Spindle, chuck size, chip conveyor, options...'}
                style={inputStyle}
              />
            </div>
          </div>

          {/* Section 3: Schedule, Status, Grade, Pricing */}
          <div style={{ padding: '14px 16px', borderRadius: '12px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
            <div style={{ fontSize: '0.84rem', fontWeight: 700, marginBottom: '12px', color: 'var(--text-primary)' }}>
              {isKo ? '3. 일정 · 등급 · 견적 금액 (KRW 자동 환산)' : '3. Schedule, Grade & Pricing (Auto KRW)'}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))', gap: '12px', marginBottom: '12px' }}>
              <div>
                <label style={labelStyle}>{isKo ? '접수 연월 (INQ Month)' : 'Inquiry Month'}</label>
                <input
                  type="month"
                  value={form.inquiry_month}
                  onChange={(e) => setForm((p) => ({ ...p, inquiry_month: e.target.value }))}
                  style={inputStyle}
                  required
                />
              </div>
              <div>
                <label style={labelStyle}>{isKo ? '예상 발주월' : 'Expected Order Month'}</label>
                <input
                  type="month"
                  value={form.expected_order_month}
                  onChange={(e) => setForm((p) => ({ ...p, expected_order_month: e.target.value }))}
                  style={inputStyle}
                />
              </div>
              <div>
                <label style={labelStyle}>{isKo ? '고객 희망 납기월' : 'Required Delivery Month'}</label>
                <input
                  type="month"
                  value={form.required_delivery_month}
                  onChange={(e) => handleDeliveryMonthChange(e.target.value)}
                  style={inputStyle}
                />
              </div>
              <div>
                <label style={labelStyle}>{isKo ? '예상 매출월 (Forecast)' : 'Expected Sales Month'}</label>
                <input
                  type="month"
                  value={form.expected_sales_month}
                  onChange={(e) => {
                    setSalesMonthTouched(true);
                    setForm((p) => ({ ...p, expected_sales_month: e.target.value }));
                  }}
                  style={inputStyle}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '12px', marginBottom: '12px' }}>
              <div>
                <label style={labelStyle}>{isKo ? '진행 상태 (STATUS)' : 'Status'}</label>
                <select
                  value={form.status}
                  disabled={editingInquiry?.status === 'WON_CONVERTED'}
                  onChange={(e) => setForm((p) => ({ ...p, status: e.target.value }))}
                  style={inputStyle}
                >
                  <option value="RECEIVED">RECEIVED ({isKo ? '접수' : 'Received'})</option>
                  <option value="QUOTATION_SENT">QUOTATION SENT ({isKo ? '견적발송' : 'Quote Sent'})</option>
                  <option value="NEGOTIATING">NEGOTIATING ({isKo ? '협상중' : 'Negotiating'})</option>
                  {editingInquiry?.status === 'WON_CONVERTED' && (
                    <option value="WON_CONVERTED">WON CONVERTED ({isKo ? '발주전환' : 'Converted'})</option>
                  )}
                  <option value="ON_HOLD">ON HOLD ({isKo ? '보류' : 'On Hold'})</option>
                  <option value="LOST">LOST ({isKo ? '실주' : 'Lost'})</option>
                </select>
              </div>

              <div>
                <label style={labelStyle}>{isKo ? '수주 등급 (GRADE)' : 'Inquiry Grade'}</label>
                <select
                  value={form.grade}
                  onChange={(e) => {
                    const g = e.target.value;
                    setForm((p) => ({ ...p, grade: g, win_probability: GRADE_DEFAULTS[g] ?? 50 }));
                  }}
                  style={inputStyle}
                >
                  <option value="A">Grade A (80%)</option>
                  <option value="B">Grade B (50%)</option>
                  <option value="C">Grade C (20%)</option>
                </select>
              </div>

              <div>
                <label style={labelStyle}>{isKo ? '수주 확률 (%)' : 'Win Probability (%)'}</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={form.win_probability}
                  onChange={(e) => setForm((p) => ({ ...p, win_probability: e.target.value }))}
                  style={inputStyle}
                />
              </div>

              {form.status === 'LOST' && (
                <div>
                  <label style={{ ...labelStyle, color: '#DC2626' }}>{isKo ? '실주 사유 *' : 'Lost Reason *'}</label>
                  <select
                    value={form.lost_reason}
                    onChange={(e) => setForm((p) => ({ ...p, lost_reason: e.target.value }))}
                    style={{ ...inputStyle, borderColor: '#FCA5A5' }}
                    required
                  >
                    <option value="">{isKo ? '사유 선택' : 'Select Reason'}</option>
                    {LOST_REASONS.map((r) => (
                      <option key={r.value} value={r.value}>
                        {isKo ? r.ko : r.en}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '12px' }}>
              <div>
                <label style={labelStyle}>{isKo ? '수량 (QTY)' : 'Quantity'}</label>
                <input
                  type="number"
                  min={1}
                  value={form.qty}
                  onChange={(e) => setForm((p) => ({ ...p, qty: Math.max(1, Number(e.target.value) || 1) }))}
                  style={inputStyle}
                />
              </div>
              <div>
                <label style={labelStyle}>{isKo ? '통화 (CURR)' : 'Currency'}</label>
                <select
                  value={form.currency}
                  onChange={(e) => setForm((p) => ({ ...p, currency: e.target.value }))}
                  style={inputStyle}
                >
                  <option value="EUR">EUR (€)</option>
                  <option value="USD">USD</option>
                  <option value="CNY">CNY</option>
                </select>
              </div>
              <div>
                <label style={labelStyle}>{isKo ? '대당 견적단가 (UNIT PRICE)' : 'Unit Price'}</label>
                <input
                  type="number"
                  min={0}
                  step="100"
                  value={form.unit_price}
                  onChange={(e) => setForm((p) => ({ ...p, unit_price: e.target.value }))}
                  style={inputStyle}
                />
              </div>
              <div>
                <label style={labelStyle}>{isKo ? '총 견적금액 (자동)' : 'Total Price (Auto)'}</label>
                <div style={{ ...inputStyle, background: 'var(--bg-card)', fontWeight: 700 }}>
                  {computedTotal.toLocaleString()} {form.currency}
                </div>
              </div>
              <div>
                <label style={labelStyle}>{isKo ? `원화 환산 (적용환율 ${activeFxRate})` : `KRW Equiv. (@${activeFxRate})`}</label>
                <div style={{ ...inputStyle, background: 'var(--bg-card)', fontWeight: 700, color: '#0A1C8F' }}>
                  ₩{computedKrw.toLocaleString()}
                </div>
              </div>
            </div>
          </div>

          {/* Section 4: HQ Order Required & Remarks */}
          <div style={{ padding: '14px 16px', borderRadius: '12px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
            <div style={{ fontSize: '0.84rem', fontWeight: 700, marginBottom: '10px', color: 'var(--text-primary)' }}>
              {isKo ? '4. 본사 발주 구분 및 영업 비고' : '4. HQ Order Flag & Sales Remarks'}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', marginBottom: '12px' }}>
              <div>
                <label style={labelStyle}>{isKo ? '본사 신규 발주 필요 여부 (HQ Order Required?)' : 'HQ Order Required?'}</label>
                <select
                  value={form.hq_order_required ? 'YES' : 'NO'}
                  onChange={(e) => setForm((p) => ({ ...p, hq_order_required: e.target.value === 'YES' }))}
                  style={inputStyle}
                >
                  <option value="YES">{isKo ? 'Yes — 본사 신규 발주 (A주문 기본)' : 'Yes — HQ New Production (A-Order)'}</option>
                  <option value="NO">{isKo ? 'No — 유럽 현지 재고/프로모션 대응 (F주문)' : 'No — Local EU Stock / Promotion (F-Order)'}</option>
                </select>
              </div>
              {!form.hq_order_required && (
                <div>
                  <label style={labelStyle}>{isKo ? '프로모션/재고 참조번호' : 'Promo / Stock Ref No.'}</label>
                  <input
                    type="text"
                    value={form.promo_ref_no}
                    onChange={(e) => setForm((p) => ({ ...p, promo_ref_no: e.target.value }))}
                    placeholder="e.g. Promo 30"
                    style={inputStyle}
                  />
                </div>
              )}
              <div>
                <label style={labelStyle}>{isKo ? '프로젝트 전체 예상 대수 (선택)' : 'Project Potential Qty (Optional)'}</label>
                <input
                  type="number"
                  min={1}
                  value={form.project_potential_qty}
                  onChange={(e) => setForm((p) => ({ ...p, project_potential_qty: e.target.value }))}
                  placeholder={isKo ? '예: 6 (6 SETS PROJECT)' : 'e.g. 6'}
                  style={inputStyle}
                />
              </div>
            </div>
            <div>
              <label style={labelStyle}>{isKo ? '영업 비고 (REMARKS)' : 'Remarks'}</label>
              <textarea
                rows={2}
                value={form.remarks}
                onChange={(e) => setForm((p) => ({ ...p, remarks: e.target.value }))}
                placeholder={isKo ? '특이사항 및 본사 협의 메모 (개인 성명·연락처 입력 금지)' : 'Technical or commercial notes (no personal PII)'}
                style={{ ...inputStyle, resize: 'vertical' }}
              />
            </div>
          </div>

          {/* Footer */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', paddingTop: '4px' }}>
            <button type="button" className="btn btn-outline" onClick={onClose} disabled={saving}>
              {isKo ? '취소' : 'Cancel'}
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={saving}
              style={{ background: '#0A1C8F', borderColor: '#0A1C8F', color: '#fff', fontWeight: 700 }}
            >
              {saving ? (isKo ? '저장 중...' : 'Saving...') : (isKo ? '저장' : 'Save Inquiry')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
