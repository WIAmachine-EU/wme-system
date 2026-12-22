import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Search, MapPin, Clock, Smartphone, Monitor, Ship } from 'lucide-react';
import StepBar from '../../components/StepBar';
import DealerVesselTrackingModal from '../../components/DealerVesselTrackingModal';
import { useStickyTableHeader } from '../../hooks/useStickyTableHeader';

const isTrackCargoLinkedShipment = (shipment) => {
  if (!shipment) return false;
  const tcId = String(shipment.trackcargo_order_id || '').trim();
  if (tcId && !tcId.startsWith('ord_mock_')) return true;
  if (shipment.trackcargo_last_sync || shipment.route_updated_at) return true;
  if (String(shipment.trackcargo_status || '').trim()) return true;
  return false;
};

const getOrderScheduleInfo = (order, shipmentsMap) => {
  const linkedShipment =
    order?.shipment ||
    (shipmentsMap && (shipmentsMap[order?.id] || shipmentsMap[order?.reference_no])) ||
    null;
  const isTracked = isTrackCargoLinkedShipment(linkedShipment);
  const etd = order?.etd || (isTracked ? linkedShipment?.etd : null) || null;
  const eta = (isTracked && linkedShipment?.eta) ? linkedShipment.eta : (order?.eta || null);
  const actual = order?.actual_date || (isTracked ? (linkedShipment?.ata || linkedShipment?.eta) : null) || null;
  return { etd, eta, actual, isTracked };
};

export default function DealerOrders({ isMobileView, dealerCompanyId, dealerCompanyName }) {
  const { t } = useTranslation();
  const { cardRef, toolbarRef } = useStickyTableHeader(!isMobileView);
  const [orders, setOrders] = useState([]);
  const [portCodes, setPortCodes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState('ALL');

  // 선박(주문화물) 추적 팝업 상태
  const [trackingModalOpen, setTrackingModalOpen] = useState(false);
  const [selectedTrackingOrder, setSelectedTrackingOrder] = useState(null);
  const [shipmentsMap, setShipmentsMap] = useState({});

  const handleOpenTrackingModal = (order) => {
    setSelectedTrackingOrder(order);
    setTrackingModalOpen(true);
  };

  const [expandedRows, setExpandedRows] = useState(new Set());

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

  const fetchOrders = async () => {
    setLoading(true);
    try {
      const ordersUrl = dealerCompanyId
        ? `/api/orders?dealer_id=${encodeURIComponent(dealerCompanyId)}&exclude_completed=true`
        : '/api/orders?exclude_completed=true';
      const shipmentsUrl = dealerCompanyId
        ? `/api/shipments?dealer_id=${encodeURIComponent(dealerCompanyId)}&include_all=true`
        : '/api/shipments?include_all=true';

      const [ordersRes, portsRes, shipmentsRes] = await Promise.all([
        fetch(ordersUrl),
        fetch('/api/master-data/port-codes'),
        fetch(shipmentsUrl).catch(() => null)
      ]);

      if (portsRes.ok) {
        setPortCodes(await portsRes.json());
      }

      if (shipmentsRes && shipmentsRes.ok) {
        try {
          const shipmentsData = await shipmentsRes.json();
          const sMap = {};
          if (Array.isArray(shipmentsData)) {
            shipmentsData.forEach(s => {
              if (s.id) sMap[s.id] = s;
              if (s.mbl_no) sMap[s.mbl_no] = s;
              if (s.orders && Array.isArray(s.orders)) {
                s.orders.forEach(o => {
                  if (o.id) sMap[o.id] = s;
                  if (o.reference_no) sMap[o.reference_no] = s;
                });
              }
            });
          }
          setShipmentsMap(sMap);
        } catch (e) {
          console.warn("Failed to parse shipments data:", e);
        }
      }

      if (ordersRes.ok) {
        const data = await ordersRes.json();
        if (Array.isArray(data)) {
          // 백엔드 JWT 기반 RBAC 필터링에 더해 프론트엔드에서도 본인 dealerCompanyId 이중 검증
          const scopedOrders = dealerCompanyId
            ? data.filter(o => Number(o.dealer_company_id) === Number(dealerCompanyId))
            : data;
          setOrders(scopedOrders);
        } else {
          setOrders([]);
        }
      } else {
        setOrders([]);
      }
    } catch (err) {
      console.error("Failed to fetch orders:", err);
      setOrders([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOrders();
  }, [dealerCompanyId]);

  const getStandardPort = (rawPort) => {
    if (!rawPort) return '-';
    if (!portCodes || portCodes.length === 0) return rawPort;
    const lowerRaw = rawPort.toLowerCase().trim();
    const exactMatch = portCodes.find(p => p.port_code.toLowerCase() === lowerRaw);
    if (exactMatch) return exactMatch.port_code;
    const startsMatch = portCodes.find(p => p.port_code.toLowerCase().startsWith(lowerRaw));
    if (startsMatch) return startsMatch.port_code;
    return rawPort;
  };

  const filteredOrders = orders.filter(o => {
    const matchesQuery = o.reference_no.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (o.nc && o.nc.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (o.product_model && o.product_model.model_name.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (o.serial_number && o.serial_number.toLowerCase().includes(searchQuery.toLowerCase()));
    const matchesStatus = selectedStatusFilter === 'ALL' || o.current_status === selectedStatusFilter;
    return matchesQuery && matchesStatus;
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
      case 'po':
        valA = a.reference_no || '';
        valB = b.reference_no || '';
        break;
      case 'sn':
        valA = a.serial_number || '';
        valB = b.serial_number || '';
        break;
      case 'dealer':
        valA = a.dealer_company?.name || '';
        valB = b.dealer_company?.name || '';
        break;
      case 'status': {
        const statusMap = { 'CONFIRMED': 1, 'IN_PRODUCTION': 2, 'SHIPPING': 3, 'ARRIVED': 4, 'IN_STOCK': 5 };
        const rankA = statusMap[a.current_status] || 0;
        const rankB = statusMap[b.current_status] || 0;
        return sortConfig.direction === 'asc' ? rankA - rankB : rankB - rankA;
      }
      case 'port':
        valA = a.destination_port || '';
        valB = b.destination_port || '';
        break;
      case 'eta': {
        const timeA = a.eta ? new Date(a.eta).getTime() : 0;
        const timeB = b.eta ? new Date(b.eta).getTime() : 0;
        return sortConfig.direction === 'asc' ? timeA - timeB : timeB - timeA;
      }
      default:
        return 0;
    }
    const cmp = String(valA).localeCompare(String(valB), undefined, { numeric: true, sensitivity: 'base' });
    return sortConfig.direction === 'asc' ? cmp : -cmp;
  });

  const renderSortHeader = (key, label, width = '12%', align = 'left') => {
    const isSorted = sortConfig.key === key;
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
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: align === 'left' ? 'flex-start' : (align === 'right' ? 'flex-end' : 'center'),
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

      <div style={{ marginBottom: '24px', paddingTop: '4px', paddingLeft: '28px' }}>
        <h1 style={{ fontSize: '1.8rem', marginBottom: '4px' }}>{t('dealer_orders.title')}</h1>
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem' }}>
          {t('dealer_orders.subtitle')}
        </p>
      </div>

      <div ref={cardRef} className="glass-card no-hover-bg" style={{ padding: isMobileView ? '20px' : '28px', marginBottom: '32px' }}>
        <div ref={toolbarRef} className="sticky-freeze-toolbar">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
          <div>
            <h2 style={{ fontSize: '1.3rem', display: 'flex', alignItems: 'center', gap: '10px', margin: 0 }}>
              {t('dealer_orders.pipeline_title')}
            </h2>
          </div>

          <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap', width: isMobileView ? '100%' : 'auto' }}>
            <div style={{ position: 'relative', flex: isMobileView ? 1 : 'none' }}>
              <Search size={16} color="var(--text-muted)" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
              <input
                type="text"
                placeholder={t('dealer_orders.search_placeholder')}
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                style={{
                  background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-primary)',
                  padding: '8px 14px 8px 36px', borderRadius: '10px', fontSize: '0.85rem', width: isMobileView ? '100%' : '240px'
                }}
              />
            </div>

            <select
              value={selectedStatusFilter}
              onChange={e => setSelectedStatusFilter(e.target.value)}
              style={{
                background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-primary)',
                padding: '8px 14px', borderRadius: '10px', fontSize: '0.85rem', cursor: 'pointer', flex: isMobileView ? 1 : 'none'
              }}
            >
              <option value="ALL">{t('dashboard.status_all_filter')}</option>
              <option value="CONFIRMED">{t('dashboard.status_confirmed')}</option>
              <option value="IN_PRODUCTION">{t('dashboard.status_in_production')}</option>
              <option value="SHIPPING">{t('dashboard.status_shipping')}</option>
              <option value="ARRIVED">{t('dashboard.status_arrived')}</option>
              <option value="IN_STOCK">{t('dashboard.status_in_stock')}</option>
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
                padding: '8px 14px', borderRadius: '10px', fontSize: '0.85rem', cursor: 'pointer', outline: 'none',
                flex: isMobileView ? 1 : 'none'
              }}
              title={t('common.sort_by', '정렬 기준')}
            >
              <option value="">{t('common.sort_default', '기본 정렬')}</option>
              <option value="model_asc">{t('dealer_orders.header_model')} ▲ {t('common.sort_asc', '(오름차순)')}</option>
              <option value="model_desc">{t('dealer_orders.header_model')} ▼ {t('common.sort_desc', '(내림차순)')}</option>
              <option value="po_asc">{t('dealer_orders.header_po_sn')} ▲</option>
              <option value="po_desc">{t('dealer_orders.header_po_sn')} ▼</option>
              <option value="dealer_asc">{t('dealer_orders.header_dealer')} ▲</option>
              <option value="dealer_desc">{t('dealer_orders.header_dealer')} ▼</option>
              <option value="status_asc">{t('dealer_orders.header_status')} ▲ {t('common.sort_stage_early', '(초기단계순)')}</option>
              <option value="status_desc">{t('dealer_orders.header_status')} ▼ {t('common.sort_stage_late', '(완료단계순)')}</option>
              <option value="port_asc">{t('dealer_orders.header_port')} ▲</option>
              <option value="port_desc">{t('dealer_orders.header_port')} ▼</option>
              <option value="eta_asc">ETA ▲ {t('common.sort_earliest', '(빠른순)')}</option>
              <option value="eta_desc">ETA ▼ {t('common.sort_latest', '(늦은순)')}</option>
            </select>
          </div>
        </div>
        </div>

        {isMobileView ? (
          <div className="mobile-cards-grid">
            {loading ? (
              <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>{t('dealer_orders.loading', 'Loading data...')}</div>
            ) : sortedOrders.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>{t('dealer_orders.no_orders', 'No order history available.')}</div>
            ) : (
              sortedOrders.map(order => (
                <div key={order.id} className="mobile-order-card" onClick={() => toggleRow(order.id)} style={{ cursor: 'pointer' }}>
                  <div
                    className="mobile-order-header"
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      gap: '6px',
                      marginBottom: '12px'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {order.product_model ? order.product_model.model_name : 'Unknown Model'}
                      </span>
                      <span style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>/</span>
                      <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)', background: 'var(--bg-input)', padding: '1px 7px', borderRadius: '4px', border: '1px solid var(--border-color)' }}>
                        {order.nc || '-'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '0.95rem' }}>
                      <span style={{ fontWeight: 700, color: 'var(--accent-cyan)' }}>
                        {order.reference_no || '-'}
                      </span>
                      <span style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>/</span>
                      <span style={{ fontWeight: 500, color: 'var(--text-secondary)' }}>
                        {order.serial_number || '-'}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.95rem', color: 'var(--text-primary)', fontWeight: 600 }}>
                      {order.dealer_company ? order.dealer_company.name : (dealerCompanyName || '-')}
                    </div>
                  </div>

                  <div style={{ marginBottom: '12px' }} onClick={e => e.stopPropagation()}>
                    <StepBar currentStatus={order.current_status} isMobile={isMobileView} />
                  </div>

                  <div className="mobile-order-meta" style={{ flexDirection: 'column', gap: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <MapPin size={15} color="var(--accent-cyan)" />
                      <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{t('dealer_orders.current_location')}</span>
                      <span>{order.physical_location || '-'}</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Clock size={15} color="var(--accent-blue)" />
                      <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{t('dealer_orders.eta')}</span>
                      {(() => {
                        const sched = getOrderScheduleInfo(order, shipmentsMap);
                        return (
                          <span style={{ color: 'var(--accent-blue)', fontWeight: 600 }}>
                            {sched.eta ? new Date(sched.eta).toLocaleDateString() : '-'}
                          </span>
                        );
                      })()}
                    </div>
                  </div>

                  {/* 모바일 화물추적 버튼 */}
                  <div style={{ marginTop: '12px' }} onClick={e => e.stopPropagation()}>
                    <button
                      type="button"
                      className="cargo-tracking-btn-mobile"
                      onClick={() => handleOpenTrackingModal(order)}
                      title={t('dealer_orders.cargo_tracking_btn', '화물추적')}
                    >
                      <img
                        src="/gemini-svg.svg"
                        alt="Cargo Tracking"
                        style={{ width: '22px', height: '22px', display: 'block', objectFit: 'contain' }}
                      />
                    </button>
                  </div>

                  {expandedRows.has(order.id) && (
                    <div style={{ marginTop: '12px', paddingTop: '12px', borderTop: '1px dashed var(--border-color)', display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '0.85rem', color: 'var(--text-secondary)' }} onClick={e => e.stopPropagation()}>
                      <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '90px' }}>{t('menu1.order_date', 'Order Date')}:</strong> <span>{order.dealer_order_date ? new Date(order.dealer_order_date).toLocaleDateString() : '-'}</span></div>
                      <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '90px' }}>{t('menu1.dealer_order_no', 'Dealer Order No')}:</strong> <span>{order.dealer_order_no || '-'}</span></div>
                      <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '90px' }}>S/O:</strong> <span>{order.so_no || '-'}</span></div>
                      <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '90px' }}>Spec:</strong> <span>{order.detail_spec || 'T/F, CC(S-H)+B, 20BAR, B/I, P/C, Q(A)'}</span></div>
                      <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '90px' }}>Incoterms:</strong> <span>{order.incoterms || '-'}</span></div>
                      <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '90px' }}>ETD / ETA:</strong> <span>{order.etd ? new Date(order.etd).toLocaleDateString() : '-'} / {order.eta ? new Date(order.eta).toLocaleDateString() : '-'}</span></div>
                      <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '90px' }}>Vessel:</strong> <span>{order.vessel || '-'}</span></div>
                      <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '90px' }}>Remark:</strong> <span>{order.remark || '-'}</span></div>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        ) : (
          <div className="data-table-container full-bleed sticky-freeze-table">
            <table className="data-table">
              <thead>
                <tr>
                  <th
                    style={{ width: '3%', textAlign: 'left', fontWeight: 'bold', cursor: 'pointer', userSelect: 'none' }}
                    onClick={() => setSortConfig({ key: null, direction: 'asc' })}
                    title="기본 순서로 리셋"
                  >
                    *
                  </th>
                  {renderSortHeader('model', t('dealer_orders.header_model'), '12%', 'left')}
                  {renderSortHeader('po', t('dealer_orders.header_po_sn'), '15%', 'left')}
                  {renderSortHeader('dealer', t('dealer_orders.header_dealer'), '12%', 'left')}
                  {renderSortHeader('status', t('dealer_orders.header_status'), '35%', 'center')}
                  {renderSortHeader('port', t('dealer_orders.header_port'), '13%', 'left')}
                  <th style={{ width: '10%', textAlign: 'center', fontWeight: 'bold' }}>
                    {t('dealer_orders.header_tracking', '화물추적')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={7} style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>{t('dealer_orders.loading', 'Loading data...')}</td></tr>
                ) : sortedOrders.length === 0 ? (
                  <tr><td colSpan={7} style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>{t('dealer_orders.no_orders', 'No order history available.')}</td></tr>
                ) : (
                  sortedOrders.map((order, index) => {
                    const showSchedule = !['CONFIRMED', 'IN_PRODUCTION'].includes(order.current_status);
                    return (
                      <React.Fragment key={order.id}>
                        <tr
                          onClick={() => toggleRow(order.id)}
                          style={{ cursor: 'pointer', transition: 'background-color 0.2s' }}
                          onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--bg-secondary)'}
                          onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                        >
                          <td style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '12px', paddingTop: '12px' }}>
                            <div style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>{index + 1}</div>
                          </td>
                          <td style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '12px', paddingTop: '12px' }}>
                            <div style={{ fontWeight: 600 }}>{order.product_model ? order.product_model.model_name : 'Unknown Model'}</div>
                          </td>
                          <td style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '12px', paddingTop: '12px' }}>
                            <div style={{ fontWeight: 600 }}>
                              {order.reference_no || 'F26-88-30'}
                            </div>
                            <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                              {order.serial_number || 'G8888-8888'}
                            </div>
                          </td>
                          <td style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '12px', paddingTop: '12px' }}>
                            <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                              {order.dealer_company ? order.dealer_company.name : (dealerCompanyName || '-')}
                            </div>
                          </td>
                          <td style={{ textAlign: 'center', borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '12px', paddingTop: '12px' }}>
                            <StepBar currentStatus={order.current_status} />
                          </td>
                          <td style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '12px', paddingTop: '12px' }}>
                            <div style={{ fontSize: '0.85rem', fontWeight: 500 }}>{getStandardPort(order.destination_port)}</div>
                            {showSchedule && (() => {
                              const sched = getOrderScheduleInfo(order, shipmentsMap);
                              return (
                                <>
                                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
                                    ETD: {sched.etd ? new Date(sched.etd).toLocaleDateString() : '-'}
                                  </div>
                                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                                    ETA: {sched.eta ? new Date(sched.eta).toLocaleDateString() : '-'}
                                  </div>
                                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                                    Actual: {sched.actual ? new Date(sched.actual).toLocaleDateString() : '-'}
                                  </div>
                                </>
                              );
                            })()}
                          </td>
                          {/* 화물추적 액션 컬럼 */}
                          <td 
                            style={{ 
                              textAlign: 'center', 
                              borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', 
                              paddingBottom: '12px', 
                              paddingTop: '12px' 
                            }} 
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              className="cargo-tracking-btn"
                              onClick={() => handleOpenTrackingModal(order)}
                              title={t('dealer_orders.cargo_tracking_btn', '화물추적')}
                            >
                              <img
                                src="/gemini-svg.svg"
                                alt="Cargo Tracking"
                                style={{ width: '22px', height: '22px', display: 'block', objectFit: 'contain' }}
                              />
                            </button>
                          </td>
                        </tr>
                        {expandedRows.has(order.id) && (
                          <tr>
                            <td colSpan={7} style={{ backgroundColor: 'var(--bg-card)', paddingTop: '8px', borderTop: '1px dashed var(--border-color)', paddingBottom: '16px', borderBottom: '1px solid var(--border-color)' }}>
                              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px', paddingLeft: '8px' }}>
                                <div style={{
                                  fontSize: '0.8rem',
                                  color: 'var(--text-secondary)',
                                  lineHeight: '1.8',
                                  textAlign: 'left',
                                  paddingLeft: '16px',
                                  borderLeft: '3px solid var(--wia-blue)',
                                }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '32px', flexWrap: 'wrap' }}>
                                    <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '100px' }}>{t('menu1.order_date', 'Order Date')}:</span> {order.dealer_order_date ? new Date(order.dealer_order_date).toLocaleDateString() : '-'}</div>
                                    <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '100px' }}>{t('menu1.dealer_order_no', 'Dealer Order No')}:</span> {order.dealer_order_no || '-'}</div>
                                  </div>
                                  <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '100px' }}>NC:</span> {order.nc || 'F0iP'}</div>
                                  <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '100px' }}>S/O:</span> {order.so_no || '-'}</div>
                                  <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '100px' }}>Spec:</span> {order.detail_spec || 'T/F, CC(S-H)+B, 20BAR, B/I, P/C, Q(A)'}</div>
                                </div>

                                <div style={{
                                  fontSize: '0.8rem',
                                  color: 'var(--text-secondary)',
                                  lineHeight: '1.8',
                                  textAlign: 'left',
                                  paddingLeft: '16px',
                                  borderLeft: '3px solid var(--wia-blue)',
                                }}>
                                  <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '100px' }}>Incoterms:</span> {order.incoterms || '-'}</div>
                                  <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '100px' }}>ETD / ETA:</span> {showSchedule ? `${order.etd ? new Date(order.etd).toLocaleDateString() : '-'} / ${order.eta ? new Date(order.eta).toLocaleDateString() : '-'}` : '-'}</div>
                                  <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '100px' }}>Vessel:</span> {order.vessel || '-'}</div>
                                  <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '100px' }}>Remark:</span> {order.remark || '-'}</div>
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

      {/* 선박(주문화물) 추적 팝업 모달 */}
      <DealerVesselTrackingModal
        isOpen={trackingModalOpen}
        onClose={() => setTrackingModalOpen(false)}
        selectedOrder={selectedTrackingOrder}
        timelineOrders={sortedOrders}
        shipmentsMap={shipmentsMap}
      />

      <style>{`
        .cargo-tracking-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 38px;
          height: 36px;
          padding: 0;
          border-radius: 8px;
          background-color: #ffffff !important;
          border: 1px solid #d1d5db;
          box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
          cursor: pointer;
          transition: all 0.2s ease;
          box-sizing: border-box;
        }
        .cargo-tracking-btn:hover {
          border: 2px solid rgb(10, 28, 143) !important;
          box-shadow: 0 2px 8px rgba(10, 28, 143, 0.2) !important;
          transform: translateY(-1px);
        }
        .cargo-tracking-btn-mobile {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 100%;
          height: 38px;
          padding: 0;
          border-radius: 8px;
          background-color: #ffffff !important;
          border: 1px solid #d1d5db;
          box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
          cursor: pointer;
          transition: all 0.2s ease;
          box-sizing: border-box;
        }
        .cargo-tracking-btn-mobile:hover {
          border: 2px solid rgb(10, 28, 143) !important;
          box-shadow: 0 2px 8px rgba(10, 28, 143, 0.2) !important;
        }
      `}</style>
    </div>
  );
}
