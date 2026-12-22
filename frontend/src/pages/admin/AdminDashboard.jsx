import React, { useState, useEffect } from 'react';
import { ChevronsRight, Search, CheckCircle2, Smartphone, Monitor, MapPin, Clock, X, PackageCheck } from 'lucide-react';
import StepBar from '../../components/StepBar';
import DealerVesselTrackingModal from '../../components/DealerVesselTrackingModal';
import BulkInStockModal from '../../components/BulkInStockModal';
import CopyableField from '../../components/CopyableField';
import { useStickyTableHeader } from '../../hooks/useStickyTableHeader';
import { matchMasterCode, matchStandardPort } from '../../utils/masterCodeMatcher';
import { useTranslation } from 'react-i18next';

// 'Shipment Target' 요청월 내 도래 시 표시 아이콘 (3914488.svg)
const PackingDueClockIcon = ({ size = 15 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="currentColor"
    style={{ flexShrink: 0, display: 'inline-block', verticalAlign: 'middle' }}
    aria-hidden="true"
  >
    <path
      d="M1 12 A11 11 0 1 1 12 23"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="butt"
    />
    <path
      d="M12 6.8 V12 L15.4 15.4"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="butt"
      strokeLinejoin="miter"
    />
    <rect x="0" y="14" width="6" height="2" />
    <rect x="0" y="18" width="8" height="2" />
    <rect x="0" y="22" width="10" height="2" />
  </svg>
);

// 'Shipment Target' 요청월 초과 시 표시 아이콘 (9291915.svg)
const PackingOverdueAlertIcon = ({ size = 15 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="currentColor"
    style={{ flexShrink: 0, display: 'inline-block', verticalAlign: 'middle' }}
    aria-hidden="true"
  >
    <path
      d="M10.4 3.4 L2.1 18.2 C1.4 19.5 2.3 21 3.8 21 L20.2 21 C21.7 21 22.6 19.5 21.9 18.2 L13.6 3.4 C12.9 2.1 11.1 2.1 10.4 3.4 Z"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
    />
    <rect x="11" y="8" width="2" height="6" />
    <rect x="11" y="16" width="2" height="2" />
  </svg>
);

const PackingValueBadge = ({ packingInfo, fontSize = '0.85rem' }) => (
  <span
    data-packing-status={packingInfo.status}
    title={packingInfo.title || undefined}
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: '5px',
      fontSize,
      color: packingInfo.color,
      fontWeight: packingInfo.fontWeight
    }}
  >
    <span>{packingInfo.display}</span>
    {packingInfo.status === 'DUE_MONTH' && <PackingDueClockIcon size={15} />}
    {packingInfo.status === 'OVERDUE' && <PackingOverdueAlertIcon size={15} />}
  </span>
);

const parseYearMonth = (val) => {
  if (!val) return null;
  const s = String(val).trim();
  if (!s || s === '-') return null;

  // YYYY-MM-DD / YYYY.MM.DD / YYYY/MM/DD (with optional time) or YYYY-MM / YYYY.MM / YYYY/MM
  const mFull = s.match(/^(20\d{2})[-./](\d{1,2})(?:[-./](\d{1,2})(?:[T\s].*)?)?$/);
  if (mFull) {
    const year = parseInt(mFull[1], 10);
    const month = parseInt(mFull[2], 10);
    if (month >= 1 && month <= 12) return { year, month };
  }

  // YY.MM.DD / YY-MM-DD / YY/MM/DD or YY.MM / YY-MM / YY/MM
  const mShort = s.match(/^(\d{2})[-./](\d{1,2})(?:[-./](\d{1,2}))?$/);
  if (mShort) {
    const year = 2000 + parseInt(mShort[1], 10);
    const month = parseInt(mShort[2], 10);
    if (month >= 1 && month <= 12) return { year, month };
  }

  // Korean year-month: '26년 12월', '2026년 12월'
  const mKr = s.match(/^(?:20)?(\d{2})년\s*(\d{1,2})월$/);
  if (mKr) {
    const year = 2000 + parseInt(mKr[1], 10);
    const month = parseInt(mKr[2], 10);
    if (month >= 1 && month <= 12) return { year, month };
  }

  return null;
};

const formatPackingDisplay = (val) => {
  if (!val) return '-';
  const s = String(val).trim();
  if (!s || s === '-') return '-';

  const mDate = s.match(/^(20\d{2})[-./](\d{1,2})[-./](\d{1,2})(?:[T\s].*)?$/);
  if (mDate) {
    const yyyy = mDate[1];
    const mm = String(parseInt(mDate[2], 10)).padStart(2, '0');
    const dd = String(parseInt(mDate[3], 10)).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }
  return s;
};

const getPackingHighlight = (packingVal, requestDateVal, isKo) => {
  const display = formatPackingDisplay(packingVal);
  if (display === '-') {
    return {
      display,
      status: 'EMPTY',
      color: 'var(--text-muted)',
      fontWeight: 400,
      title: ''
    };
  }

  const packYM = parseYearMonth(packingVal);
  const reqYM = parseYearMonth(requestDateVal);

  if (packYM && reqYM) {
    const packIdx = packYM.year * 12 + packYM.month;
    const reqIdx = reqYM.year * 12 + reqYM.month;
    const reqLabel = `${reqYM.year}-${String(reqYM.month).padStart(2, '0')}`;

    if (packIdx === reqIdx) {
      return {
        display,
        status: 'DUE_MONTH',
        color: '#ea580c',
        fontWeight: 700,
        title: isKo
          ? `요청월(${reqLabel}) 내 포장예정`
          : `Packing due within requested month (${reqLabel})`
      };
    }
    if (packIdx > reqIdx) {
      return {
        display,
        status: 'OVERDUE',
        color: '#dc2626',
        fontWeight: 700,
        title: isKo
          ? `요청월(${reqLabel}) 초과 포장예정`
          : `Packing exceeds requested month (${reqLabel})`
      };
    }
  }

  return {
    display,
    status: 'NORMAL',
    color: 'var(--text-primary)',
    fontWeight: 500,
    title: ''
  };
};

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

const renderTrafficLight = (reqDateStr) => {
  if (!reqDateStr) return null;
  const current = new Date();
  const currentYear = current.getFullYear();
  const currentMonth = current.getMonth() + 1;
  const [reqYearStr, reqMonthStr] = reqDateStr.split('-');
  if (!reqYearStr || !reqMonthStr) return null;
  const reqYear = parseInt(reqYearStr, 10);
  const reqMonth = parseInt(reqMonthStr, 10);
  let status = 'GREEN';
  if (currentYear > reqYear || (currentYear === reqYear && currentMonth > reqMonth)) {
    status = 'RED';
  } else if (currentYear === reqYear && currentMonth === reqMonth) {
    status = 'YELLOW';
  } else {
    status = 'GREEN';
  }
  return (
    <div style={{ display: 'inline-flex', gap: '6px', marginLeft: '8px', padding: '3px 6px', background: 'var(--bg-input, #f5f5f5)', border: '1px solid var(--border-color, #e0e0e0)', borderRadius: '12px', alignItems: 'center' }}>
      <div style={{ width: '10px', height: '10px', borderRadius: '50%', background: status === 'RED' ? '#ff4d4f' : '#d9d9d9' }} title="경과" />
      <div style={{ width: '10px', height: '10px', borderRadius: '50%', background: status === 'YELLOW' ? '#faad14' : '#d9d9d9' }} title="임박" />
      <div style={{ width: '10px', height: '10px', borderRadius: '50%', background: status === 'GREEN' ? '#52c41a' : '#d9d9d9' }} title="정상" />
    </div>
  );
};

export default function AdminDashboard({ isMobileView, currentRole }) {
  const { t, i18n } = useTranslation();
  const { cardRef, toolbarRef } = useStickyTableHeader(!isMobileView);
  const isKo = i18n.language?.startsWith('ko');
  const [orders, setOrders] = useState([]);
  const [bulkInStockOpen, setBulkInStockOpen] = useState(false);
  const [models, setModels] = useState([]);
  const [dealers, setDealers] = useState([]);
  const [ncCodes, setNcCodes] = useState([]);
  const [incotermCodes, setIncotermCodes] = useState([]);
  const [portCodes, setPortCodes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState('ALL');

  // 선박(주문화물) 추적 팝업 상태 (RSM 포털 등)
  const [trackingModalOpen, setTrackingModalOpen] = useState(false);
  const [selectedTrackingOrder, setSelectedTrackingOrder] = useState(null);
  const [shipmentsMap, setShipmentsMap] = useState({});

  const handleOpenTrackingModal = (order) => {
    setSelectedTrackingOrder(order);
    setTrackingModalOpen(true);
  };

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
    vessel: '',
    delivery_request_date: '',
    packing_date: '',
    remark: ''
  });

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

  const fetchOrders = async (showLoading = true) => {
    if (showLoading) setLoading(true);
    try {
      const [ordersRes, modelsRes, dealersRes, ncRes, incotermRes, portRes, shipmentsRes] = await Promise.all([
        fetch('/api/orders?exclude_completed=true'),
        fetch('/api/models'),
        fetch('/api/dealers'),
        fetch('/api/master-data/nc-codes'),
        fetch('/api/master-data/incoterm-codes'),
        fetch('/api/master-data/port-codes'),
        fetch('/api/shipments?include_all=true').catch(() => null)
      ]);
      const data = await ordersRes.json();
      const modelsData = await modelsRes.json();
      if (Array.isArray(data)) setOrders(data);
      if (Array.isArray(modelsData)) setModels(modelsData);
      setDealers(await dealersRes.json());
      setNcCodes(await ncRes.json());
      setIncotermCodes(await incotermRes.json());
      setPortCodes(await portRes.json());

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
    } catch (err) {
      console.error("Failed to fetch orders:", err);
    } finally {
      if (showLoading) setLoading(false);
    }
  };

  useEffect(() => {
    fetchOrders();
  }, []);

  const getStandardPort = (rawPort) => {
    return matchStandardPort(rawPort, portCodes) || '-';
  };

  const handleEditClick = (order) => {
    setEditingOrder(order);
    const matchedNc = matchMasterCode(order.nc, ncCodes, 'nc_code');
    const matchedIncoterm = matchMasterCode(order.incoterms, incotermCodes, 'incoterm_code');
    const matchedPort = matchStandardPort(order.destination_port, portCodes);

    setEditForm({
      product_model_id: order.product_model_id || '',
      reference_no: order.reference_no || '',
      nc: matchedNc,
      dealer_company_id: order.dealer_company_id || '',
      dealer_order_no: order.dealer_order_no || '',
      dealer_order_date: order.dealer_order_date ? order.dealer_order_date.substring(0, 10) : '',
      serial_number: order.serial_number || '',
      so_no: order.so_no || '',
      price: order.price || '',
      destination_port: matchedPort,
      detail_spec: order.detail_spec || '',
      incoterms: matchedIncoterm,
      delivery_request_date: order.delivery_request_date || '',
      packing_date: order.packing_date || '',
      remark: order.remark || ''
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
          dealer_order_no: editForm.dealer_order_no || null,
          dealer_order_date: editForm.dealer_order_date ? new Date(editForm.dealer_order_date).toISOString() : null,
          serial_number: editForm.serial_number,
          so_no: editForm.so_no,
          price: editForm.price,
          destination_port: editForm.destination_port,
          detail_spec: editForm.detail_spec,
          incoterms: editForm.incoterms,
          delivery_request_date: editForm.delivery_request_date,
          packing_date: editForm.packing_date ? editForm.packing_date.trim() : null,
          remark: editForm.remark
        })
      });
      if (res.ok) {
        alert("장비 정보가 성공적으로 업데이트되었습니다.");
        setEditingOrder(null);
        fetchOrders(false);
      } else {
        const errorData = await res.json();
        alert(`업데이트 실패: ${errorData.detail || "알 수 없는 오류"}`);
      }
    } catch (err) {
      alert("업데이트 중 오류가 발생했습니다.");
    }
  };

  const handleNextStatus = async (orderId, currentStatus) => {
    const statusFlow = [
      'CONFIRMED', 'IN_PRODUCTION', 'SHIPPING', 'ARRIVED', 'IN_STOCK'
    ];
    const nextIdx = statusFlow.indexOf(currentStatus) + 1;
    if (nextIdx >= statusFlow.length) return;

    const nextStatus = statusFlow[nextIdx];
    const locations = {
      'CONFIRMED': '한국 공장 (발주 접수)',
      'IN_PRODUCTION': '한국 공장 (조립 및 가공 중)',
      'SHIPPING': '해상 운송 중 (유럽행 컨테이너선)',
      'ARRIVED': '네덜란드 로테르담 항구 통관 진행',
      'IN_STOCK': '독일 함부르크 유럽 물류센터 입고 완료'
    };

    try {
      await fetch(`/api/orders/${orderId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to_status: nextStatus,
          direction: 'FORWARD',
          changed_by_id: 1,
          reason: 'Admin Status Update'
        })
      });
      fetchOrders(false);
    } catch (e) {
      alert("상태 변경 실패");
    }
  };

  const handleFinishTimeline = async (orderId) => {
    try {
      const res = await fetch(`/api/orders/${orderId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          is_timeline_completed: true
        })
      });
      if (res.ok) {
        fetchOrders(false);
      } else {
        alert("상태 변경 실패");
      }
    } catch (e) {
      alert("상태 변경 실패");
    }
  };

  const handleRollbackStatus = async (orderId, currentStatus) => {
    const statusFlow = [
      'CONFIRMED', 'IN_PRODUCTION', 'SHIPPING', 'ARRIVED', 'IN_STOCK'
    ];
    const nextIdx = statusFlow.indexOf(currentStatus) - 1;
    if (nextIdx < 0) return;

    const prevStatus = statusFlow[nextIdx];

    const reason = prompt("이전 단계로 롤백하는 사유를 입력하세요:");
    if (!reason) return;

    try {
      await fetch(`/api/orders/${orderId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to_status: prevStatus,
          direction: 'BACKWARD',
          changed_by_id: 1,
          reason: reason
        })
      });
      fetchOrders(false);
    } catch (e) {
      alert("상태 변경 실패");
    }
  };

  const handleDeleteOrder = async (orderId) => {
    const adminId = prompt("삭제 권한이 있는 관리자 아이디를 입력하세요 (예: WME-admin):");
    if (!adminId || adminId.trim() !== 'WME-admin') {
      alert("입력하신 아이디는 삭제 권한이 없습니다.");
      return;
    }

    if (!window.confirm("정말로 이 주문을 삭제하시겠습니까?")) return;
    try {
      const res = await fetch(`/api/orders/${orderId}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        alert("주문이 삭제되었습니다.");
        fetchOrders(false);
      } else {
        alert("삭제 실패");
      }
    } catch (e) {
      alert("오류가 발생했습니다.");
    }
  };

  const filteredOrders = orders.filter(o => {
    const matchesQuery = o.reference_no.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (o.nc && o.nc.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (o.product_model && o.product_model.model_name.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (o.serial_number && o.serial_number.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (o.dealer_company && o.dealer_company.name.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (o.packing_date && o.packing_date.toLowerCase().includes(searchQuery.toLowerCase()));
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
      case 'nc':
        valA = a.nc || '';
        valB = b.nc || '';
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
      case 'packing':
        valA = a.packing_date ? formatPackingDisplay(a.packing_date) : '';
        valB = b.packing_date ? formatPackingDisplay(b.packing_date) : '';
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
        <h1 style={{ fontSize: '1.8rem', marginBottom: '4px' }}>{t('dashboard.title')}</h1>
        {t('dashboard.subtitle') && (
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem' }}>
            {t('dashboard.subtitle')}
          </p>
        )}
      </div>

      <div ref={cardRef} className="glass-card no-hover-bg" style={{ padding: '28px', marginBottom: '32px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px', flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ flex: '1 1 0%', minWidth: '240px' }}>
            <h2 style={{ fontSize: '1.3rem', display: 'flex', alignItems: 'center', gap: '10px', margin: 0 }}>
              <span>{t('dashboard.timeline_title')}</span>
            </h2>
            {t('dashboard.timeline_desc') && (
              <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginTop: '4px', whiteSpace: 'pre-line' }}>
                {t('dashboard.timeline_desc')}
              </p>
            )}
          </div>
        </div>

        {/* 리스트 수량 통계 + 검색/필터 통합 Header (틀 고정 대상) */}
        <div ref={toolbarRef} className="sticky-freeze-toolbar">
        <div style={{
          padding: isMobileView ? '14px 16px' : '12px 20px', backgroundColor: 'var(--bg-card)',
          border: '1px solid var(--border-color)', borderRadius: '12px',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap',
          boxShadow: '0 4px 12px rgba(0, 0, 0, 0.05)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: isMobileView ? '14px' : '18px', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{t('dashboard.stat_all')}:</span>
              <span style={{ fontSize: '0.78rem', fontWeight: 'bold', color: 'var(--text-primary)' }}>{filteredOrders.length}</span>
            </div>
            <div style={{ height: '16px', width: '1px', backgroundColor: 'var(--border-color)' }}></div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{t('dashboard.stat_confirmed')}:</span>
              <span style={{ fontSize: '0.78rem', fontWeight: 'bold', color: 'var(--status-stock)' }}>
                {filteredOrders.filter(o => o.current_status === 'CONFIRMED').length}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{t('dashboard.stat_in_production')}:</span>
              <span style={{ fontSize: '0.78rem', fontWeight: 'bold', color: 'var(--status-production)' }}>
                {filteredOrders.filter(o => o.current_status === 'IN_PRODUCTION').length}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{t('dashboard.stat_shipping')}:</span>
              <span style={{ fontSize: '0.78rem', fontWeight: 'bold', color: '#3498db' }}>
                {filteredOrders.filter(o => o.current_status === 'SHIPPING').length}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{t('dashboard.stat_arrived')}:</span>
              <span style={{ fontSize: '0.78rem', fontWeight: 'bold', color: '#9b59b6' }}>
                {filteredOrders.filter(o => o.current_status === 'ARRIVED').length}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{t('dashboard.stat_in_stock')}:</span>
              <span style={{ fontSize: '0.78rem', fontWeight: 'bold', color: '#2ecc71' }}>
                {filteredOrders.filter(o => o.current_status === 'IN_STOCK').length}
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', width: isMobileView ? '100%' : 'auto', marginLeft: isMobileView ? 0 : 'auto' }}>
            {currentRole === 'SCM_ADMIN' && (
              <button
                type="button"
                onClick={() => setBulkInStockOpen(true)}
                className="btn btn-outline"
                style={{
                  padding: '6px 11px',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  borderRadius: '10px',
                  borderColor: '#059669',
                  color: '#047857',
                  background: 'rgba(16, 185, 129, 0.08)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  whiteSpace: 'nowrap'
                }}
                title={isKo ? '기준 ETA 이전 미입고 주문을 미리보기 후 일괄 입고(IN_STOCK) 전환' : 'Bulk transition past-ETA orders to IN_STOCK with dry-run preview'}
              >
                <PackageCheck size={14} />
                <span>{isKo ? '일괄 입고 전환 (ETA)' : 'Bulk IN_STOCK (ETA)'}</span>
              </button>
            )}
            <div style={{ position: 'relative', flex: isMobileView ? 1 : 'none' }}>
              <Search size={14} color="var(--text-muted)" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
              <input
                type="text"
                placeholder={t('dashboard.search_placeholder')}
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
              value={selectedStatusFilter}
              onChange={e => setSelectedStatusFilter(e.target.value)}
              style={{
                background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-primary)',
                padding: '6px 11px', borderRadius: '10px', fontSize: '0.78rem', cursor: 'pointer', flex: isMobileView ? 1 : 'none'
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
                padding: '6px 11px', borderRadius: '10px', fontSize: '0.78rem', cursor: 'pointer', outline: 'none',
                flex: isMobileView ? 1 : 'none'
              }}
              title={t('common.sort_by', '정렬 기준')}
            >
              <option value="">{t('common.sort_default', '기본 정렬')}</option>
              <option value="model_asc">{t('menu1.header_model')} ▲ {t('common.sort_asc', '(오름차순)')}</option>
              <option value="model_desc">{t('menu1.header_model')} ▼ {t('common.sort_desc', '(내림차순)')}</option>
              <option value="nc_asc">{t('menu1.header_nc', 'NC')} ▲</option>
              <option value="nc_desc">{t('menu1.header_nc', 'NC')} ▼</option>
              <option value="po_asc">{t('menu1.header_po')} ▲</option>
              <option value="po_desc">{t('menu1.header_po')} ▼</option>
              <option value="dealer_asc">{t('menu1.header_dealer')} ▲</option>
              <option value="dealer_desc">{t('menu1.header_dealer')} ▼</option>
              <option value="packing_asc">{t('menu1.header_packing', '포장예정')} ▲</option>
              <option value="packing_desc">{t('menu1.header_packing', '포장예정')} ▼</option>
              <option value="status_asc">{t('menu1.header_status')} ▲ {t('common.sort_stage_early', '(초기단계순)')}</option>
              <option value="status_desc">{t('menu1.header_status')} ▼ {t('common.sort_stage_late', '(완료단계순)')}</option>
              <option value="port_asc">{t('menu1.header_port')} ▲</option>
              <option value="port_desc">{t('menu1.header_port')} ▼</option>
              <option value="eta_asc">ETA ▲ {t('common.sort_earliest', '(빠른순)')}</option>
              <option value="eta_desc">ETA ▼ {t('common.sort_latest', '(늦은순)')}</option>
            </select>
          </div>
        </div>
        </div>

        {isMobileView ? (
          <div className="mobile-cards-grid">
            {loading ? (
              <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>{t('common.loading', 'Loading data...')}</div>
            ) : sortedOrders.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>{t('common.no_orders', 'No orders found.')}</div>
            ) : (
              sortedOrders.map(order => (
                <div key={order.id} className="mobile-order-card" onClick={() => toggleRow(order.id)} style={{ cursor: 'pointer' }}>
                  <div className="mobile-order-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
                    <div style={{ flex: 1, textAlign: 'left' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <div style={{ fontSize: '1.0rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                          {order.product_model ? order.product_model.model_name : 'Unknown Model'}
                        </div>
                        <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', background: 'var(--bg-input)', padding: '1px 6px', borderRadius: '4px', border: '1px solid var(--border-color)' }}>
                          {order.nc || '-'}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--accent-blue)' }}>
                        {order.product_model && order.product_model.category ? order.product_model.category.name : ''}
                      </div>
                    </div>
                    <div style={{ flex: 1, textAlign: 'center' }}>
                      <div style={{ fontWeight: 700, fontSize: '1.0rem', color: 'var(--accent-cyan)' }}>{order.reference_no}</div>
                      <div style={{ fontSize: '1.0rem', color: 'var(--text-secondary)' }}>{order.serial_number || '-'}</div>
                    </div>
                    <div style={{ flex: 1, textAlign: 'right' }}>
                      <span style={{ fontSize: '1.0rem', color: '#000000', fontWeight: 600 }}>{order.dealer_company ? order.dealer_company.name : 'WME'}</span>
                    </div>
                  </div>

                  <div style={{ marginBottom: '12px' }} onClick={e => e.stopPropagation()}>
                    <StepBar currentStatus={order.current_status} />
                  </div>

                  <div className="mobile-order-meta" style={{ flexDirection: 'column', gap: '8px', marginBottom: '16px' }}>
                    {(() => {
                      const packingInfo = getPackingHighlight(order.packing_date, order.delivery_request_date, isKo);
                      return (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <PackageCheck size={15} color={packingInfo.status === 'DUE_MONTH' || packingInfo.status === 'OVERDUE' ? packingInfo.color : 'var(--accent-blue)'} />
                          <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{t('menu1.header_packing', '포장예정')}:</span>
                          <PackingValueBadge packingInfo={packingInfo} fontSize="inherit" />
                        </div>
                      );
                    })()}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <MapPin size={15} color="var(--accent-cyan)" />
                      <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>Port:</span>
                      <span>{order.incoterms ? `${order.incoterms} ` : ''}{getStandardPort(order.destination_port)}</span>
                    </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <Clock size={15} color="var(--accent-blue)" />
                        {(() => {
                          const sched = getOrderScheduleInfo(order, shipmentsMap);
                          return (
                            <span style={{ fontWeight: 600 }}>
                              <span style={{ color: 'var(--text-primary)' }}>ETD:</span> <span style={{ color: 'var(--accent-blue)' }}>{sched.etd ? new Date(sched.etd).toLocaleDateString() : '-'}</span>
                              <span style={{ color: 'var(--text-primary)', margin: '0 4px' }}>/</span>
                              <span style={{ color: 'var(--text-primary)' }}>ETA:</span> <span style={{ color: 'var(--accent-blue)' }}>{sched.eta ? new Date(sched.eta).toLocaleDateString() : '-'}</span>
                              {sched.actual && (
                                <>
                                  <span style={{ color: 'var(--text-primary)', margin: '0 4px' }}>/</span>
                                  <span style={{ color: 'var(--text-primary)' }}>Actual:</span> <span style={{ color: 'var(--accent-blue)' }}>{new Date(sched.actual).toLocaleDateString()}</span>
                                </>
                              )}
                            </span>
                          );
                        })()}
                      </div>
                  </div>

                  {currentRole === 'RSM' ? (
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
                  ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }} onClick={e => e.stopPropagation()}>
                      {order.current_status === 'IN_STOCK' ? (
                        <>
                          <button
                            onClick={(e) => { e.stopPropagation(); e.preventDefault(); handleFinishTimeline(order.id); }}
                            className="btn btn-outline btn-in-stock-complete action-btn"
                          >
                            {t('menu1.btn_in_stock_complete', '입고완료')}
                          </button>
                          <button
                            onClick={(e) => { e.stopPropagation(); e.preventDefault(); handleRollbackStatus(order.id, order.current_status); }}
                            className="btn btn-outline action-btn"
                            style={{ borderColor: 'var(--text-muted)', color: 'var(--text-muted)' }}
                          >
                            {t('menu1.btn_prev_mobile', 'Prev')}
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            onClick={(e) => { e.stopPropagation(); e.preventDefault(); handleNextStatus(order.id, order.current_status); }}
                            className="btn btn-outline action-btn"
                            style={{ borderColor: 'var(--accent-blue)', color: 'var(--accent-blue)' }}
                          >
                            {t('menu1.btn_next_mobile', 'Next')}
                          </button>
                          {order.current_status !== 'CONFIRMED' && (
                            <button
                              onClick={(e) => { e.stopPropagation(); e.preventDefault(); handleRollbackStatus(order.id, order.current_status); }}
                              className="btn btn-outline action-btn"
                              style={{ borderColor: 'var(--text-muted)', color: 'var(--text-muted)' }}
                            >
                              {t('menu1.btn_prev_mobile', 'Prev')}
                            </button>
                          )}
                        </>
                      )}
                      <button
                        onClick={(e) => { e.stopPropagation(); e.preventDefault(); handleEditClick(order); }}
                        className="btn btn-outline action-btn"
                        style={{ borderColor: 'var(--accent-cyan)', color: 'var(--accent-cyan)' }}
                      >
                        {t('menu1.btn_edit', 'Edit')}
                      </button>
                      <button
                        onClick={(e) => { e.stopPropagation(); e.preventDefault(); handleDeleteOrder(order.id); }}
                        className="btn btn-outline action-btn"
                        style={{ borderColor: 'var(--accent-red, #ef4444)', color: 'var(--accent-red, #ef4444)' }}
                      >
                        {t('menu1.btn_delete', 'Delete')}
                      </button>
                    </div>
                  )}

                  {expandedRows.has(order.id) && (
                    <div style={{ marginTop: '12px', paddingTop: '12px', borderTop: '1px dashed var(--border-color)', display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '0.85rem', color: 'var(--text-secondary)' }} onClick={e => e.stopPropagation()}>
                      <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '115px', flexShrink: 0 }}>{t('menu1.order_date', '딜러발주 일자')}:</strong> <span>{order.dealer_order_date ? new Date(order.dealer_order_date).toLocaleDateString() : '-'}</span></div>
                      <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '115px', flexShrink: 0 }}>{t('menu1.dealer_order_no', 'Dealer Order No')}:</strong> <span>{order.dealer_order_no || '-'}</span></div>
                      <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '115px', flexShrink: 0 }}>{t('menu2.detail_so', 'S/O')}:</strong> <span>{order.so_no || '-'}</span></div>
                      <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '115px', flexShrink: 0 }}>Spec:</strong> <span>{order.detail_spec || 'T/F, CC(S-H)+B, 20BAR, B/I, P/C, Q(A)'}</span></div>
                      <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '115px', flexShrink: 0 }}>Shipment Target:</strong> <span style={{ display: 'inline-flex', alignItems: 'center' }}>{order.delivery_request_date || '-'}{renderTrafficLight(order.delivery_request_date)}</span></div>
                      <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '115px', flexShrink: 0 }}>{t('menu2.detail_etd_eta', 'ETD / ETA')}:</strong> <span>{order.etd ? new Date(order.etd).toLocaleDateString() : '-'} / {order.eta ? new Date(order.eta).toLocaleDateString() : '-'}</span></div>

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
                    {t('menu1.header_no')}
                  </th>
                  {renderSortHeader('model', t('menu1.header_model'), '10%', 'left')}
                  {renderSortHeader('nc', t('menu1.header_nc', 'NC'), '6%', 'left')}
                  {renderSortHeader('po', t('menu1.header_po'), '11%', 'left')}
                  {renderSortHeader('dealer', t('menu1.header_dealer'), '9%', 'left')}
                  {renderSortHeader('packing', t('menu1.header_packing', '포장예정'), '10%', 'left')}
                  {renderSortHeader('status', t('menu1.header_status'), '29%', 'center')}
                  {renderSortHeader('port', t('menu1.header_port'), '12%', 'left')}
                  {currentRole === 'RSM' ? (
                    <th style={{ width: '10%', textAlign: 'center', fontWeight: 'bold' }}>
                      {t('dealer_orders.header_tracking', '화물추적')}
                    </th>
                  ) : (
                    <th style={{ width: '10%', textAlign: 'center', fontWeight: 'bold' }}>
                      {t('menu1.header_management')}
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={9} style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>{t('common.loading', 'Loading data...')}</td></tr>
                ) : sortedOrders.length === 0 ? (
                  <tr><td colSpan={9} style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>{t('common.no_orders', 'No orders found.')}</td></tr>
                ) : (
                  sortedOrders.map((order, index) => {
                    const showSchedule = !['CONFIRMED', 'IN_PRODUCTION'].includes(order.current_status);
                    const packingInfo = getPackingHighlight(order.packing_date, order.delivery_request_date, isKo);
                    const sched = getOrderScheduleInfo(order, shipmentsMap);
                    return (
                      <React.Fragment key={order.id}>
                        <tr
                          onClick={() => toggleRow(order.id)}
                          style={{ cursor: 'pointer', transition: 'background-color 0.2s' }}
                          onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--bg-secondary)'}
                          onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                        >
                          <td style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '5px', paddingTop: '5px' }}>
                            <div style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>{index + 1}</div>
                          </td>
                          <td style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '5px', paddingTop: '5px' }}>
                            <div style={{ fontWeight: 600 }}>{order.product_model ? order.product_model.model_name : 'Unknown Model'}</div>
                            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{order.product_model && order.product_model.category ? order.product_model.category.name : 'Machining Center'}</div>
                          </td>
                          <td style={{ textAlign: 'left', borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '5px', paddingTop: '5px', whiteSpace: 'nowrap' }}>
                            <div style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{order.nc || '-'}</div>
                          </td>
                          <td style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '5px', paddingTop: '5px' }}>
                            <div style={{ fontWeight: 600 }}>
                              {order.reference_no || '-'}
                            </div>
                            <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                              {order.serial_number || '-'}
                            </div>
                          </td>
                          <td style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '5px', paddingTop: '5px' }}>
                            <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                              {order.dealer_company ? order.dealer_company.name : 'WME'}
                            </div>
                          </td>
                          <td
                            style={{
                              textAlign: 'left',
                              borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)',
                              paddingBottom: '5px',
                              paddingTop: '5px',
                              whiteSpace: 'nowrap'
                            }}
                            title={packingInfo.title || undefined}
                          >
                            <PackingValueBadge packingInfo={packingInfo} />
                          </td>
                          <td style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '5px', paddingTop: '5px' }}>
                            <StepBar currentStatus={order.current_status} />
                          </td>
                          <td style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '5px', paddingTop: '5px' }}>
                            <div style={{ fontSize: '0.85rem', fontWeight: 500 }}>{order.incoterms ? `${order.incoterms} ` : ''}{getStandardPort(order.destination_port)}</div>
                            {showSchedule && (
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
                            )}
                          </td>
                          {currentRole === 'RSM' ? (
                            <td 
                              style={{ 
                                textAlign: 'center', 
                                verticalAlign: 'middle',
                                borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', 
                                paddingBottom: '5px', 
                                paddingTop: '5px' 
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
                          ) : (
                            <td style={{ verticalAlign: 'middle', borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '5px', paddingTop: '5px' }}>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }} onClick={e => e.stopPropagation()}>
                                {order.current_status === 'IN_STOCK' ? (
                                  <>
                                    <button
                                      onClick={() => handleFinishTimeline(order.id)}
                                      className="btn btn-outline btn-in-stock-complete action-btn"
                                    >
                                      {t('menu1.btn_in_stock_complete', '입고완료')}
                                    </button>
                                    <button
                                      onClick={() => handleRollbackStatus(order.id, order.current_status)}
                                      className="btn btn-outline action-btn"
                                      style={{ borderColor: 'var(--text-muted)', color: 'var(--text-muted)' }}
                                    >
                                      {t('menu1.btn_prev')}
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <button
                                      onClick={() => handleNextStatus(order.id, order.current_status)}
                                      className="btn btn-outline action-btn"
                                      style={{ borderColor: 'var(--accent-blue)', color: 'var(--accent-blue)' }}
                                    >
                                      {t('menu1.btn_next')}
                                    </button>
                                    {order.current_status !== 'CONFIRMED' && (
                                      <button
                                        onClick={() => handleRollbackStatus(order.id, order.current_status)}
                                        className="btn btn-outline action-btn"
                                        style={{ borderColor: 'var(--text-muted)', color: 'var(--text-muted)' }}
                                      >
                                        {t('menu1.btn_prev')}
                                      </button>
                                    )}
                                  </>
                                )}
                                <button
                                  onClick={() => handleEditClick(order)}
                                  className="btn btn-outline action-btn"
                                  style={{ borderColor: 'var(--accent-cyan)', color: 'var(--accent-cyan)' }}
                                >
                                  {t('menu1.btn_edit')}
                                </button>
                                <button
                                  onClick={() => handleDeleteOrder(order.id)}
                                  className="btn btn-outline action-btn"
                                  style={{ borderColor: 'var(--accent-red, #ef4444)', color: 'var(--accent-red, #ef4444)' }}
                                >
                                  {t('menu1.btn_delete')}
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                        {expandedRows.has(order.id) && (
                          <tr>
                            <td colSpan={9} style={{ backgroundColor: 'var(--bg-card)', paddingTop: '8px', borderTop: '1px dashed var(--border-color)', paddingBottom: '16px', borderBottom: '1px solid var(--border-color)' }}>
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
                                    <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '100px' }}>{t('menu1.order_date', '딜러발주 일자')}:</span> {order.dealer_order_date ? new Date(order.dealer_order_date).toLocaleDateString() : '-'}</div>
                                    <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '100px' }}>{t('menu1.dealer_order_no', '딜러 주문번호')}:</span> {order.dealer_order_no || '-'}</div>
                                  </div>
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
                                  <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '115px' }}>Shipment Target:</span> <span style={{ display: 'inline-flex', alignItems: 'center', verticalAlign: 'middle' }}>{order.delivery_request_date || '-'}{renderTrafficLight(order.delivery_request_date)}</span></div>
                                  <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '115px' }}>ETD / ETA:</span> {showSchedule ? `${order.etd ? new Date(order.etd).toLocaleDateString() : '-'} / ${order.eta ? new Date(order.eta).toLocaleDateString() : '-'}` : ' - '}</div>

                                  <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '115px' }}>Remark:</span> {order.remark || '-'}</div>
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

      {editingOrder && (
        <div className="modal-overlay" onClick={() => setEditingOrder(null)}>
          <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: '600px' }}>
            <div className="modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ fontSize: '1.2rem', margin: 0, color: 'var(--text-primary)' }}>
                {t('menu1.edit_modal.title')} ({editingOrder.reference_no})
              </h2>
              <button
                type="button"
                onClick={() => setEditingOrder(null)}
                style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: '4px' }}
              >
                <X size={24} />
              </button>
            </div>
            <form onSubmit={handleUpdateSubmit} style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' }}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                {/* Row 1: 모델명 - P/O */}
                <div>
                  <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{t('menu1.edit_modal.model', '모델명')}</label>
                  <select
                    value={editForm.product_model_id}
                    onChange={e => setEditForm({ ...editForm, product_model_id: e.target.value })}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }}
                  >
                    <option value="">-- 모델 선택 --</option>
                    {models.map(m => (
                      <option key={m.id} value={m.id}>{m.model_code}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>P/O</label>
                  <CopyableField value={editForm.reference_no}>
                    <input type="text" value={editForm.reference_no} onChange={e => setEditForm({ ...editForm, reference_no: e.target.value })} placeholder="P/O 번호" style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }} />
                  </CopyableField>
                </div>

                {/* Row 2: NC - S/N */}
                <div>
                  <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>NC</label>
                  <select
                    value={editForm.nc}
                    onChange={e => setEditForm({ ...editForm, nc: e.target.value })}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }}
                  >
                    <option value="">-- NC 선택 --</option>
                    {editForm.nc && !ncCodes.some(nc => nc.nc_code === editForm.nc) && (
                      <option value={editForm.nc}>{editForm.nc}</option>
                    )}
                    {ncCodes.map(nc => (
                      <option key={nc.nc_code} value={nc.nc_code}>{nc.nc_code}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>S/N</label>
                  <CopyableField value={editForm.serial_number}>
                    <input type="text" value={editForm.serial_number} onChange={e => setEditForm({ ...editForm, serial_number: e.target.value })} placeholder={t('menu1.edit_modal.sn_placeholder', 'S/N 입력')} style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }} />
                  </CopyableField>
                </div>

                {/* Row 3: Dealer - 딜러 주문번호 */}
                <div>
                  <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Dealer</label>
                  <select
                    value={editForm.dealer_company_id}
                    onChange={e => setEditForm({ ...editForm, dealer_company_id: e.target.value })}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }}
                  >
                    <option value="">-- 딜러 선택 --</option>
                    {dealers.map(d => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{t('menu1.edit_modal.dealer_order_no', '딜러 주문번호')}</label>
                  <CopyableField value={editForm.dealer_order_no}>
                    <input type="text" value={editForm.dealer_order_no} onChange={e => setEditForm({ ...editForm, dealer_order_no: e.target.value })} placeholder={t('management.modal_placeholder_dealer_order_no', '딜러 주문번호 입력')} style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }} />
                  </CopyableField>
                </div>

                {/* Row 4: 딜러주문일 - 배송요청일 */}
                <div>
                  <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{t('menu1.edit_modal.dealer_order_date', '딜러주문일')}</label>
                  <input type="date" value={editForm.dealer_order_date || ''} onChange={e => setEditForm({ ...editForm, dealer_order_date: e.target.value })} style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }} />
                </div>
                <div>
                  <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{t('management.modal_label_req_date', '목표 배송일 요청')}</label>
                  <input type="month" value={editForm.delivery_request_date || ''} onChange={e => setEditForm({ ...editForm, delivery_request_date: e.target.value })} style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }} />
                </div>

                {/* Row 4-b: 포장예정 (PACKING) */}
                <div style={{ gridColumn: '1 / -1' }}>
                  <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{t('menu1.edit_modal.packing_date', '포장예정')}</label>
                  <CopyableField value={editForm.packing_date}>
                    <input
                      type="text"
                      value={editForm.packing_date || ''}
                      onChange={e => setEditForm({ ...editForm, packing_date: e.target.value })}
                      placeholder={t('menu1.edit_modal.packing_placeholder', '예: 2026-12-30 또는 packed')}
                      style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }}
                    />
                  </CopyableField>
                </div>

                {/* Row 5: Buying - S/O */}
                <div>
                  <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Buying</label>
                  <CopyableField value={editForm.price}>
                    <input type="text" value={editForm.price} onChange={e => setEditForm({ ...editForm, price: e.target.value })} placeholder="구매가(€)" style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }} />
                  </CopyableField>
                </div>
                <div>
                  <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>S/O</label>
                  <CopyableField value={editForm.so_no}>
                    <input type="text" value={editForm.so_no} onChange={e => setEditForm({ ...editForm, so_no: e.target.value })} placeholder={t('menu1.edit_modal.so_placeholder', 'S/O 번호')} style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }} />
                  </CopyableField>
                </div>

                {/* Row 6: Incoterms - Port */}
                <div>
                  <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Incoterms</label>
                  <select
                    value={editForm.incoterms}
                    onChange={e => setEditForm({ ...editForm, incoterms: e.target.value })}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }}
                  >
                    <option value="">-- Incoterms 선택 --</option>
                    {editForm.incoterms && !incotermCodes.some(term => term.incoterm_code === editForm.incoterms) && (
                      <option value={editForm.incoterms}>{editForm.incoterms}</option>
                    )}
                    {incotermCodes.map(term => (
                      <option key={term.incoterm_code} value={term.incoterm_code}>{term.incoterm_code}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Port</label>
                  <select
                    value={editForm.destination_port}
                    onChange={e => setEditForm({ ...editForm, destination_port: e.target.value })}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }}
                  >
                    <option value="">-- 항구 선택 --</option>
                    {editForm.destination_port && !portCodes.some(port => port.port_code === editForm.destination_port) && (
                      <option value={editForm.destination_port}>{editForm.destination_port}</option>
                    )}
                    {portCodes.map(port => (
                      <option key={port.port_code} value={port.port_code}>{port.port_code}</option>
                    ))}
                  </select>
                </div>

                {/* Row 7: SPEC */}
                <div style={{ gridColumn: '1 / -1' }}>
                  <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Spec</label>
                  <CopyableField value={editForm.detail_spec}>
                    <input type="text" value={editForm.detail_spec} onChange={e => setEditForm({ ...editForm, detail_spec: e.target.value })} placeholder={t('menu1.edit_modal.detail_placeholder', '상세 스펙')} style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }} />
                  </CopyableField>
                </div>

                {/* Row 8: REMARK */}
                <div style={{ gridColumn: '1 / -1' }}>
                  <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Remark</label>
                  <CopyableField value={editForm.remark} multiline>
                    <textarea value={editForm.remark} onChange={e => setEditForm({ ...editForm, remark: e.target.value })} placeholder={t('menu1.edit_modal.remark_placeholder', '비고 작성')} style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)', resize: 'vertical', minHeight: '80px' }} />
                  </CopyableField>
                </div>
              </div>
              </div>
              <div className="modal-footer" style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                <button type="button" onClick={() => setEditingOrder(null)} className="btn btn-outline" style={{ padding: '6px 12px', fontSize: '0.85rem' }}>{t('menu1.edit_modal.cancel')}</button>
                <button type="submit" className="btn btn-primary" style={{ padding: '6px 12px', fontSize: '0.85rem' }}>{t('menu1.edit_modal.save')}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 선박(주문화물) 추적 팝업 모달 */}
      <DealerVesselTrackingModal
        isOpen={trackingModalOpen}
        onClose={() => setTrackingModalOpen(false)}
        selectedOrder={selectedTrackingOrder}
        timelineOrders={sortedOrders}
        shipmentsMap={shipmentsMap}
      />

      {currentRole === 'SCM_ADMIN' && (
        <BulkInStockModal
          isOpen={bulkInStockOpen}
          onClose={() => setBulkInStockOpen(false)}
          onSuccess={() => fetchOrders(false)}
        />
      )}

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
