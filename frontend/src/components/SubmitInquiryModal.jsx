import React, { useState, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { X, ShieldAlert, Sparkles, Send } from 'lucide-react';
import { addMonthsToMonthInput, monthInputToYymm, inferMachineTypeLabel } from './InquiryFormModal';

const QUICK_SPEC_CHIPS = [
  '15,000 RPM Spindle',
  'Big Chuck',
  'Chip Conveyor',
  '20BAR High Pressure Coolant',
  'Tool Setter / Probe',
  'Automation Interface',
];

export default function SubmitInquiryModal({
  isOpen,
  onClose,
  onSubmitted,
  dealerCompanyName = '',
  models = [],
  ncCodes = [],
}) {
  const { i18n } = useTranslation();
  const isKo = i18n.language?.startsWith('ko');

  const [modelQuery, setModelQuery] = useState('');
  const [productModelId, setProductModelId] = useState('');
  const [qty, setQty] = useState(1);
  const [isMultiProject, setIsMultiProject] = useState(false);
  const [projectPotentialQty, setProjectPotentialQty] = useState('');
  const [ncCode, setNcCode] = useState('');
  const [detailSpec, setDetailSpec] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [grade, setGrade] = useState('B');
  const [expectedOrderMonth, setExpectedOrderMonth] = useState('');
  const [requiredDeliveryMonth, setRequiredDeliveryMonth] = useState('');
  const [expectedSalesMonth, setExpectedSalesMonth] = useState('');
  const [salesMonthTouched, setSalesMonthTouched] = useState(false);
  const [remarks, setRemarks] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setModelQuery('');
    setProductModelId('');
    setQty(1);
    setIsMultiProject(false);
    setProjectPotentialQty('');
    setNcCode('');
    setDetailSpec('');
    setCustomerName('');
    setGrade('B');
    setExpectedOrderMonth('');
    setRequiredDeliveryMonth('');
    setExpectedSalesMonth('');
    setSalesMonthTouched(false);
    setRemarks('');
    setErrorMsg('');
  }, [isOpen]);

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
    () => models.find((m) => String(m.id) === String(productModelId)) || null,
    [models, productModelId]
  );

  const machineType = useMemo(() => inferMachineTypeLabel(selectedModel), [selectedModel]);

  if (!isOpen) return null;

  const appendChip = (chip) => {
    setDetailSpec((prev) => {
      const cur = (prev || '').trim();
      if (cur.toLowerCase().includes(chip.toLowerCase())) return cur;
      return cur ? `${cur}, ${chip}` : chip;
    });
  };

  const handleDeliveryChange = (val) => {
    setRequiredDeliveryMonth(val);
    if (!salesMonthTouched && val) {
      setExpectedSalesMonth(addMonthsToMonthInput(val, 2));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (!productModelId) {
      setErrorMsg(isKo ? '요청하실 장비 기종(Model)을 선택해 주세요.' : 'Please select a machine model.');
      return;
    }
    if (!expectedOrderMonth || !requiredDeliveryMonth) {
      setErrorMsg(
        isKo
          ? '예상 발주월과 고객 희망 납기월을 모두 선택해 주세요.'
          : 'Please select both Expected Order Month and Required Delivery Month.'
      );
      return;
    }

    const payload = {
      product_model_id: Number(productModelId),
      qty: Math.max(1, Number(qty) || 1),
      grade: grade || 'B',
      customer_name: customerName.trim() || null,
      expected_order_yymm: monthInputToYymm(expectedOrderMonth),
      required_delivery_yymm: monthInputToYymm(requiredDeliveryMonth),
      expected_sales_yymm: monthInputToYymm(expectedSalesMonth) || monthInputToYymm(addMonthsToMonthInput(requiredDeliveryMonth, 2)),
      nc_code: ncCode.trim() || null,
      detail_spec: detailSpec.trim() || null,
      project_potential_qty: isMultiProject && projectPotentialQty ? Number(projectPotentialQty) : null,
      remarks: remarks.trim() || null,
    };

    setSubmitting(true);
    try {
      const res = await fetch('/api/v1/inquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || (isKo ? '견적 요청 등록에 실패했습니다.' : 'Failed to submit quote inquiry.'));
      }
      if (onSubmitted) onSubmitted(data);
      onClose();
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const labelStyle = { display: 'block', fontSize: '0.79rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '5px' };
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
          maxWidth: '720px',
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
            background: 'var(--bg-secondary)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              {isKo ? '신규 장비 견적 문의 (Submit Quote Inquiry)' : 'Submit New Quote Inquiry'}
            </h3>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '2px' }}>
              {dealerCompanyName
                ? `${isKo ? '요청 딜러사' : 'Dealer'}: ${dealerCompanyName} · ${isKo ? '담당 RSM에게 즉시 전달됩니다.' : 'Routed directly to your assigned WIA Europe RSM.'}`
                : (isKo ? '담당 RSM에게 즉시 전달됩니다.' : 'Routed directly to your assigned WIA Europe RSM.')}
            </div>
          </div>
          <button type="button" onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}>
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: '18px 22px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* GDPR Compliance Notice */}
          <div
            style={{
              padding: '10px 14px',
              borderRadius: '10px',
              background: 'rgba(37, 99, 235, 0.08)',
              border: '1px solid rgba(37, 99, 235, 0.25)',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              fontSize: '0.79rem',
              color: 'var(--text-primary)',
            }}
          >
            <ShieldAlert size={17} color="#2563EB" style={{ flexShrink: 0 }} />
            <span>
              {isKo
                ? '법인명 및 기술 사양만 입력하고, 담당자 개인 성명·이메일·전화번호는 기입하지 마세요. (EU GDPR 준수)'
                : 'Please enter corporate legal names and technical specifications only. Do NOT enter personal names, emails, or phone numbers (EU GDPR).'}
            </span>
          </div>

          {errorMsg && (
            <div style={{ padding: '10px 14px', borderRadius: '8px', background: 'rgba(239, 68, 68, 0.12)', color: '#DC2626', fontSize: '0.84rem', fontWeight: 600 }}>
              {errorMsg}
            </div>
          )}

          {/* Card Section 1: Machine & Specifications */}
          <div style={{ padding: '14px 16px', borderRadius: '12px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
            <div style={{ fontSize: '0.86rem', fontWeight: 700, marginBottom: '12px', color: 'var(--text-primary)' }}>
              {isKo ? 'Section 1. 장비 기종 및 옵션 사양' : 'Section 1. Machine Model & Specifications'}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px', marginBottom: '12px' }}>
              <div>
                <label style={labelStyle}>{isKo ? '기종 빠른 검색' : 'Quick Model Search'}</label>
                <input
                  type="text"
                  value={modelQuery}
                  onChange={(e) => setModelQuery(e.target.value)}
                  placeholder="e.g. SE2200, LV4500, KF6..."
                  style={inputStyle}
                />
              </div>
              <div>
                <label style={labelStyle}>{isKo ? '기종 선택 (MODEL) *' : 'Machine Model *'}</label>
                <select
                  value={productModelId}
                  onChange={(e) => setProductModelId(e.target.value)}
                  style={inputStyle}
                  required
                >
                  <option value="">{isKo ? '모델 선택' : 'Select Model'}</option>
                  {filteredModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.model_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label style={labelStyle}>{isKo ? '기종 분류 (자동 표시)' : 'Machine Type (Auto)'}</label>
                <div
                  style={{
                    ...inputStyle,
                    background: 'rgba(10, 28, 143, 0.06)',
                    color: '#0A1C8F',
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <Sparkles size={14} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{machineType}</span>
                </div>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '12px', marginBottom: '12px' }}>
              <div>
                <label style={labelStyle}>{isKo ? '문의 수량 (QTY) *' : 'Quantity (QTY) *'}</label>
                <input
                  type="number"
                  min={1}
                  value={qty}
                  onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))}
                  style={inputStyle}
                  required
                />
              </div>
              <div>
                <label style={labelStyle}>{isKo ? 'NC 제어기 (선택)' : 'NC Controller (Optional)'}</label>
                <input
                  type="text"
                  list="dealer-nc-list"
                  value={ncCode}
                  onChange={(e) => setNcCode(e.target.value)}
                  placeholder="FANUC / SIEMENS / F0iP"
                  style={inputStyle}
                />
                <datalist id="dealer-nc-list">
                  <option value="FANUC" />
                  <option value="SIEMENS" />
                  <option value="HEIDENHAIN" />
                  {ncCodes.map((n) => (
                    <option key={n.id || n.nc_code} value={n.nc_code} />
                  ))}
                </datalist>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', cursor: 'pointer', paddingBottom: '6px' }}>
                  <input
                    type="checkbox"
                    checked={isMultiProject}
                    onChange={(e) => setIsMultiProject(e.target.checked)}
                  />
                  <span>{isKo ? '복수 대수 프로젝트 건' : 'Multi-unit Project'}</span>
                </label>
              </div>
              {isMultiProject && (
                <div>
                  <label style={labelStyle}>{isKo ? '프로젝트 총 예상 대수' : 'Total Project Potential Qty'}</label>
                  <input
                    type="number"
                    min={2}
                    value={projectPotentialQty}
                    onChange={(e) => setProjectPotentialQty(e.target.value)}
                    placeholder="e.g. 6"
                    style={inputStyle}
                  />
                </div>
              )}
            </div>

            <div>
              <label style={labelStyle}>{isKo ? '희망 옵션 / 상세 사양' : 'Requested Options & Detailed Specs'}</label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
                {QUICK_SPEC_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => appendChip(chip)}
                    style={{
                      padding: '3px 10px',
                      borderRadius: '999px',
                      border: '1px solid var(--border-color)',
                      background: 'var(--bg-card)',
                      fontSize: '0.75rem',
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
                value={detailSpec}
                onChange={(e) => setDetailSpec(e.target.value)}
                placeholder={isKo ? '예: 15,000 RPM, 40인치 척, 칩 컨베이어 등' : 'e.g. 15,000 RPM, special chuck, automation...'}
                style={inputStyle}
              />
            </div>
          </div>

          {/* Card Section 2: Customer & Schedule */}
          <div style={{ padding: '14px 16px', borderRadius: '12px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
            <div style={{ fontSize: '0.86rem', fontWeight: 700, marginBottom: '12px', color: 'var(--text-primary)' }}>
              {isKo ? 'Section 2. 최종 고객사 및 희망 일정' : 'Section 2. End Customer & Target Schedule'}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', marginBottom: '12px' }}>
              <div>
                <label style={labelStyle}>
                  {isKo ? '최종 고객사 법인명 (권장 · 개인 성명 입력 금지)' : 'End Customer Legal Entity Name (Corporate Only)'}
                </label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder={isKo ? '예: Precision Machining GmbH' : 'e.g. Precision Machining GmbH'}
                  style={inputStyle}
                />
              </div>
              <div>
                <label style={labelStyle}>
                  {isKo ? '견적 중요도 등급 (Grade) *' : 'Inquiry Priority Grade *'}
                </label>
                <select
                  value={grade}
                  onChange={(e) => setGrade(e.target.value)}
                  style={inputStyle}
                  required
                >
                  <option value="A">{isKo ? 'Grade A — 높음 (수주 유력 / 긴급)' : 'Grade A — High Priority'}</option>
                  <option value="B">{isKo ? 'Grade B — 보통 (일반 검토)' : 'Grade B — Normal Priority'}</option>
                  <option value="C">{isKo ? 'Grade C — 낮음 (초기 문의)' : 'Grade C — Low / Early Inquiry'}</option>
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '12px', marginBottom: '12px' }}>
              <div>
                <label style={labelStyle}>{isKo ? '예상 발주월 (Expected Order) *' : 'Expected Order Month *'}</label>
                <input
                  type="month"
                  value={expectedOrderMonth}
                  onChange={(e) => setExpectedOrderMonth(e.target.value)}
                  style={inputStyle}
                  required
                />
              </div>
              <div>
                <label style={labelStyle}>{isKo ? '희망 납기월 (Required Delivery) *' : 'Required Delivery Month *'}</label>
                <input
                  type="month"
                  value={requiredDeliveryMonth}
                  onChange={(e) => handleDeliveryChange(e.target.value)}
                  style={inputStyle}
                  required
                />
              </div>
              <div>
                <label style={labelStyle}>{isKo ? '예상 매출/인수월 (납기 +2개월 자동)' : 'Expected Sales Month (+2M Auto)'}</label>
                <input
                  type="month"
                  value={expectedSalesMonth}
                  onChange={(e) => {
                    setSalesMonthTouched(true);
                    setExpectedSalesMonth(e.target.value);
                  }}
                  style={inputStyle}
                />
              </div>
            </div>

            <div>
              <label style={labelStyle}>{isKo ? '추가 요청 메모 (선택)' : 'Additional Remarks (Optional)'}</label>
              <textarea
                rows={2}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder={isKo ? '가공 소재, 납기 조건 등 참고사항 (개인 연락처 기입 금지)' : 'Workpiece application or delivery notes (no personal contact info)'}
                style={{ ...inputStyle, resize: 'vertical' }}
              />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', paddingTop: '4px' }}>
            <button type="button" className="btn btn-outline" onClick={onClose} disabled={submitting}>
              {isKo ? '취소' : 'Cancel'}
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting}
              style={{
                background: '#0A1C8F',
                borderColor: '#0A1C8F',
                color: '#fff',
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Send size={15} />
              <span>{submitting ? (isKo ? '제출 중...' : 'Submitting...') : (isKo ? '견적 문의 제출' : 'Submit Inquiry')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
