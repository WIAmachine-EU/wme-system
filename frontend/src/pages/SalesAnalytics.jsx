import React, { useState, useEffect } from 'react';
import { Tooltip, ResponsiveContainer, PieChart, Pie, Cell, ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Legend } from 'recharts';
import { Download, AlertTriangle, Anchor, Box, BarChart2 } from 'lucide-react';

const MODEL_BAR_COLORS = [
  '#74E5F2', '#74E5F2', '#A8E890', '#A8E890', '#FFD369',
  '#FFD369', '#FF8E4F', '#FF597B', '#FF597B', '#FF597B',
  '#FF8E4F', '#FF8E4F', '#FCE38A', '#FCE38A', '#FFD369'
];

const DEALER_DONUT_COLORS = [
  '#00B5AD', // Teal
  '#0F4C75', // Deep Ocean Blue
  '#142D7E', // Royal Navy
  '#C81E4B', // Crimson Berry
  '#EC8C22', // Warm Amber
  '#2BB6A3', // Seafoam Cyan
  '#4B6E8C', // Slate Blue
  '#2B8CE6', // Bright Azure
  '#EF4444', // Coral Red
  '#F5B922', // Golden Yellow
  '#5CD65C', // Fresh Green
  '#56B2C8', // Sky Teal
  '#EBC172', // Soft Sand
  '#7E8CE0', // Periwinkle
  '#93D97C', // Mint Green
  '#9CA3AF', // Cool Gray
  '#8B5CF6', // Violet
  '#F472B6', // Rose
  '#84CC16', // Lime
  '#4F46E5', // Indigo
];

const INITIAL_PLAN_DATA = [
  { month: '1월', plan_eur: 2000000, plan_krw: 31.88, plan_qty: 30, act_eur: 2000000, act_krw: 31.88, act_qty: 31 },
  { month: '2월', plan_eur: 2000000, plan_krw: 31.88, plan_qty: 30, act_eur: 2000000, act_krw: 31.88, act_qty: 32 },
  { month: '3월', plan_eur: 2000000, plan_krw: 31.88, plan_qty: 30, act_eur: 2000000, act_krw: 31.88, act_qty: 30 },
  { month: '4월', plan_eur: 2000000, plan_krw: 31.88, plan_qty: 30, act_eur: 2000000, act_krw: 31.88, act_qty: 30 },
  { month: '5월', plan_eur: 2000000, plan_krw: 31.88, plan_qty: 30, act_eur: 2000000, act_krw: 31.88, act_qty: 32 },
  { month: '6월', plan_eur: 2000000, plan_krw: 31.88, plan_qty: 30, act_eur: 2000000, act_krw: 31.88, act_qty: 30 },
  { month: '7월', plan_eur: 2000000, plan_krw: 31.88, plan_qty: 30, act_eur: 2000000, act_krw: 31.88, act_qty: 31 },
  { month: '8월', plan_eur: 2000000, plan_krw: 31.88, plan_qty: 30, act_eur: null, act_krw: null, act_qty: null },
  { month: '9월', plan_eur: 2000000, plan_krw: 31.88, plan_qty: 30, act_eur: null, act_krw: null, act_qty: null },
  { month: '10월', plan_eur: 2000000, plan_krw: 31.88, plan_qty: 30, act_eur: null, act_krw: null, act_qty: null },
  { month: '11월', plan_eur: 2000000, plan_krw: 31.88, plan_qty: 30, act_eur: null, act_krw: null, act_qty: null },
  { month: '12월', plan_eur: 2000000, plan_krw: 31.88, plan_qty: 30, act_eur: null, act_krw: null, act_qty: null },
];

export default function SalesAnalytics({ isMobileView, isDesktopOptimized }) {
  const [selectedYear1, setSelectedYear1] = useState(String(new Date().getFullYear()));
  const [selectedYear2, setSelectedYear2] = useState(String(new Date().getFullYear()));
  const [hoveredModelIdx, setHoveredModelIdx] = useState(null);
  const [hoveredDealerIdx, setHoveredDealerIdx] = useState(null);
  const [planData, setPlanData] = useState(INITIAL_PLAN_DATA);
  const [planYear, setPlanYear] = useState('2026');
  const [forecastStats, setForecastStats] = useState({
    available_years: [2027, 2026],
    eur_krw_rate: 1594.6,
    kpi: {},
    monthly: [],
    lost_reasons: [],
  });
  const [isEditingKgi, setIsEditingKgi] = useState(false);
  const [statsData, setStatsData] = useState({
    kpi: { total_orders: 0, in_production: 0, in_shipping: 0, wia_available_stock: 0 },
    available_years: [],
    model_distribution: [],
    model_distribution_by_year: {},
    model_total_all: 0,
    model_totals_by_year: {},
    dealer_share: [],
    dealer_share_by_year: {}
  });

  useEffect(() => {
    fetch('/api/stats')
      .then(res => res.json())
      .then(data => {
        const allModelsSorted = (data.model_distribution || [])
          .map(m => ({ model: m.model, count: m.count }))
          .sort((a, b) => b.count - a.count);
        const modelTotalAll = allModelsSorted.reduce((sum, m) => sum + (m.count || 0), 0);

        const rawModelsByYear = data.model_distribution_by_year || {};
        const modelsByYear = {};
        const modelTotalsByYear = {};
        Object.entries(rawModelsByYear).forEach(([yr, list]) => {
          const sorted = (list || [])
            .map(m => ({ model: m.model, count: m.count }))
            .sort((a, b) => b.count - a.count);
          modelTotalsByYear[yr] = sorted.reduce((sum, m) => sum + (m.count || 0), 0);
          modelsByYear[yr] = sorted.slice(0, 20);
        });

        const rawByYear = data.dealer_distribution_by_year || {};
        const byYear = {};
        Object.entries(rawByYear).forEach(([yr, list]) => {
          byYear[yr] = (list || [])
            .map(d => ({ name: d.dealer, value: d.count }))
            .sort((a, b) => b.value - a.value);
        });
        const availableYears = Array.isArray(data.available_years) && data.available_years.length > 0
          ? data.available_years
          : Array.from(new Set([...Object.keys(byYear), ...Object.keys(modelsByYear)])).sort((a, b) => b.localeCompare(a));

        setStatsData({
          kpi: {
            total_orders: data.kpi?.total_orders || 0,
            in_production: data.kpi?.in_production || 0,
            in_shipping: data.kpi?.in_shipping || 0,
            wia_available_stock: data.kpi?.wia_available_stock ?? 0
          },
          available_years: availableYears,
          model_distribution: allModelsSorted.slice(0, 20),
          model_distribution_by_year: modelsByYear,
          model_total_all: modelTotalAll,
          model_totals_by_year: modelTotalsByYear,
          dealer_share: (data.dealer_distribution || []).map(d => ({ name: d.dealer, value: d.count })).sort((a, b) => b.value - a.value),
          dealer_share_by_year: byYear
        });

        const resolveYear = (prev) => {
          if (prev === 'ALL') return prev;
          if (availableYears.length === 0) return 'ALL';
          if (availableYears.includes(prev)) return prev;
          return availableYears[0];
        };
        setSelectedYear1(resolveYear);
        setSelectedYear2(resolveYear);
      })
      .catch(err => console.error("Failed to fetch stats data:", err));
  }, []);

  useEffect(() => {
    fetch(`/api/business-plans?year=${planYear}`)
      .then(res => res.json())
      .then(data => {
        if (data && data.length > 0) {
          const updatedPlan = INITIAL_PLAN_DATA.map((initial) => {
            const found = data.find(d => d.month === initial.month);
            return found ? { ...initial, ...found } : { ...initial, act_eur: null, act_krw: null, act_qty: null };
          });
          setPlanData(updatedPlan);
        } else if (String(planYear) !== '2026') {
          setPlanData(INITIAL_PLAN_DATA.map(initial => ({
            ...initial,
            plan_eur: 2000000,
            plan_krw: 31.89,
            plan_qty: 30,
            act_eur: null,
            act_krw: null,
            act_qty: null,
          })));
        }
      })
      .catch(err => console.error("Failed to fetch KGI data:", err));

    fetch(`/api/v1/inquiries/analytics/forecast?year=${planYear}`)
      .then(res => (res.ok ? res.json() : null))
      .then(fc => {
        if (fc) setForecastStats(fc);
      })
      .catch(err => console.error("Failed to fetch inquiry forecast:", err));
  }, [planYear]);

  const formatNumber = (num) => (num || num === 0) ? num.toLocaleString() : '-';

  const activeEurRate = forecastStats.eur_krw_rate || 1594.6;

  const handlePlanEurChange = (index, value) => {
    const numericValue = value.replace(/[^0-9]/g, '');
    const newEur = numericValue ? Number(numericValue) : 0;
    const newKrw = Number((newEur * activeEurRate / 100000000).toFixed(2));

    const newData = [...planData];
    newData[index] = { ...newData[index], plan_eur: newEur, plan_krw: newKrw };
    setPlanData(newData);
  };

  const handlePlanQtyChange = (index, value) => {
    const numericValue = value.replace(/[^0-9]/g, '');
    const newQty = numericValue ? Number(numericValue) : 0;

    const newData = [...planData];
    newData[index] = { ...newData[index], plan_qty: newQty };
    setPlanData(newData);
  };

  const totalPlanEur = planData.reduce((sum, d) => sum + (d.plan_eur || 0), 0);
  const totalPlanKrw = planData.reduce((sum, d) => sum + (d.plan_krw || 0), 0).toFixed(2);
  const totalPlanQty = planData.reduce((sum, d) => sum + (d.plan_qty || 0), 0);
  const totalActEur = planData.reduce((sum, d) => sum + (d.act_eur || 0), 0);
  const totalActKrw = planData.reduce((sum, d) => sum + (d.act_krw || 0), 0).toFixed(2);
  const totalActQty = planData.reduce((sum, d) => sum + (d.act_qty || 0), 0);

  const currentMonthStr = `${new Date().getMonth() + 1}월`;
  const currentMonthData = planData.find(d => d.month === currentMonthStr) || {};
  const currentPlanEur = currentMonthData.plan_eur || 0;
  const currentActEur = currentMonthData.act_eur || 0;
  const currentPlanQty = currentMonthData.plan_qty || 0;
  const currentActQty = currentMonthData.act_qty || 0;
  const eurRate = currentPlanEur ? ((currentActEur / currentPlanEur) * 100).toFixed(1) : 0;
  const qtyRate = currentPlanQty ? ((currentActQty / currentPlanQty) * 100).toFixed(1) : 0;

  const activeModelDistribution = selectedYear1 === 'ALL'
    ? statsData.model_distribution
    : (statsData.model_distribution_by_year[selectedYear1] || []);
  const activeModelTotal = selectedYear1 === 'ALL'
    ? statsData.model_total_all
    : (statsData.model_totals_by_year[selectedYear1] || 0);
  const maxModelCount = activeModelDistribution.reduce((max, m) => Math.max(max, m.count || 0), 0);
  const activeDealerShare = selectedYear2 === 'ALL'
    ? statsData.dealer_share
    : (statsData.dealer_share_by_year[selectedYear2] || []);
  const dealerTotal = activeDealerShare.reduce((sum, d) => sum + (d.value || 0), 0);
  const yearOptions = statsData.available_years.length > 0
    ? statsData.available_years
    : ['2026', '2025'];

  return (
    <div className="page-body">


      {(!isDesktopOptimized || isMobileView) && (
        <div className="desktop-recommend-banner">
          <AlertTriangle size={22} color="var(--status-production)" style={{ flexShrink: 0, marginTop: '2px' }} />
          <div>
            <div style={{ fontWeight: 700, marginBottom: '4px', color: 'var(--status-production)' }}>
              🖥️ PC 데스크탑 화면(1024px 이상) 권장 안내
            </div>
            <p style={{ lineHeight: 1.5, color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
              현재 페이지는 V8 설계 가이드에 따라 다차원 차트 및 사업계획 테이블을 제공하는 관리자 전용 영역으로, 넓은 데스크탑 환경에 최적화되어 있습니다.
            </p>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '28px', flexWrap: 'wrap', gap: '16px' }}>
        <div style={{ paddingTop: '4px', paddingLeft: '28px' }}>
          <h1 style={{ fontSize: '1.8rem', marginBottom: '4px' }}>관리자용 영업 통계 및 분석 (Sales Analytics)</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem' }}>
            유럽법인의 영업통계 정보를 종합적으로 모니터링합니다.
          </p>
        </div>
        <div>
          <button className="btn btn-primary" onClick={() => window.print()}>
            <Download size={16} />
            <span>보고서 다운로드</span>
          </button>
        </div>
      </div>

      {/* Cards 1~4 */}
      <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
        {/* Card 1 */}
        <div className="glass-card kpi-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="kpi-title">총 발주 대수</span>
            <img src="/assets/card1.png" alt="Card 1" width="32" height="32" />
          </div>
          <div className="kpi-value">{formatNumber(statsData.kpi.total_orders)} <span style={{ fontSize: '1rem', color: 'var(--text-muted)' }}>대</span></div>
        </div>

        {/* Card 2 */}
        <div className="glass-card kpi-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="kpi-title">생산 중 장비</span>
            <img src="/assets/card2.png" alt="Card 2" width="32" height="32" />
          </div>
          <div className="kpi-value" style={{ color: 'var(--status-production)' }}>{formatNumber(statsData.kpi.in_production)} <span style={{ fontSize: '1rem', color: 'var(--text-muted)' }}>대</span></div>
        </div>

        {/* Card 3 */}
        <div className="glass-card kpi-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="kpi-title">운송 중 장비</span>
            <Anchor color="var(--status-ready)" size={24} />
          </div>
          <div className="kpi-value" style={{ color: 'var(--status-ready)' }}>{formatNumber(statsData.kpi.in_shipping)} <span style={{ fontSize: '1rem', color: 'var(--text-muted)' }}>대</span></div>
        </div>

        {/* Card 4 */}
        <div className="glass-card kpi-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="kpi-title">현지 창고 가용 재고 (ATP)</span>
            <Box color="var(--status-stock)" size={24} />
          </div>
          <div className="kpi-value" style={{ color: 'var(--status-stock)' }}>{formatNumber(statsData.kpi.wia_available_stock)} <span style={{ fontSize: '1rem', color: 'var(--text-muted)' }}>대</span></div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(480px, 1fr))', gap: '24px', marginBottom: '24px' }}>
        {/* Card 5 */}
        <div className="glass-card" style={{ padding: '24px', display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '16px', gap: '12px' }}>
            <div>
              <h3 style={{ fontSize: '1.2rem', marginBottom: '4px' }}>기종별 베스트셀러 및 판매 점유율</h3>
              <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                {selectedYear1 === 'ALL'
                  ? '전체 연도 가장 많이 팔린 장비 대수 (최상위 배치)'
                  : `${selectedYear1}년 가장 많이 팔린 장비 대수 (최상위 배치)`}
              </p>
            </div>
            <select
              value={selectedYear1}
              onChange={e => {
                setSelectedYear1(e.target.value);
                setHoveredModelIdx(null);
              }}
              style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', color: 'var(--text-primary)', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '0.85rem', flexShrink: 0 }}
            >
              <option value="ALL">전체 연도</option>
              {yearOptions.map(yr => (
                <option key={yr} value={yr}>{yr}년</option>
              ))}
            </select>
          </div>
          {activeModelDistribution.length === 0 ? (
            <div style={{ flex: 1, minHeight: '280px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
              해당 연도의 발주 데이터가 없습니다.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', paddingTop: '2px' }}>
              {activeModelDistribution.map((entry, index) => {
                const count = entry.count || 0;
                const barRatio = maxModelCount > 0 ? count / maxModelCount : 0;
                const pct = activeModelTotal > 0 ? ((count / activeModelTotal) * 100).toFixed(1) : '0.0';
                const barColor = MODEL_BAR_COLORS[index] || '#FFD369';
                const isHovered = hoveredModelIdx === index;

                return (
                  <div
                    key={`${entry.model}-${index}`}
                    onMouseEnter={() => setHoveredModelIdx(index)}
                    onMouseLeave={() => setHoveredModelIdx(null)}
                    title={`${entry.model}: ${formatNumber(count)}대 (${pct}%)`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '1.5px 4px',
                      borderRadius: '6px',
                      background: isHovered ? 'var(--bg-secondary)' : 'transparent',
                      transition: 'background 0.15s ease',
                      cursor: 'default',
                      minWidth: 0
                    }}
                  >
                    {/* 모델명 (왼쪽 정렬) */}
                    <span
                      style={{
                        width: '108px',
                        flexShrink: 0,
                        textAlign: 'left',
                        fontSize: '12px',
                        fontWeight: isHovered ? 600 : 500,
                        color: 'var(--text-primary)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis'
                      }}
                    >
                      {entry.model}
                    </span>

                    {/* 판매 대수 (그래프 왼쪽 끝) */}
                    <span
                      style={{
                        width: '48px',
                        flexShrink: 0,
                        textAlign: 'right',
                        fontSize: '12px',
                        fontWeight: 600,
                        color: 'var(--text-secondary)',
                        fontVariantNumeric: 'tabular-nums',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      {formatNumber(count)}대
                    </span>

                    {/* 막대 그래프 + 점유율 % (그래프 오른쪽 끝) */}
                    <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <div
                        style={{
                          width: `calc((100% - 54px) * ${barRatio})`,
                          minWidth: count > 0 ? '4px' : '0px',
                          height: '10px',
                          borderRadius: '0 8px 8px 0',
                          backgroundColor: barColor,
                          transition: 'width 0.25s ease',
                          flexShrink: 0
                        }}
                      />
                      <span
                        style={{
                          fontSize: '12px',
                          fontWeight: 600,
                          color: isHovered ? 'var(--text-primary)' : 'var(--text-secondary)',
                          fontVariantNumeric: 'tabular-nums',
                          whiteSpace: 'nowrap',
                          flexShrink: 0
                        }}
                      >
                        {pct}%
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Card 6 */}
        <div className="glass-card" style={{ padding: '24px', display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '18px', gap: '12px' }}>
            <div>
              <h3 style={{ fontSize: '1.2rem', marginBottom: '4px' }}>딜러/지역별 판매 비중</h3>
              <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                {selectedYear2 === 'ALL'
                  ? '전체 연도 총 발주대수 기준 기업별 비중 (%)'
                  : `${selectedYear2}년 총 발주대수 기준 기업별 비중 (%)`}
              </p>
            </div>
            <select
              value={selectedYear2}
              onChange={e => {
                setSelectedYear2(e.target.value);
                setHoveredDealerIdx(null);
              }}
              style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', color: 'var(--text-primary)', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '0.85rem', flexShrink: 0 }}
            >
              <option value="ALL">전체 연도</option>
              {yearOptions.map(yr => (
                <option key={yr} value={yr}>{yr}년</option>
              ))}
            </select>
          </div>

          {activeDealerShare.length === 0 || dealerTotal === 0 ? (
            <div style={{ flex: 1, minHeight: '260px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
              해당 연도의 발주 데이터가 없습니다.
            </div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '24px', flexWrap: 'wrap' }}>
              {/* Donut Chart + Center Total */}
              <div style={{ position: 'relative', width: '196px', height: '196px', flexShrink: 0, margin: isMobileView ? '0 auto' : '0' }}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={activeDealerShare}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={58}
                      outerRadius={92}
                      startAngle={90}
                      endAngle={-270}
                      paddingAngle={0}
                      stroke="none"
                      isAnimationActive={false}
                      onMouseEnter={(_, idx) => setHoveredDealerIdx(idx)}
                      onMouseLeave={() => setHoveredDealerIdx(null)}
                    >
                      {activeDealerShare.map((entry, idx) => (
                        <Cell
                          key={`dealer-slice-${entry.name}`}
                          fill={DEALER_DONUT_COLORS[idx % DEALER_DONUT_COLORS.length]}
                          fillOpacity={hoveredDealerIdx === null || hoveredDealerIdx === idx ? 1 : 0.35}
                          style={{ transition: 'fill-opacity 0.15s ease', cursor: 'pointer' }}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      wrapperStyle={{ zIndex: 20 }}
                      formatter={(value, name) => {
                        const pct = dealerTotal ? ((value / dealerTotal) * 100).toFixed(1) : '0.0';
                        return [`${formatNumber(value)}대 (${pct}%)`, name];
                      }}
                      contentStyle={{
                        borderRadius: '8px',
                        border: '1px solid var(--border-color)',
                        background: 'var(--bg-card)',
                        color: 'var(--text-primary)',
                        fontSize: '0.82rem',
                        boxShadow: '0 4px 12px rgba(0,0,0,0.08)'
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    pointerEvents: 'none',
                    textAlign: 'center',
                    padding: '0 14px'
                  }}
                >
                  <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontWeight: 500 }}>
                    총 발주대수
                  </span>
                  <span style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--text-primary)', lineHeight: 1.2, marginTop: '2px' }}>
                    {formatNumber(dealerTotal)}대
                  </span>
                  <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                    {selectedYear2 === 'ALL' ? '전체' : `${selectedYear2}년`}
                  </span>
                </div>
              </div>

              {/* 2-Column Ranked Dealer Legend */}
              <div
                style={{
                  flex: '1 1 280px',
                  minWidth: 0,
                  display: 'grid',
                  gridTemplateColumns: isMobileView ? '1fr' : 'repeat(2, minmax(0, 1fr))',
                  columnGap: '20px',
                  rowGap: '4px',
                  alignContent: 'start'
                }}
              >
                {activeDealerShare.map((item, idx) => {
                  const pct = dealerTotal ? ((item.value / dealerTotal) * 100).toFixed(1) : '0.0';
                  const color = DEALER_DONUT_COLORS[idx % DEALER_DONUT_COLORS.length];
                  const isHovered = hoveredDealerIdx === idx;
                  return (
                    <div
                      key={item.name}
                      onMouseEnter={() => setHoveredDealerIdx(idx)}
                      onMouseLeave={() => setHoveredDealerIdx(null)}
                      title={`${item.name}: ${formatNumber(item.value)}대 (${pct}%)`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        padding: '3px 6px',
                        borderRadius: '6px',
                        background: isHovered ? 'var(--bg-secondary)' : 'transparent',
                        transition: 'background 0.15s ease',
                        minWidth: 0,
                        cursor: 'default'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                        <span
                          style={{
                            width: '4px',
                            height: '13px',
                            borderRadius: '2px',
                            backgroundColor: color,
                            flexShrink: 0
                          }}
                        />
                        <span
                          style={{
                            fontSize: '0.82rem',
                            color: isHovered ? 'var(--text-primary)' : 'var(--text-secondary)',
                            fontWeight: isHovered ? 600 : 500,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis'
                          }}
                        >
                          {item.name}
                        </span>
                      </div>
                      <span
                        style={{
                          fontSize: '0.82rem',
                          fontWeight: 700,
                          color: 'var(--text-primary)',
                          fontVariantNumeric: 'tabular-nums',
                          flexShrink: 0
                        }}
                      >
                        {pct}%
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Card 6.5: Sales Inquiry Weighted Forecast vs Business Plan */}
      <div className="glass-card" style={{ padding: '24px', marginBottom: '24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <h3 style={{ fontSize: '1.25rem', marginBottom: '4px' }}>
              인콰이어리 가중 매출 예측 vs 사업계획 ({planYear}년 Forecast Pipeline)
            </h3>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', margin: 0 }}>
              확정 실적(Actual) + 등급별 가중 파이프라인(Grade A 80% · B 50% · C 20%)을 결합하여 월별 사업계획 달성 예상치를 사전 예측합니다.
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>예측 기준 연도:</span>
            <select
              value={planYear}
              onChange={e => setPlanYear(e.target.value)}
              style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', color: 'var(--text-primary)', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 700 }}
            >
              {(forecastStats.available_years?.length ? forecastStats.available_years : [2027, 2026]).map(yr => (
                <option key={yr} value={String(yr)}>{yr}년</option>
              ))}
            </select>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: isMobileView ? '1fr' : '2.2fr 1fr', gap: '20px', alignItems: 'stretch' }}>
          <div style={{ background: 'var(--bg-secondary)', borderRadius: '12px', border: '1px solid var(--border-color)', padding: '16px', minHeight: '290px' }}>
            <ResponsiveContainer width="100%" height={270}>
              <ComposedChart
                data={planData.map((p, idx) => {
                  const fm = (forecastStats.monthly || [])[idx] || {};
                  return {
                    month: p.month,
                    plan_eur: Number(p.plan_eur || 0),
                    act_eur: Number(p.act_eur || 0),
                    grade_a: Number(fm.grade_a_weighted_eur || 0),
                    grade_b: Number(fm.grade_b_weighted_eur || 0),
                    grade_c: Number(fm.grade_c_weighted_eur || 0),
                  };
                })}
                margin={{ top: 10, right: 16, left: 8, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
                <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                <YAxis tickFormatter={(v) => `€${(v / 1000000).toFixed(1)}M`} tick={{ fontSize: 11 }} />
                <Tooltip
                  formatter={(val, name) => [`€${formatNumber(Math.round(Number(val || 0)))}`, name]}
                  contentStyle={{ borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-card)' }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="act_eur" stackId="a" name="확정 실적 (Actual)" fill="#0A1C8F" />
                <Bar dataKey="grade_a" stackId="a" name="가중 예측 Grade A (80%)" fill="#10B981" />
                <Bar dataKey="grade_b" stackId="a" name="가중 예측 Grade B (50%)" fill="#3B82F6" />
                <Bar dataKey="grade_c" stackId="a" name="가중 예측 Grade C (20%)" fill="#94A3B8" />
                <Line type="monotone" dataKey="plan_eur" name="사업계획 목표 (Plan)" stroke="#DC2626" strokeWidth={2.3} dot={{ r: 3 }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          <div style={{ background: 'var(--bg-secondary)', borderRadius: '12px', border: '1px solid var(--border-color)', padding: '16px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '12px' }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.95rem', marginBottom: '10px' }}>인콰이어리 파이프라인 요약</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <div style={{ background: 'var(--bg-card)', padding: '10px', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>활성 견적 총액</div>
                  <div style={{ fontWeight: 800, color: '#0A1C8F', fontSize: '0.95rem', marginTop: '2px' }}>
                    €{formatNumber(Math.round(forecastStats.kpi?.total_pipeline_eur || 0))}
                  </div>
                </div>
                <div style={{ background: 'var(--bg-card)', padding: '10px', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>가중 예상 매출</div>
                  <div style={{ fontWeight: 800, color: '#059669', fontSize: '0.95rem', marginTop: '2px' }}>
                    €{formatNumber(Math.round(forecastStats.kpi?.weighted_forecast_eur || 0))}
                  </div>
                </div>
              </div>
            </div>

            <div>
              <div style={{ fontWeight: 700, fontSize: '0.86rem', marginBottom: '6px' }}>실주 사유 (Lost Reason) 분포</div>
              {(!forecastStats.lost_reasons || forecastStats.lost_reasons.length === 0) ? (
                <div style={{ padding: '18px 10px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.8rem', background: 'var(--bg-card)', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                  현재 등록된 실주(LOST) 건이 없습니다.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                  {forecastStats.lost_reasons.map((lr, idx) => (
                    <div key={lr.reason} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '5px 10px', borderRadius: '6px', background: 'var(--bg-card)', fontSize: '0.8rem' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: DEALER_DONUT_COLORS[idx % DEALER_DONUT_COLORS.length] }} />
                        <span>{lr.reason}</span>
                      </span>
                      <strong>{lr.count}건</strong>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Card 7 */}
      <div className="glass-card" style={{ padding: '24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
          <BarChart2 color="var(--accent-purple)" size={24} />
          <h3 style={{ fontSize: '1.3rem' }}>법인 월별 수주실적 및 목표 달성률</h3>
        </div>

        {/* Current Month Progress (Moved to Top) */}
        <div style={{ background: 'var(--bg-secondary)', padding: '24px', borderRadius: '12px', border: '1px solid var(--border-color)', marginBottom: '24px' }}>
          <h4 style={{ fontSize: '1.1rem', margin: 0, marginBottom: '20px' }}>KPI : {currentMonthStr} 실적 및 목표 달성률 상세</h4>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '20px', marginBottom: '24px' }}>
            <div style={{ background: 'var(--bg-card)', padding: '16px', borderRadius: '8px', border: '1px solid var(--border-color)', textAlign: 'center' }}>
              <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>현재 월</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 'bold', marginTop: '4px' }}>{currentMonthStr}</div>
            </div>
            <div style={{ background: 'var(--bg-card)', padding: '16px', borderRadius: '8px', border: '1px solid var(--border-color)', textAlign: 'center' }}>
              <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>현재 실적 (수주액)</div>
              <div style={{ fontSize: '1.2rem', fontWeight: 'bold', color: 'var(--wia-blue-vibrant)', marginTop: '4px' }}>€{formatNumber(currentActEur)}</div>
            </div>
            <div style={{ background: 'var(--bg-card)', padding: '16px', borderRadius: '8px', border: '1px solid var(--border-color)', textAlign: 'center' }}>
              <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>수주 목표 금액</div>
              <div style={{ fontSize: '1.2rem', fontWeight: 'bold', marginTop: '4px' }}>€{formatNumber(currentPlanEur)}</div>
            </div>
            <div style={{ background: 'var(--bg-card)', padding: '16px', borderRadius: '8px', border: '1px solid var(--border-color)', textAlign: 'center' }}>
              <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>현재 수주 대수</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 'bold', color: 'var(--wia-blue-vibrant)', marginTop: '4px' }}>{currentActQty}대</div>
            </div>
            <div style={{ background: 'var(--bg-card)', padding: '16px', borderRadius: '8px', border: '1px solid var(--border-color)', textAlign: 'center' }}>
              <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>수주 목표 수량</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 'bold', marginTop: '4px' }}>{currentPlanQty}대</div>
            </div>
          </div>

          <div style={{ background: 'var(--bg-card)', padding: '20px', borderRadius: '10px', border: '1px solid var(--border-color)' }}>
            <div style={{ marginBottom: '24px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                <span style={{ fontWeight: 600, fontSize: '0.95rem' }}>수주액 달성률 (진행률)</span>
                <span style={{ fontWeight: 700, color: 'var(--wia-blue-vibrant)' }}>{eurRate}%</span>
              </div>
              <div style={{ width: '100%', height: '14px', background: 'var(--bg-secondary)', borderRadius: '7px', overflow: 'hidden', border: '1px solid var(--border-color)' }}>
                <div style={{ width: `${Math.min(eurRate, 100)}%`, height: '100%', background: 'linear-gradient(90deg, var(--wia-blue), var(--wia-blue-light))' }} />
              </div>
            </div>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                <span style={{ fontWeight: 600, fontSize: '0.95rem' }}>수주대수 달성률 (진행률)</span>
                <span style={{ fontWeight: 700, color: 'var(--status-stock)' }}>{qtyRate}%</span>
              </div>
              <div style={{ width: '100%', height: '14px', background: 'var(--bg-secondary)', borderRadius: '7px', overflow: 'hidden', border: '1px solid var(--border-color)' }}>
                <div style={{ width: `${Math.min(qtyRate, 100)}%`, height: '100%', background: 'linear-gradient(90deg, #10b981, #34d399)' }} />
              </div>
            </div>
          </div>
        </div>

        {/* 2026 Table from PDF (Moved to Bottom, 80% Scale applied) */}
        <div style={{ background: 'var(--bg-secondary)', padding: '24px', borderRadius: '12px', border: '1px solid var(--border-color)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
            <h4 style={{ fontSize: '1.1rem', margin: 0 }}>KGI : 유럽법인 사업계획 - {planYear}년</h4>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <span style={{ color: 'var(--text-muted)', fontWeight: 'normal', fontSize: '0.9rem' }}>사업환율 적용: {activeEurRate}원 / EUR</span>
              <button
                className="btn btn-primary"
                style={{ padding: '4px 12px', fontSize: '0.85rem' }}
                onClick={async () => {
                  if (isEditingKgi) {
                    try {
                      await fetch(`/api/business-plans/${planYear}`, {
                        method: 'PUT',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(planData.map(d => ({
                          year: Number(planYear),
                          month: d.month,
                          plan_eur: d.plan_eur,
                          plan_krw: d.plan_krw,
                          plan_qty: d.plan_qty,
                          act_eur: d.act_eur,
                          act_krw: d.act_krw,
                          act_qty: d.act_qty,
                        })))
                      });
                    } catch (error) {
                      console.error('Save error', error);
                      alert('저장에 실패했습니다.');
                    }
                  }
                  setIsEditingKgi(!isEditingKgi);
                }}
              >
                {isEditingKgi ? 'Save' : 'Edit'}
              </button>
            </div>
          </div>

          <div className="data-table-container" style={{ border: '1px solid var(--border-color)', borderRadius: '8px', zoom: 0.8, overflowX: 'auto', background: 'var(--bg-card)' }}>
            <table className="data-table" style={{ fontSize: '0.85rem', minWidth: '1000px', width: '100%', margin: 0 }}>
              <thead>
                <tr>
                  <th style={{ textAlign: 'center', borderRight: '1px solid var(--border-color)' }}>구분</th>
                  <th style={{ textAlign: 'center', borderRight: '1px solid var(--border-color)' }}>단위</th>
                  {planData.map(d => <th key={d.month} style={{ textAlign: 'right' }}>{d.month}</th>)}
                  <th style={{ textAlign: 'right', background: 'rgba(230,0,18,0.05)' }}>총합</th>
                </tr>
              </thead>
              <tbody>
                {/* 사업계획 */}
                <tr>
                  <td rowSpan={3} style={{ textAlign: 'center', fontWeight: 'bold', borderRight: '1px solid var(--border-color)', background: 'var(--bg-secondary)' }}>사업계획</td>
                  <td style={{ borderRight: '1px solid var(--border-color)', background: 'var(--bg-secondary)' }}>유로(EUR)</td>
                  {planData.map((d, i) => (
                    <td key={i} style={{ textAlign: 'right', padding: isEditingKgi ? '4px' : undefined }}>
                      {isEditingKgi ? (
                        <input
                          type="text"
                          value={d.plan_eur || ''}
                          onChange={(e) => handlePlanEurChange(i, e.target.value)}
                          style={{ width: '100%', minWidth: '70px', textAlign: 'right', padding: '4px', border: '1px solid var(--border-color)', borderRadius: '4px', background: 'var(--bg-primary)', color: 'var(--text-primary)' }}
                        />
                      ) : (
                        formatNumber(d.plan_eur)
                      )}
                    </td>
                  ))}
                  <td style={{ textAlign: 'right', fontWeight: 'bold', background: 'rgba(230,0,18,0.05)' }}>{formatNumber(totalPlanEur)}</td>
                </tr>
                <tr>
                  <td style={{ borderRight: '1px solid var(--border-color)', background: 'var(--bg-secondary)' }}>억원(KRW)</td>
                  {planData.map((d, i) => <td key={i} style={{ textAlign: 'right' }}>{d.plan_krw}</td>)}
                  <td style={{ textAlign: 'right', fontWeight: 'bold', background: 'rgba(230,0,18,0.05)' }}>{formatNumber(Number(totalPlanKrw))}</td>
                </tr>
                <tr>
                  <td style={{ borderRight: '1px solid var(--border-color)', background: 'var(--bg-secondary)' }}>대수</td>
                  {planData.map((d, i) => (
                    <td key={i} style={{ textAlign: 'right', padding: isEditingKgi ? '4px' : undefined }}>
                      {isEditingKgi ? (
                        <input
                          type="text"
                          value={d.plan_qty || ''}
                          onChange={(e) => handlePlanQtyChange(i, e.target.value)}
                          style={{ width: '100%', minWidth: '40px', textAlign: 'right', padding: '4px', border: '1px solid var(--border-color)', borderRadius: '4px', background: 'var(--bg-primary)', color: 'var(--text-primary)' }}
                        />
                      ) : (
                        formatNumber(d.plan_qty)
                      )}
                    </td>
                  ))}
                  <td style={{ textAlign: 'right', fontWeight: 'bold', background: 'rgba(230,0,18,0.05)' }}>{formatNumber(totalPlanQty)}</td>
                </tr>
                {/* 법인 실적 */}
                <tr>
                  <td rowSpan={5} style={{ textAlign: 'center', fontWeight: 'bold', borderRight: '1px solid var(--border-color)', background: 'var(--bg-secondary)' }}>법인</td>
                  <td style={{ borderRight: '1px solid var(--border-color)', background: 'var(--bg-secondary)' }}>유로(EUR)</td>
                  {planData.map((d, i) => <td key={i} style={{ textAlign: 'right', color: 'var(--wia-blue-vibrant)' }}>{formatNumber(d.act_eur)}</td>)}
                  <td style={{ textAlign: 'right', fontWeight: 'bold', color: 'var(--wia-blue-vibrant)', background: 'rgba(230,0,18,0.05)' }}>{formatNumber(totalActEur)}</td>
                </tr>
                <tr>
                  <td style={{ borderRight: '1px solid var(--border-color)', background: 'var(--bg-secondary)' }}>억원(KRW)</td>
                  {planData.map((d, i) => <td key={i} style={{ textAlign: 'right', color: 'var(--wia-blue-vibrant)' }}>{d.act_krw}</td>)}
                  <td style={{ textAlign: 'right', fontWeight: 'bold', color: 'var(--wia-blue-vibrant)', background: 'rgba(230,0,18,0.05)' }}>{formatNumber(Number(totalActKrw))}</td>
                </tr>
                <tr>
                  <td style={{ borderRight: '1px solid var(--border-color)', background: 'var(--bg-secondary)' }}>대수</td>
                  {planData.map((d, i) => <td key={i} style={{ textAlign: 'right', color: 'var(--wia-blue-vibrant)' }}>{d.act_qty}</td>)}
                  <td style={{ textAlign: 'right', fontWeight: 'bold', color: 'var(--wia-blue-vibrant)', background: 'rgba(230,0,18,0.05)' }}>{formatNumber(totalActQty)}</td>
                </tr>
                <tr>
                  <td style={{ borderRight: '1px solid var(--border-color)', background: 'var(--bg-secondary)' }}>수주액 달성률(%)</td>
                  {planData.map((d, i) => {
                    if (!d.act_eur || !d.plan_eur) return <td key={i}></td>;
                    const rate = ((d.act_eur / d.plan_eur) * 100).toFixed(1);
                    return <td key={i} style={{ textAlign: 'right', fontWeight: 'bold' }}>{rate}%</td>;
                  })}
                  <td style={{ textAlign: 'right', fontWeight: 'bold', background: 'rgba(230,0,18,0.05)' }}>{totalPlanEur ? ((totalActEur / totalPlanEur) * 100).toFixed(1) : 0}%</td>
                </tr>
                <tr>
                  <td style={{ borderRight: '1px solid var(--border-color)', background: 'var(--bg-secondary)' }}>수주대수 달성률(%)</td>
                  {planData.map((d, i) => {
                    if (!d.act_qty || !d.plan_qty) return <td key={i}></td>;
                    const rate = ((d.act_qty / d.plan_qty) * 100).toFixed(1);
                    return <td key={i} style={{ textAlign: 'right', fontWeight: 'bold' }}>{rate}%</td>;
                  })}
                  <td style={{ textAlign: 'right', fontWeight: 'bold', background: 'rgba(230,0,18,0.05)' }}>{totalPlanQty ? ((totalActQty / totalPlanQty) * 100).toFixed(1) : 0}%</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
