import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Search, Package } from 'lucide-react';
import { useStickyTableHeader } from '../../hooks/useStickyTableHeader';
import {
  PackingValueBadge,
  getPackingHighlight,
} from '../../components/PackingStatusBadge';

const KNOWN_STOCK_TYPES = ['AVAILABLE', 'RESERVED', 'RENTAL', 'SHOWROOM', 'PROMOTION'];

const normalizeStockType = (rawType) => {
  const normalized = String(rawType || 'AVAILABLE').trim().toUpperCase();
  return normalized || 'AVAILABLE';
};

export default function DealerInventory({ isMobileView }) {
  const { t, i18n } = useTranslation();
  const isKo = !i18n?.language || String(i18n.language).toLowerCase().startsWith('ko');
  const { cardRef, toolbarRef } = useStickyTableHeader(!isMobileView);
  const [orders, setOrders] = useState([]);
  const [portCodes, setPortCodes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [stockTypeFilter, setStockTypeFilter] = useState('ALL');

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

  const fetchInventory = async () => {
    setLoading(true);
    try {
      const [ordersRes, portsRes] = await Promise.all([
        fetch('/api/orders?is_corporate_stock=true'),
        fetch('/api/master-data/port-codes')
      ]);
      const data = await ordersRes.json();
      if (Array.isArray(data)) {
        // WIA 재고리스트는 유럽법인 가용재고(F번호) 중 딜러주문(DEALER_ORDER)이 아닌 항목만 노출
        setOrders(
          data.filter((o) => {
            const ref = String(o.reference_no || '').trim().toUpperCase();
            const sType = normalizeStockType(o.stock_type);
            return ref.startsWith('F') && o.is_corporate_stock !== false && sType !== 'DEALER_ORDER';
          })
        );
      }
      setPortCodes(await portsRes.json());
    } catch (err) {
      console.error("Failed to fetch inventory:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchInventory();
  }, []);

  const handleEmailRequest = (e, order, requestType) => {
    if (e && e.stopPropagation) e.stopPropagation();
    const modelName = order.product_model ? order.product_model.model_name : 'Unknown';
    const nc = order.nc || 'F0iP';
    const po = order.reference_no || '-';
    const sn = order.serial_number || 'N/A';
    const email = "jypark@hyundai-wia.de";

    const isOrder = requestType === 'Order';
    const requestLabel = isOrder ? 'an 𝗢𝗿𝗱𝗲𝗿' : 'a 𝗥𝗲𝘀𝗲𝗿𝘃𝗲';
    const subject = `[Stock ${requestType} Request] Model: ${modelName} / ${po}`;
    const body = `Hello,\n\nI would like to request ${requestLabel} for the following inventory machine:\n\n[Stock]\n- Model: ${modelName}\n- NC: ${nc}\n- P/O: ${po}\n- S/N: ${sn}\n\nPlease let me know the next steps.\n\nThank you.`;

    window.location.href = `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };

  const formatExpiryDateMMM = (dateVal) => {
    if (!dateVal) return '-';
    const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    const str = String(dateVal);
    const match = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
      const [, yyyy, mm, dd] = match;
      const mIdx = parseInt(mm, 10) - 1;
      if (mIdx >= 0 && mIdx < 12) return `${yyyy}.${months[mIdx]}.${dd}`;
    }
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return '-';
    return `${d.getFullYear()}.${months[d.getMonth()]}.${String(d.getDate()).padStart(2, '0')}`;
  };

  const formatReservationPeriod = (startDate, endDate) => {
    if (!startDate && !endDate) return '-';
    const startStr = startDate ? formatExpiryDateMMM(startDate) : '';
    const endStr = endDate ? formatExpiryDateMMM(endDate) : '';
    if (startStr && endStr) return `${startStr} ~ ${endStr}`;
    if (endStr) return `~ ${endStr}`;
    return `${startStr} ~`;
  };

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
    const query = searchQuery.toLowerCase();
    const matchesQuery = (o.reference_no && o.reference_no.toLowerCase().includes(query)) ||
                         (o.nc && o.nc.toLowerCase().includes(query)) ||
                         (o.product_model && o.product_model.model_name && o.product_model.model_name.toLowerCase().includes(query)) ||
                         (o.serial_number && o.serial_number.toLowerCase().includes(query)) ||
                         (o.packing_date && o.packing_date.toLowerCase().includes(query));

    if (stockTypeFilter !== 'ALL') {
      const sType = normalizeStockType(o.stock_type);
      if (sType !== stockTypeFilter) return false;
    }

    return matchesQuery;
  });

  // 정렬 (Sorting) 상태 및 처리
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
      case 'detail_spec':
        valA = a.detail_spec || '';
        valB = b.detail_spec || '';
        break;
      case 'progress': {
        const statusMap = { CONFIRMED: 1, IN_PRODUCTION: 2, SHIPPING: 3, ARRIVED: 4, IN_STOCK: 5 };
        const rankA = statusMap[String(a.current_status || '').toUpperCase()] || 0;
        const rankB = statusMap[String(b.current_status || '').toUpperCase()] || 0;
        return sortConfig.direction === 'asc' ? rankA - rankB : rankB - rankA;
      }
      case 'eta': {
        const timeA = a.eta ? new Date(a.eta).getTime() : 0;
        const timeB = b.eta ? new Date(b.eta).getTime() : 0;
        return sortConfig.direction === 'asc' ? timeA - timeB : timeB - timeA;
      }
      case 'port':
        valA = getStandardPort(a.destination_port) || '';
        valB = getStandardPort(b.destination_port) || '';
        break;
      case 'stock_type':
        valA = normalizeStockType(a.stock_type);
        valB = normalizeStockType(b.stock_type);
        break;
      default:
        return 0;
    }

    const cmp = String(valA).localeCompare(String(valB), undefined, { numeric: true, sensitivity: 'base' });
    return sortConfig.direction === 'asc' ? cmp : -cmp;
  });

  const renderSortHeader = (key, label, width = '10%', align = 'left', extraStyle = {}) => {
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
          whiteSpace: 'nowrap',
          ...extraStyle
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

  // 주문/배송현황 P/O 기준 '진행상황' 단계 라벨
  const getOrderProgressLabel = (currentStatus) => {
    if (!currentStatus) return '-';
    const key = String(currentStatus).toUpperCase();
    return t(`stepbar.${key.toLowerCase()}`, currentStatus);
  };

  // 공백 없는 쉼표 구분 옵션상세 문자열도 쉼표 뒤에서 자연스럽게 줄바꿈되도록 <wbr /> 삽입
  const renderWrappableSpec = (rawSpec) => {
    const text = rawSpec || 'T/F, CC(S-H)+B, 20BAR, B/I, P/C, Q(A)';
    const parts = String(text).split(/(,(?!\s))/);
    if (parts.length <= 1) return text;
    return parts.map((part, idx) => (
      <React.Fragment key={idx}>
        {part}
        {part === ',' && <wbr />}
      </React.Fragment>
    ));
  };

  const renderStatusBadge = (order, badgeWidth = '72px', align = 'center') => {
    const sType = normalizeStockType(order.stock_type);

    if (sType === 'AVAILABLE') {
      return (
        <span className="status-badge" style={{ background: 'hsla(142, 76%, 46%, 0.2)', color: 'var(--status-stock)', width: badgeWidth, margin: align === 'center' ? '0 auto' : undefined, justifyContent: 'center', fontSize: '11px' }}>
          {t('menu2.type_available', '판매가능')}
        </span>
      );
    }

    if (sType === 'RESERVED') {
      return (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: align === 'end' ? 'flex-end' : (align === 'left' ? 'flex-start' : 'center'), gap: '2px' }}>
          <span className="status-badge" style={{ background: 'hsla(262, 83%, 58%, 0.16)', color: '#7c3aed', width: badgeWidth, margin: align === 'center' ? '0 auto' : undefined, justifyContent: 'center', fontSize: '11px' }}>
            {t('menu2.type_reserved', '예약')}
          </span>
          {order.reservation_expiry_date && (
            <span style={{ fontSize: align === 'end' ? '10px' : '9.5px', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
              {t('menu2.label_expire', '만료')}: {formatExpiryDateMMM(order.reservation_expiry_date)}
            </span>
          )}
        </div>
      );
    }

    if (sType === 'DEALER_ORDER') {
      return (
        <span className="status-badge" style={{ background: 'hsla(200, 76%, 46%, 0.2)', color: 'var(--accent-cyan)', width: badgeWidth, margin: align === 'center' ? '0 auto' : undefined, justifyContent: 'center', fontSize: '11px' }}>
          {t('menu2.type_dealer_order', '딜러주문')}
        </span>
      );
    }

    if (sType === 'RENTAL') {
      return (
        <span className="status-badge" style={{ background: 'hsla(45, 93%, 58%, 0.2)', color: 'var(--status-production)', width: badgeWidth, margin: align === 'center' ? '0 auto' : undefined, justifyContent: 'center', fontSize: '11px' }}>
          {t('menu2.type_rental', '임대')}
        </span>
      );
    }

    if (sType === 'SHOWROOM') {
      return (
        <span className="status-badge" style={{ background: 'hsla(280, 80%, 60%, 0.2)', color: 'var(--accent-purple)', width: badgeWidth, margin: align === 'center' ? '0 auto' : undefined, justifyContent: 'center', fontSize: '11px' }}>
          {t('menu2.type_showroom', '전시')}
        </span>
      );
    }

    if (sType === 'PROMOTION') {
      return (
        <span className="status-badge" style={{ background: 'hsla(340, 82%, 52%, 0.2)', color: 'var(--accent-pink)', width: badgeWidth, margin: align === 'center' ? '0 auto' : undefined, justifyContent: 'center', fontSize: '11px' }}>
          {t('menu2.type_promotion', '프로모션')}
        </span>
      );
    }

    return (
      <span className="status-badge" style={{ background: 'var(--bg-secondary)', color: 'var(--text-secondary)', width: badgeWidth, margin: align === 'center' ? '0 auto' : undefined, justifyContent: 'center', fontSize: '11px' }}>
        {sType}
      </span>
    );
  };

  return (
    <div className="page-body">
      <div style={{ marginBottom: '24px', paddingTop: '4px', paddingLeft: '28px' }}>
        <h1 style={{ fontSize: '1.8rem', marginBottom: '4px' }}>{t('menu2.page_title')}</h1>
        {t('menu2.page_desc', '') && (
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem' }}>
            {t('menu2.page_desc', '')}
          </p>
        )}
      </div>

      <div ref={cardRef} className="glass-card no-hover-bg" style={{ padding: '28px', marginBottom: '32px' }}>
        <div ref={toolbarRef} className="sticky-freeze-toolbar">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
          <div>
            <h2 style={{ fontSize: '1.3rem', display: 'flex', alignItems: 'center', gap: '10px', margin: 0 }}>
              <Package size={20} color="var(--status-stock)" />
              <span>{t('menu2.inventory_list_title')}</span>
            </h2>
          </div>

          <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ position: 'relative' }}>
              <Search size={16} color="var(--text-muted)" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
              <input
                type="text"
                placeholder={t('menu2.search_placeholder', '검색')}
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                style={{
                  background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-primary)',
                  padding: '8px 14px 8px 36px', borderRadius: '10px', fontSize: '0.85rem', width: '240px'
                }}
              />
            </div>
            <select
              value={stockTypeFilter}
              onChange={e => setStockTypeFilter(e.target.value)}
              style={{
                background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-primary)',
                padding: '8px 14px', borderRadius: '10px', fontSize: '0.85rem', cursor: 'pointer'
              }}
            >
              <option value="ALL">{t('menu2.filter_all', '전체 상태 조회')}</option>
              <option value="AVAILABLE">{t('menu2.type_available', '판매가능')}</option>
              <option value="RESERVED">{t('menu2.type_reserved', '예약')}</option>
              <option value="RENTAL">{t('menu2.type_rental', '임대')}</option>
              <option value="SHOWROOM">{t('menu2.type_showroom', '전시')}</option>
              <option value="PROMOTION">{t('menu2.type_promotion', '프로모션')}</option>
            </select>
            <select
              value={sortConfig.key ? `${sortConfig.key}_${sortConfig.direction}` : ""}
              onChange={e => {
                if (!e.target.value) {
                  setSortConfig({ key: null, direction: 'asc' });
                } else {
                  const lastUnderscore = e.target.value.lastIndexOf('_');
                  const key = e.target.value.slice(0, lastUnderscore);
                  const direction = e.target.value.slice(lastUnderscore + 1);
                  setSortConfig({ key, direction });
                }
              }}
              style={{
                background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-primary)',
                padding: '8px 14px', borderRadius: '10px', fontSize: '0.85rem', cursor: 'pointer'
              }}
              title={t('common.sort_by', '정렬 기준')}
            >
              <option value="">{t('common.sort_default', '기본 정렬')}</option>
              <option value="model_asc">{t('menu2.header_model', '모델')} ▲ {t('common.sort_asc', '(오름차순)')}</option>
              <option value="model_desc">{t('menu2.header_model', '모델')} ▼ {t('common.sort_desc', '(내림차순)')}</option>
              <option value="nc_asc">{t('menu2.header_nc', 'NC')} ▲</option>
              <option value="nc_desc">{t('menu2.header_nc', 'NC')} ▼</option>
              <option value="sn_asc">{t('menu2.header_sn', 'S/N')} ▲</option>
              <option value="sn_desc">{t('menu2.header_sn', 'S/N')} ▼</option>
              <option value="po_asc">{t('menu2.header_po', '발주번호')} ▲</option>
              <option value="po_desc">{t('menu2.header_po', '발주번호')} ▼</option>
              <option value="detail_spec_asc">{t('menu2.header_detailspec', '옵션 상세')} ▲</option>
              <option value="detail_spec_desc">{t('menu2.header_detailspec', '옵션 상세')} ▼</option>
              <option value="progress_asc">{t('menu2.header_progress', '진행상황')} ▲ {t('common.sort_stage_early', '(초기단계순)')}</option>
              <option value="progress_desc">{t('menu2.header_progress', '진행상황')} ▼ {t('common.sort_stage_late', '(완료단계순)')}</option>
              <option value="eta_asc">{t('menu2.header_eta', '도착일정')} ▲ {t('common.sort_earliest', '(빠른순)')}</option>
              <option value="eta_desc">{t('menu2.header_eta', '도착일정')} ▼ {t('common.sort_latest', '(늦은순)')}</option>
              <option value="port_asc">{t('menu2.header_port', '도착지')} ▲</option>
              <option value="port_desc">{t('menu2.header_port', '도착지')} ▼</option>
              <option value="stock_type_asc">{t('menu2.header_status', '상태')} ▲</option>
              <option value="stock_type_desc">{t('menu2.header_status', '상태')} ▼</option>
            </select>
          </div>
        </div>
        </div>

        {isMobileView ? (
          <div className="mobile-cards-grid">
            {loading ? (
              <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>{t('common.loading', 'Loading data...')}</div>
            ) : sortedOrders.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>{t('dealer_dashboard.no_atp')}</div>
            ) : (
              sortedOrders.map((order) => {
                const sType = normalizeStockType(order.stock_type);
                const canRequest = sType === 'AVAILABLE';
                const packingInfo = getPackingHighlight(order.packing_date, order.delivery_request_date, isKo);

                return (
                  <div key={order.id} className="mobile-order-card" onClick={() => toggleRow(order.id)} style={{ cursor: 'pointer' }}>
                    <div className="mobile-order-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <div style={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--text-primary)' }}>
                          {order.product_model ? order.product_model.model_name : 'Unknown Model'}
                        </div>
                        <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', background: 'var(--bg-input)', padding: '2px 6px', borderRadius: '4px', border: '1px solid var(--border-color)' }}>
                          {order.nc || 'F0iP'}
                        </div>
                      </div>
                      <div style={{ fontWeight: 700, color: 'var(--accent-cyan)', fontSize: '0.9rem' }}>
                        {order.reference_no}
                      </div>
                    </div>
                    <div className="mobile-order-meta">
                      <span>{t('menu2.header_progress', '진행상황')}: <strong style={{ color: 'rgb(255, 87, 51)' }}>{getOrderProgressLabel(order.current_status)}</strong></span>
                      <span>ETA: <strong style={{ color: 'var(--text-primary)' }}>{order.eta ? new Date(order.eta).toLocaleDateString() : '-'}</strong></span>
                      <span>Port: <strong style={{ color: 'var(--text-primary)' }}>{getStandardPort(order.destination_port)}</strong></span>
                    </div>

                    <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', lineHeight: 1.4, padding: '10px', background: 'var(--bg-secondary)', borderRadius: '8px' }}>
                      {order.detail_spec || 'T/F, CC(S-H)+B, 20BAR, B/I, P/C, Q(A)'}
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '4px' }}>
                      <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-muted)' }}>S/N: {order.serial_number || '-'}</span>
                      {renderStatusBadge(order, '80px', 'end')}
                    </div>

                    <div style={{ marginTop: '12px' }} onClick={(e) => e.stopPropagation()}>
                      {canRequest ? (
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <button
                            onClick={(e) => handleEmailRequest(e, order, 'Reserve')}
                            className="btn btn-outline"
                            style={{ padding: '8px', fontSize: '0.85rem', flex: 1, borderColor: 'var(--accent-cyan)', color: 'var(--accent-cyan)', fontWeight: 600, textAlign: 'center', justifyContent: 'center' }}
                          >
                            Reserve
                          </button>
                          <button
                            onClick={(e) => handleEmailRequest(e, order, 'Order')}
                            className="btn btn-primary btn-request"
                            style={{ padding: '8px', fontSize: '0.85rem', flex: 1, fontWeight: 600, textAlign: 'center', justifyContent: 'center', background: 'rgb(10, 28, 143)', borderColor: 'rgb(10, 28, 143)', color: '#fff' }}
                          >
                            Order
                          </button>
                        </div>
                      ) : (
                        <div style={{ textAlign: 'center', padding: '8px', background: 'var(--bg-secondary)', borderRadius: '8px', color: 'var(--text-muted)', fontSize: '0.85rem', fontWeight: 600 }}>
                          {t('dealer_promotion.no_apply', '해당없음')}
                        </div>
                      )}
                    </div>

                    {expandedRows.has(order.id) && (
                      <div style={{ marginTop: '12px', paddingTop: '12px', borderTop: '1px dashed var(--border-color)', display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                        <div style={{ display: 'flex', alignItems: 'center' }}><strong style={{ color: 'var(--text-primary)', width: '90px', flexShrink: 0 }}>{t('menu2.detail_packing', '포장예정')}:</strong> <PackingValueBadge packingInfo={packingInfo} fontSize="inherit" /></div>
                        <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '90px', flexShrink: 0 }}>{t('menu2.detail_so', 'S/O 번호')}:</strong> <span>{order.so_no || '-'}</span></div>
                        <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '90px', flexShrink: 0 }}>{t('menu2.detail_remark', 'Remark')}:</strong> <span>{order.remark || '-'}</span></div>
                        <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '90px', flexShrink: 0 }}>{t('menu2.detail_etd_eta', 'ETD / ETA')}:</strong> <span>{order.etd ? new Date(order.etd).toLocaleDateString() : '-'} / {order.eta ? new Date(order.eta).toLocaleDateString() : '-'}</span></div>
                        <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '90px', flexShrink: 0 }}>{t('menu2.detail_vessel', '선박정보')}:</strong> <span>{order.vessel || '-'}</span></div>
                        {sType === 'RESERVED' && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <strong style={{ color: 'var(--text-primary)', width: '90px' }}>{t('menu2.detail_reservation_period', '예약 기간')}:</strong>
                            <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                              {formatReservationPeriod(order.reservation_start_date, order.reservation_expiry_date)}
                            </span>
                          </div>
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
            <table className="data-table inventory-table" style={{ minWidth: '980px' }}>
              <thead>
                <tr>
                  <th
                    style={{ width: '4%', textAlign: 'left', fontWeight: 'bold', cursor: 'pointer', userSelect: 'none' }}
                    onClick={() => setSortConfig({ key: null, direction: 'asc' })}
                    title="기본 순서로 리셋"
                  >
                    {t('menu2.header_no')}
                  </th>
                  {renderSortHeader('model', t('menu2.header_model'), '9.5%', 'left')}
                  {renderSortHeader('nc', t('menu2.header_nc'), '5%', 'left')}
                  {renderSortHeader('sn', t('menu2.header_sn', 'S/N'), '9%', 'left')}
                  {renderSortHeader('po', t('menu2.header_po'), '8%', 'left')}
                  {renderSortHeader('detail_spec', t('menu2.header_detailspec'), '16.5%', 'left', { paddingRight: '20px' })}
                  {renderSortHeader('progress', t('menu2.header_progress', '진행상황'), '8.5%', 'left', { paddingLeft: '12px' })}
                  {renderSortHeader('eta', t('menu2.header_eta'), '8.5%', 'left', { paddingLeft: '8px' })}
                  {renderSortHeader('port', t('menu2.header_port'), '7%', 'left')}
                  {renderSortHeader('stock_type', t('menu2.header_status', '상태'), '9%', 'left')}
                  <th style={{ width: '15%', textAlign: 'left', fontWeight: 'bold', whiteSpace: 'nowrap' }}>
                    {t('menu2.header_request', '요청')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={11} style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>{t('common.loading', 'Loading data...')}</td></tr>
                ) : sortedOrders.length === 0 ? (
                  <tr><td colSpan={11} style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>{t('dealer_dashboard.no_atp')}</td></tr>
                ) : (
                  sortedOrders.map((order, index) => {
                    const sType = normalizeStockType(order.stock_type);
                    const canRequest = sType === 'AVAILABLE';
                    const packingInfo = getPackingHighlight(order.packing_date, order.delivery_request_date, isKo);
                    return (
                      <React.Fragment key={order.id}>
                        <tr
                          onClick={() => toggleRow(order.id)}
                          style={{ cursor: 'pointer', transition: 'background-color 0.2s' }}
                          onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--bg-secondary)'}
                          onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                        >
                          <td style={{ textAlign: 'left', borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '4px', paddingTop: '4px', whiteSpace: 'nowrap' }}>
                            <div style={{ fontWeight: 500, fontSize: '12px' }}>{index + 1}</div>
                          </td>
                          <td style={{ textAlign: 'left', borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '4px', paddingTop: '4px' }}>
                            <div style={{ fontWeight: 600, fontSize: '12px' }}>{order.product_model ? order.product_model.model_name : 'Unknown Model'}</div>
                          </td>
                          <td style={{ textAlign: 'left', borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '4px', paddingTop: '4px' }}>
                            <div style={{ fontSize: '10px' }}>{order.nc || 'F0iP'}</div>
                          </td>
                          <td style={{ textAlign: 'left', borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '4px', paddingTop: '4px' }}>
                            <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', fontFamily: "'SUITE', sans-serif" }}>{order.serial_number || '-'}</div>
                          </td>
                          <td style={{ textAlign: 'left', borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '4px', paddingTop: '4px' }}>
                            <div style={{ fontWeight: 700, color: 'var(--accent-cyan)', fontSize: '12px' }}>{order.reference_no}</div>
                          </td>
                          <td style={{ textAlign: 'left', borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '4px', paddingTop: '4px', paddingRight: '20px' }}>
                            <div className="detail-spec-cell" style={{ fontSize: '10px' }}>{renderWrappableSpec(order.detail_spec)}</div>
                          </td>
                          <td style={{ textAlign: 'left', borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '4px', paddingTop: '4px', paddingLeft: '12px', whiteSpace: 'nowrap' }}>
                            <div style={{ fontSize: '11px', fontWeight: 700, color: 'rgb(255, 87, 51)', textAlign: 'left' }}>
                              {getOrderProgressLabel(order.current_status)}
                            </div>
                          </td>
                          <td style={{ textAlign: 'left', borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '4px', paddingTop: '4px', paddingLeft: '8px', whiteSpace: 'nowrap' }}>
                            <div style={{ fontSize: '10px', fontWeight: order.eta ? 700 : 400 }}>{order.eta ? new Date(order.eta).toLocaleDateString() : '-'}</div>
                          </td>
                          <td style={{ textAlign: 'left', borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '4px', paddingTop: '4px' }}>
                            <div style={{ fontSize: '10px' }}>{getStandardPort(order.destination_port)}</div>
                          </td>
                          <td style={{ textAlign: 'left', borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '4px', paddingTop: '4px' }}>
                            {renderStatusBadge(order, '72px', 'left')}
                          </td>
                          <td style={{ fontSize: '11px', textAlign: 'left', verticalAlign: 'middle', borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '4px', paddingTop: '4px' }}>
                            {canRequest ? (
                              <div style={{ display: 'flex', gap: '4px', justifyContent: 'flex-start', alignItems: 'center', flexWrap: 'wrap' }}>
                                <button
                                  onClick={(e) => handleEmailRequest(e, order, 'Reserve')}
                                  className="btn btn-outline"
                                  style={{ padding: '5px 0', fontSize: '10.5px', width: '58px', borderColor: 'var(--accent-cyan)', color: 'var(--accent-cyan)', textAlign: 'center', justifyContent: 'center', borderRadius: '20px', whiteSpace: 'nowrap' }}
                                >
                                  Reserve
                                </button>
                                <button
                                  onClick={(e) => handleEmailRequest(e, order, 'Order')}
                                  className="btn btn-primary btn-request"
                                  style={{ padding: '5px 0', fontSize: '10.5px', width: '58px', textAlign: 'center', justifyContent: 'center', borderRadius: '20px', background: 'rgb(10, 28, 143)', borderColor: 'rgb(10, 28, 143)', color: '#fff', whiteSpace: 'nowrap' }}
                                >
                                  Order
                                </button>
                              </div>
                            ) : (
                              <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('dealer_promotion.no_apply', '해당없음')}</span>
                            )}
                          </td>
                        </tr>
                        {expandedRows.has(order.id) && (
                          <tr>
                            <td colSpan={11} style={{ backgroundColor: 'var(--bg-card)', paddingTop: '12px', borderTop: '1px dashed var(--border-color)', paddingBottom: '16px', borderBottom: '1px solid var(--border-color)' }}>
                              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '24px', paddingLeft: '8px' }}>
                                <div style={{
                                  fontSize: '12px',
                                  color: 'var(--text-secondary)',
                                  lineHeight: '1.8',
                                  textAlign: 'left',
                                  paddingLeft: '16px',
                                  borderLeft: '3px solid var(--wia-blue)',
                                }}>
                                  <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '100px' }}>{t('menu2.detail_packing', '포장예정')}:</span> <PackingValueBadge packingInfo={packingInfo} fontSize="12px" /></div>
                                  <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '100px' }}>{t('menu2.detail_so', 'S/O 번호')}:</span> {order.so_no || '-'}</div>
                                  <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '100px' }}>{t('menu2.detail_remark', 'Remark')}:</span> {order.remark || '-'}</div>
                                </div>

                                <div style={{
                                  fontSize: '12px',
                                  color: 'var(--text-secondary)',
                                  lineHeight: '1.8',
                                  textAlign: 'left',
                                  paddingLeft: '16px',
                                  borderLeft: '3px solid var(--wia-blue)',
                                }}>
                                  <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '100px' }}>{t('menu2.detail_etd_eta', 'ETD / ETA')}:</span> {order.etd ? new Date(order.etd).toLocaleDateString() : '-'} / {order.eta ? new Date(order.eta).toLocaleDateString() : '-'}</div>
                                  <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '100px' }}>{t('menu2.detail_vessel', '선박정보')}:</span> {order.vessel || '-'}</div>
                                </div>

                                <div style={{
                                  fontSize: '12px',
                                  color: 'var(--text-secondary)',
                                  lineHeight: '1.8',
                                  textAlign: 'left',
                                  paddingLeft: '16px',
                                }}>
                                  {sType === 'RESERVED' && (
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                      <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{t('menu2.detail_reservation_period', '예약 기간')}: </span>
                                      <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                                        {formatReservationPeriod(order.reservation_start_date, order.reservation_expiry_date)}
                                      </span>
                                    </div>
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
      <style>{`
        .sortable-th:hover {
          background-color: var(--bg-secondary) !important;
          color: var(--wia-blue) !important;
        }
      `}</style>
    </div>
  );
}
