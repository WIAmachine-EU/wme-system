import React, { useState, useEffect } from 'react';
import { Search, FileSpreadsheet, Download, Box, Package, ChevronRight, X, Truck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useStickyTableHeader } from '../../hooks/useStickyTableHeader';
import { formatWarehouseLocation } from '../../utils/masterCodeMatcher';
import PickupDetailModal, {
  formatPickupDateOnly,
  hasOrderPickupInfo,
} from '../../components/PickupDetailModal';
import OrderSummaryModal, { SummaryIcon } from '../../components/OrderSummaryModal';

const CustomsIcon = ({ size = 15 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="currentColor"
    style={{ flexShrink: 0, display: 'block' }}
    aria-hidden="true"
  >
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M24 10H0V7.5C0 6.18 0.72 5.28 1.9 4.68L10.7 0.4C11.52 0.02 12.48 0.02 13.3 0.4L22.1 4.68C23.28 5.28 24 6.18 24 7.5V10ZM22 8V7.22L12 2.02L2 7.22V8H22Z"
    />
    <rect x="3" y="10" width="2" height="8" />
    <rect x="8" y="10" width="2" height="8" />
    <rect x="14" y="10" width="2" height="8" />
    <rect x="19" y="10" width="2" height="8" />
    <rect x="1" y="18" width="22" height="2" />
    <rect x="0" y="22" width="24" height="2" />
  </svg>
);

function CustomsClearanceModal({ isOpen, onClose, order, clearanceDate }) {
  const { t } = useTranslation();
  if (!isOpen || !order) return null;

  const formatDate = (val) => {
    if (!val) return '-';
    const d = new Date(val);
    if (isNaN(d.getTime())) return String(val);
    return d.toLocaleDateString();
  };

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
        backgroundColor: 'rgba(0,0,0,0.4)', backdropFilter: 'blur(4px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999
      }}
    >
      <div
        className="glass-card"
        onClick={(e) => e.stopPropagation()}
        style={{ width: '90%', maxWidth: '460px', padding: '24px', position: 'relative', boxShadow: '0 10px 25px rgba(0,0,0,0.2)' }}
      >
        <button
          type="button"
          onClick={onClose}
          style={{ position: 'absolute', top: '16px', right: '16px', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-primary)' }}
        >
          <X size={20} />
        </button>

        <h2 style={{ margin: '0 0 18px 0', fontSize: '1.15rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ color: 'rgb(10, 28, 143)', display: 'inline-flex' }}>
            <CustomsIcon size={18} />
          </span>
          {t('dealer_sales_archive.customs_modal_title', '수입통관 완료 정보')}
        </h2>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ fontSize: '0.95rem', fontWeight: 600, color: 'var(--text-primary)', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px', display: 'flex', flexWrap: 'wrap', gap: '14px' }}>
            <span>• {order.product_model?.model_name || '-'}</span>
            <span>• P/O : <span style={{ color: 'var(--accent-cyan)' }}>{order.reference_no || '-'}</span></span>
            {order.serial_number && <span>• S/N : {order.serial_number}</span>}
          </div>

          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '16px 18px',
            borderRadius: '10px',
            backgroundColor: 'var(--bg-secondary)',
            border: '1px solid var(--border-color)'
          }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                {t('dealer_sales_archive.customs_clearance_date', '통관 완료 일자')}
              </span>
              <span style={{ fontSize: '1.15rem', fontWeight: 700, color: 'rgb(10, 28, 143)' }}>
                {formatDate(clearanceDate)}
              </span>
            </div>
            <span style={{
              padding: '4px 10px',
              borderRadius: '999px',
              fontSize: '0.78rem',
              fontWeight: 700,
              backgroundColor: 'rgba(16, 185, 129, 0.14)',
              color: '#059669',
              border: '1px solid rgba(16, 185, 129, 0.35)'
            }}>
              {t('dealer_sales_archive.customs_completed', '통관 완료')}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function CargoDetailModal({ isOpen, onClose, serialNumber, modelName }) {
  const { t } = useTranslation();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (isOpen && serialNumber) {
      setLoading(true);
      fetch(`/api/cargo-details/${encodeURIComponent(serialNumber)}`)
        .then(res => {
          if (!res.ok) throw new Error('Not found');
          return res.json();
        })
        .then(data => {
          setData(Array.isArray(data) ? data : [data]);
          setLoading(false);
        })
        .catch(err => {
          setData([]);
          setLoading(false);
        });
    }
  }, [isOpen, serialNumber]);

  if (!isOpen) return null;

  const displayData = data && data.length > 0 ? data : [{}, {}];

  return (
    <div style={{
      position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
      backgroundColor: 'rgba(0,0,0,0.4)', backdropFilter: 'blur(4px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999
    }}>
      <div className="glass-card" style={{ width: '90%', maxWidth: '850px', padding: '24px', position: 'relative', boxShadow: '0 10px 25px rgba(0,0,0,0.2)' }}>
        <button onClick={onClose} style={{ position: 'absolute', top: '16px', right: '16px', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-primary)' }}>
          <X size={20} />
        </button>
        <h2 style={{ margin: '0 0 20px 0', fontSize: '1.2rem', color: 'var(--text-primary)' }}>
          ◎ Machine Details
        </h2>

        {loading ? (
          <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text-muted)' }}>{t('common.loading', 'Loading data...')}</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            <div style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)', borderBottom: '2px solid var(--border-color)', paddingBottom: '12px' }}>
              <span style={{ marginRight: '28px' }}>• {modelName || '-'}</span>
              <span>• S/N : <span style={{ color: 'var(--accent-cyan)' }}>{serialNumber || '-'}</span></span>
            </div>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
              {(data && data.length > 0 ? data : [{}]).map((item, idx) => (
                <React.Fragment key={idx}>
                  {idx > 0 && <hr style={{ border: 'none', borderTop: '1px dashed var(--border-color)', margin: '0' }} />}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '0.95rem', color: 'var(--text-secondary)' }}>
                    <div>
                      <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>• Item:</span> {item.item === 'CC' ? 'C/C' : (item.item || '-')}
                    </div>
                    
                    <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap' }}>
                      <div>
                        <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>• Box:</span> {item.qty || '-'}
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>• Box No:</span> {item.box_no || '-'}
                      </div>
                    </div>
                    
                    <div>
                      <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>• Dimension (L/W/H cm):</span> <span style={{ fontFamily: 'SUITE', fontWeight: 750, color: 'rgb(255, 87, 51)' }}>{item.dimensions || '-'}</span>
                    </div>
                    
                    <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap' }}>
                      <div>
                        <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>• N.W(KG):</span> {item.net_weight || '-'}
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>• G.W(KG):</span> <span style={{ color: 'rgb(255, 87, 51)' }}>{item.gross_weight || '-'}</span>
                      </div>
                    </div>
                  </div>
                </React.Fragment>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

const getStatusLabel = (status) => {
  switch (status) {
    case 'CONFIRMED': return 'Order';
    case 'IN_PRODUCTION': return 'In Production';
    case 'SHIPPING':
    case 'SHIPPED': return 'Shipping';
    case 'ARRIVED':
    case 'PORT_ARRIVED': return 'Arrived';
    case 'IN_STOCK': return 'In Warehouse';
    case 'DISPATCHED': return 'Dispatched';
    case 'SOLD': return 'Complete';
    default: return status || '-';
  }
};

const getStatusColor = (status) => {
  switch (status) {
    case 'CONFIRMED': return '#3b82f6';
    case 'IN_PRODUCTION': return '#8b5cf6';
    case 'SHIPPING':
    case 'SHIPPED': return '#f59e0b';
    case 'ARRIVED':
    case 'PORT_ARRIVED': return '#ec4899';
    case 'IN_STOCK': return '#10b981';
    case 'DISPATCHED':
    case 'SOLD': return '#6b7280';
    default: return '#9ca3af';
  }
};

export default function DealerSalesArchive({ isMobileView, dealerCompanyId, dealerCompanyName }) {
  const { t } = useTranslation();
  const { cardRef, toolbarRef } = useStickyTableHeader(!isMobileView);
  const [orders, setOrders] = useState([]);
  const [portCodes, setPortCodes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [selectedSN, setSelectedSN] = useState(null);
  const [selectedModel, setSelectedModel] = useState(null);

  const [customsModalOpen, setCustomsModalOpen] = useState(false);
  const [selectedCustomsOrder, setSelectedCustomsOrder] = useState(null);
  const [selectedCustomsDate, setSelectedCustomsDate] = useState(null);

  const [pickupModalOrder, setPickupModalOrder] = useState(null);
  const [summaryModalOrder, setSummaryModalOrder] = useState(null);

  const getCustomsClearanceDate = (order) =>
    order?.customs_clearance_date || order?.customs_completed_at || null;

  const getWarehouseDisplay = (order) =>
    formatWarehouseLocation(order?.warehouse, order?.destination_port, order?.shipment?.pod);

  const fetchSoldOrders = async () => {
    setLoading(true);
    try {
      const ordersUrl = dealerCompanyId
        ? `/api/orders?dealer_id=${encodeURIComponent(dealerCompanyId)}`
        : '/api/orders';
      const [ordersRes, portsRes] = await Promise.all([
        fetch(ordersUrl),
        fetch('/api/master-data/port-codes')
      ]);
      if (portsRes.ok) {
        const portsData = await portsRes.json();
        setPortCodes(Array.isArray(portsData) ? portsData : []);
      }

      if (ordersRes.ok) {
        const data = await ordersRes.json();
        if (Array.isArray(data)) {
          const scopedData = dealerCompanyId
            ? data.filter(o => Number(o.dealer_company_id) === Number(dealerCompanyId))
            : data;
          // Sort by order date descending
          const sortedData = scopedData.sort((a, b) => {
            const dateA = a.dealer_order_date || a.created_at;
            const dateB = b.dealer_order_date || b.created_at;
            return new Date(dateB) - new Date(dateA);
          });
          setOrders(sortedData);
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
    fetchSoldOrders();
  }, [dealerCompanyId]);

  // 도착지 항구 표준화 함수
  const getStandardPort = (rawPort) => {
    if (!rawPort || rawPort === '-') return '-';
    if (!portCodes || portCodes.length === 0) return rawPort;
    const lowerRaw = String(rawPort).toLowerCase().trim();
    const exactMatch = portCodes.find(p => p.port_code.toLowerCase() === lowerRaw);
    if (exactMatch) return exactMatch.port_code;
    const startsMatch = portCodes.find(p => p.port_code.toLowerCase().startsWith(lowerRaw));
    if (startsMatch) return startsMatch.port_code;
    return rawPort;
  };

  // P/O (reference_no) 기준 동일한 PORT 정보 매핑 맵
  const poPortMap = React.useMemo(() => {
    const map = {};
    orders.forEach(o => {
      const po = (o.reference_no || '').trim();
      if (!po) return;
      const rawPort = o.destination_port || o.shipment?.pod;
      if (rawPort && (!map[po] || map[po] === '-')) {
        map[po] = rawPort;
      }
    });
    return map;
  }, [orders]);

  // 주문별 P/O 기준 도착항 반환 함수
  const getOrderPort = (order) => {
    const po = (order.reference_no || '').trim();
    const rawPort = (po && poPortMap[po]) || order.destination_port || order.shipment?.pod || '';
    return getStandardPort(rawPort);
  };

  const handleExportCSV = () => {
    if (sortedOrders.length === 0) return;

    const headers = ['Date', 'Order No', 'Model', 'NC', 'S/N', 'P/O', 'Port', 'Cargo', 'Customs', 'Pickup', 'Summary', 'Status'];
    const escapeCsv = (val) => `"${String(val ?? '-').replace(/"/g, '""')}"`;
    const rows = sortedOrders.map(order => {
      const clearanceDate = getCustomsClearanceDate(order);
      return [
        escapeCsv(order.dealer_order_date || order.created_at ? new Date(order.dealer_order_date || order.created_at).toLocaleDateString() : '-'),
        escapeCsv(order.dealer_order_no || '-'),
        escapeCsv(order.product_model ? order.product_model.model_name : '-'),
        escapeCsv(order.nc || '-'),
        escapeCsv(order.serial_number || '-'),
        escapeCsv(order.reference_no || '-'),
        escapeCsv(getOrderPort(order)),
        escapeCsv(order.serial_number && order.has_cargo_detail ? 'cm / kg' : '-'),
        escapeCsv(clearanceDate ? new Date(clearanceDate).toLocaleDateString() : '-'),
        escapeCsv(
          formatPickupDateOnly(order.pickup_date || order.pickup_doc_date) ||
          (hasOrderPickupInfo(order) ? 'Picked Up' : '-')
        ),
        escapeCsv(order.current_status === 'SOLD' ? (order.sales_month || 'Complete') : '-'),
        escapeCsv(getStatusLabel(order.current_status))
      ];
    });

    let csvContent = "data:text/csv;charset=utf-8,\uFEFF"
      + headers.join(",") + "\n"
      + rows.map(e => e.join(",")).join("\n");

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `my_purchases_${new Date().getTime()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const filteredOrders = orders.filter(o => {
    const s = searchQuery.toLowerCase().trim();
    if (!s) return true;
    const orderNo = (o.dealer_order_no || '').toLowerCase();
    const sn = (o.serial_number || '').toLowerCase();
    const mn = (o.product_model?.model_name || '').toLowerCase();
    const po = (o.reference_no || '').toLowerCase();
    const nc = (o.nc || '').toLowerCase();
    const port = getOrderPort(o).toLowerCase();
    return orderNo.includes(s) || sn.includes(s) || mn.includes(s) || po.includes(s) || nc.includes(s) || port.includes(s);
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
      case 'order_date': {
        const timeA = new Date(a.dealer_order_date || a.created_at || 0).getTime();
        const timeB = new Date(b.dealer_order_date || b.created_at || 0).getTime();
        return sortConfig.direction === 'asc' ? timeA - timeB : timeB - timeA;
      }
      case 'order_no':
        valA = a.dealer_order_no || '';
        valB = b.dealer_order_no || '';
        break;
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
      case 'status':
        valA = getStatusLabel(a.current_status) || '';
        valB = getStatusLabel(b.current_status) || '';
        break;
      case 'port':
        valA = getOrderPort(a);
        valB = getOrderPort(b);
        break;
      case 'cargo':
        valA = a.serial_number && a.has_cargo_detail ? '1' : '';
        valB = b.serial_number && b.has_cargo_detail ? '1' : '';
        break;
      case 'customs': {
        const dA = getCustomsClearanceDate(a);
        const dB = getCustomsClearanceDate(b);
        valA = formatPickupDateOnly(dA) || (dA ? String(dA) : '');
        valB = formatPickupDateOnly(dB) || (dB ? String(dB) : '');
        break;
      }
      case 'pickup':
        valA = formatPickupDateOnly(a.pickup_date || a.pickup_doc_date) || (hasOrderPickupInfo(a) ? '1' : '');
        valB = formatPickupDateOnly(b.pickup_date || b.pickup_doc_date) || (hasOrderPickupInfo(b) ? '1' : '');
        break;
      case 'summary':
        valA = a.current_status === 'SOLD' ? (a.sales_month || '1') : '';
        valB = b.current_status === 'SOLD' ? (b.sales_month || '1') : '';
        break;
      default:
        return 0;
    }
    const cmp = String(valA).localeCompare(String(valB), undefined, { numeric: true, sensitivity: 'base' });
    return sortConfig.direction === 'asc' ? cmp : -cmp;
  });

  const renderSortHeader = (key, label, width = '12%', align = 'center') => {
    const isSorted = sortConfig.key === key;
    return (
      <th
        style={{
          width,
          textAlign: align,
          fontWeight: 'bold',
          textTransform: 'none',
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

  const openCargoModal = (sn, model) => {
    if (!sn) return;
    setSelectedSN(sn);
    setSelectedModel(model);
    setModalOpen(true);
  };

  const openCustomsModal = (order, clearanceDate) => {
    if (!order || !clearanceDate) return;
    setSelectedCustomsOrder(order);
    setSelectedCustomsDate(clearanceDate);
    setCustomsModalOpen(true);
  };

  const openPickupModal = (order) => {
    if (!order) return;
    setPickupModalOrder(order);
  };

  const openSummaryModal = (order) => {
    if (!order || order.current_status !== 'SOLD') return;
    setSummaryModalOrder(order);
  };

  const activePickupOrder = pickupModalOrder
    ? (orders.find(o => o.id === pickupModalOrder.id) || pickupModalOrder)
    : null;

  const activeSummaryOrder = summaryModalOrder
    ? (orders.find(o => o.id === summaryModalOrder.id) || summaryModalOrder)
    : null;

  return (
    <div className="page-body">
      <CargoDetailModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        serialNumber={selectedSN}
        modelName={selectedModel}
      />
      <CustomsClearanceModal
        isOpen={customsModalOpen}
        onClose={() => setCustomsModalOpen(false)}
        order={selectedCustomsOrder}
        clearanceDate={selectedCustomsDate}
      />
      <PickupDetailModal
        isOpen={Boolean(activePickupOrder)}
        onClose={() => setPickupModalOrder(null)}
        order={activePickupOrder}
        warehouseDisplay={activePickupOrder ? getWarehouseDisplay(activePickupOrder) : '-'}
        isAdmin={false}
        fallbackDealerName={dealerCompanyName}
      />
      <OrderSummaryModal
        isOpen={Boolean(activeSummaryOrder)}
        onClose={() => setSummaryModalOrder(null)}
        order={activeSummaryOrder}
        portDisplay={activeSummaryOrder ? getOrderPort(activeSummaryOrder) : '-'}
        warehouseDisplay={activeSummaryOrder ? getWarehouseDisplay(activeSummaryOrder) : '-'}
        customsDate={activeSummaryOrder ? getCustomsClearanceDate(activeSummaryOrder) : null}
        fallbackDealerName={dealerCompanyName}
      />

      <div style={{ marginBottom: '24px', paddingTop: '4px', paddingLeft: '28px' }}>
        <h1 style={{ fontSize: '1.8rem', marginBottom: '4px' }}>{t('sidebar.dealer_menu.sales_archive', '메뉴3. 내 구매 내역')}</h1>
      </div>

      <div ref={cardRef} className="glass-card no-hover-bg" style={{ padding: isMobileView ? '20px' : '28px', marginBottom: '32px' }}>
        <div ref={toolbarRef} className="sticky-freeze-toolbar">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
          <div>
            <h2 style={{ fontSize: '1.3rem', display: 'flex', alignItems: 'center', gap: '10px', margin: 0 }}>
              {t('dealer_sales_archive.list_title', 'My Order List')} ({filteredOrders.length})
            </h2>
          </div>

          <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap', width: isMobileView ? '100%' : 'auto' }}>
            <div style={{ position: 'relative', flex: isMobileView ? 1 : 'none' }}>
              <Search size={16} color="var(--text-muted)" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
              <input
                type="text"
                placeholder="search"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                style={{
                  background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-primary)',
                  padding: '8px 14px 8px 36px', borderRadius: '10px', fontSize: '0.85rem', width: isMobileView ? '100%' : '240px'
                }}
              />
            </div>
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
                padding: '8px 14px', borderRadius: '10px', fontSize: '0.85rem', cursor: 'pointer', outline: 'none'
              }}
              title={t('common.sort_by', '정렬 기준')}
            >
              <option value="">{t('common.sort_default', '기본 정렬')}</option>
              <option value="order_date_asc">Date ▲ {t('common.sort_oldest', '(과거순)')}</option>
              <option value="order_date_desc">Date ▼ {t('common.sort_newest', '(최신순)')}</option>
              <option value="order_no_asc">Order No ▲</option>
              <option value="order_no_desc">Order No ▼</option>
              <option value="model_asc">Model ▲ {t('common.sort_asc', '(오름차순)')}</option>
              <option value="model_desc">Model ▼ {t('common.sort_desc', '(내림차순)')}</option>
              <option value="nc_asc">NC ▲</option>
              <option value="nc_desc">NC ▼</option>
              <option value="sn_asc">S/N ▲</option>
              <option value="sn_desc">S/N ▼</option>
              <option value="po_asc">P/O ▲</option>
              <option value="po_desc">P/O ▼</option>
              <option value="port_asc">Port ▲</option>
              <option value="port_desc">Port ▼</option>
              <option value="cargo_asc">Cargo ▲</option>
              <option value="cargo_desc">Cargo ▼</option>
              <option value="customs_asc">{t('dealer_sales_archive.header_customs', 'Customs')} ▲</option>
              <option value="customs_desc">{t('dealer_sales_archive.header_customs', 'Customs')} ▼</option>
              <option value="pickup_asc">Pickup ▲</option>
              <option value="pickup_desc">Pickup ▼</option>
              <option value="summary_asc">Summary ▲</option>
              <option value="summary_desc">Summary ▼</option>
              <option value="status_asc">Status ▲</option>
              <option value="status_desc">Status ▼</option>
            </select>
            <button onClick={handleExportCSV} className="btn btn-outline" style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 14px', fontSize: '0.85rem' }}>
              <Download size={16} /> Export
            </button>
          </div>
        </div>
        </div>

        <div className="data-table-container full-bleed sticky-freeze-table">
          {loading ? (
            <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>{t('common.loading', 'Loading data...')}</div>
          ) : isMobileView ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {sortedOrders.length > 0 ? (
                sortedOrders.map((order, index) => {
                  const statusColor = getStatusColor(order.current_status);
                  const hasPickup = hasOrderPickupInfo(order);
                  const pickupDateText = formatPickupDateOnly(order.pickup_date || order.pickup_doc_date);
                  const hasCargo = Boolean(order.serial_number && order.has_cargo_detail);
                  const customsClearanceDate = getCustomsClearanceDate(order);
                  const isCustomsCleared = Boolean(customsClearanceDate);
                  const isSummaryReady = order.current_status === 'SOLD';
                  return (
                    <div key={order.id} style={{ 
                      background: 'var(--bg-card, #ffffff)', 
                      border: '1px solid var(--border-color)', 
                      borderRadius: '12px', 
                      padding: '16px',
                      boxShadow: '0 2px 8px rgba(0,0,0,0.05)'
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '16px', alignItems: 'flex-start' }}>
                        <div>
                          <span style={{ fontSize: '12px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>No. {index + 1}</span>
                          <span style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: '1.1rem' }}>
                            {order.product_model ? order.product_model.model_name : '-'}
                          </span>
                        </div>
                        <span style={{
                          display: 'inline-block', padding: '4px 10px', borderRadius: '6px',
                          fontWeight: 600, fontSize: '12px', whiteSpace: 'nowrap',
                          backgroundColor: `${statusColor}20`, color: statusColor, border: `1px solid ${statusColor}40`
                        }}>
                          {getStatusLabel(order.current_status)}
                        </span>
                      </div>
                      
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '16px', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
                        <div><span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginBottom: '2px' }}>Date</span>{order.dealer_order_date || order.created_at ? new Date(order.dealer_order_date || order.created_at).toLocaleDateString() : '-'}</div>
                        <div><span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginBottom: '2px' }}>Order No</span><span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{order.dealer_order_no || '-'}</span></div>
                        <div><span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginBottom: '2px' }}>NC</span>{order.nc || '-'}</div>
                        <div><span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginBottom: '2px' }}>S/N</span><span style={{ fontWeight: 600 }}>{order.serial_number || '-'}</span></div>
                        <div><span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginBottom: '2px' }}>P/O</span><span style={{ fontWeight: 500 }}>{order.reference_no || '-'}</span></div>
                        <div><span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginBottom: '2px' }}>Port</span><span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{getOrderPort(order)}</span></div>
                        <div>
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginBottom: '2px' }}>Pickup</span>
                          {hasPickup ? (
                            <span style={{ color: 'rgb(10, 28, 143)', fontWeight: 600 }}>
                              {pickupDateText || t('dispatch.btn_pickup', '픽업')}
                            </span>
                          ) : (
                            <span>-</span>
                          )}
                        </div>
                      </div>
                      
                      <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '16px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                        <button
                          onClick={() => hasCargo && openCargoModal(order.serial_number, order.product_model ? order.product_model.model_name : '')}
                          disabled={!hasCargo}
                          className={hasCargo ? 'btn-wia-gold-hover' : undefined}
                          style={{
                            flex: 1,
                            background: hasCargo ? 'rgb(10, 28, 143)' : 'transparent',
                            border: `1px solid ${hasCargo ? 'rgb(10, 28, 143)' : 'var(--border-color)'}`,
                            color: hasCargo ? '#ffffff' : 'var(--text-muted)',
                            fontFamily: 'SUITE, sans-serif',
                            fontWeight: hasCargo ? 600 : 400,
                            opacity: hasCargo ? 1 : 0.45,
                            padding: '10px', borderRadius: '8px', fontSize: '14px',
                            cursor: hasCargo ? 'pointer' : 'not-allowed',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            whiteSpace: 'nowrap',
                            transition: 'all 0.2s'
                          }}
                        >
                          {t('dispatch.btn_dimension', 'cm / kg')}
                        </button>
                        <button
                          type="button"
                          onClick={() => isCustomsCleared && openCustomsModal(order, customsClearanceDate)}
                          disabled={!isCustomsCleared}
                          className={isCustomsCleared ? 'btn-wia-gold-hover' : undefined}
                          title={
                            isCustomsCleared
                              ? t('dealer_sales_archive.customs_btn_tooltip', '통관 완료 일자 확인')
                              : t('dealer_sales_archive.customs_pending', '수입통관 대기 중')
                          }
                          style={{
                            flex: 1,
                            background: isCustomsCleared ? 'rgb(10, 28, 143)' : 'transparent',
                            border: `1px solid ${isCustomsCleared ? 'rgb(10, 28, 143)' : 'var(--border-color)'}`,
                            color: isCustomsCleared ? '#ffffff' : 'var(--text-muted)',
                            fontFamily: 'SUITE, sans-serif',
                            fontWeight: isCustomsCleared ? 600 : 400,
                            opacity: isCustomsCleared ? 1 : 0.45,
                            padding: '10px', borderRadius: '8px', fontSize: '14px',
                            cursor: isCustomsCleared ? 'pointer' : 'not-allowed',
                            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                            transition: 'all 0.2s'
                          }}
                        >
                          <CustomsIcon size={15} /> {t('dealer_sales_archive.header_customs', 'Customs')}
                        </button>
                        <button
                          type="button"
                          onClick={() => hasPickup && openPickupModal(order)}
                          disabled={!hasPickup}
                          className={hasPickup ? 'btn-wia-gold-hover' : undefined}
                          title={
                            hasPickup
                              ? t('dispatch.pickup_completed_tooltip', '픽업 정보 및 창고 출고증 확인')
                              : t('dispatch.pickup_pending', '픽업 대기 중')
                          }
                          aria-label={t('dispatch.header_pickup', '픽업')}
                          style={{
                            flex: 1,
                            background: hasPickup ? 'rgb(10, 28, 143)' : 'transparent',
                            border: `1px solid ${hasPickup ? 'rgb(10, 28, 143)' : 'var(--border-color)'}`,
                            color: hasPickup ? '#ffffff' : 'var(--text-muted)',
                            fontFamily: 'SUITE, sans-serif',
                            fontWeight: hasPickup ? 600 : 400,
                            opacity: hasPickup ? 1 : 0.45,
                            padding: '10px', borderRadius: '8px', fontSize: '14px',
                            cursor: hasPickup ? 'pointer' : 'not-allowed',
                            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                            transition: 'all 0.2s'
                          }}
                        >
                          <Truck size={15} /> {t('dispatch.btn_pickup', '픽업')}
                        </button>
                        <button
                          type="button"
                          onClick={() => isSummaryReady && openSummaryModal(order)}
                          disabled={!isSummaryReady}
                          className={isSummaryReady ? 'btn-wia-gold-hover' : undefined}
                          title={
                            isSummaryReady
                              ? t('dealer_sales_archive.summary_btn_tooltip', '최종 구매 종합 정보 및 인보이스 확인')
                              : t('dealer_sales_archive.summary_pending', 'Complete 상태 전환 후 확인 가능합니다.')
                          }
                          aria-label="Summary"
                          style={{
                            flex: 1,
                            background: isSummaryReady ? 'rgb(10, 28, 143)' : 'transparent',
                            border: `1px solid ${isSummaryReady ? 'rgb(10, 28, 143)' : 'var(--border-color)'}`,
                            color: isSummaryReady ? '#ffffff' : 'var(--text-muted)',
                            fontFamily: 'SUITE, sans-serif',
                            fontWeight: isSummaryReady ? 600 : 400,
                            opacity: isSummaryReady ? 1 : 0.45,
                            padding: '10px', borderRadius: '8px', fontSize: '14px',
                            cursor: isSummaryReady ? 'pointer' : 'not-allowed',
                            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                            transition: 'all 0.2s'
                          }}
                        >
                          <SummaryIcon size={15} /> Summary
                        </button>
                      </div>
                    </div>
                  )
                })
              ) : (
                <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>
                  내역이 존재하지 않습니다.
                </div>
              )}
            </div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th 
                    style={{ width: '3%', textAlign: 'center', fontWeight: 'bold', cursor: 'pointer', userSelect: 'none' }}
                    onClick={() => setSortConfig({ key: null, direction: 'asc' })}
                    title="기본 순서로 리셋"
                  >
                    *
                  </th>
                  {renderSortHeader('order_date', 'Date', '7.5%', 'center')}
                  {renderSortHeader('order_no', 'Order No', '8.5%', 'center')}
                  {renderSortHeader('model', 'Model', '10.5%', 'center')}
                  {renderSortHeader('nc', 'NC', '5.5%', 'center')}
                  {renderSortHeader('sn', 'S/N', '8.5%', 'center')}
                  {renderSortHeader('po', 'P/O', '8.5%', 'center')}
                  {renderSortHeader('port', 'Port', '8%', 'center')}
                  {renderSortHeader('cargo', 'Cargo', '7.5%', 'center')}
                  {renderSortHeader('customs', t('dealer_sales_archive.header_customs', 'Customs'), '7.5%', 'center')}
                  {renderSortHeader('pickup', 'Pickup', '7.5%', 'center')}
                  {renderSortHeader('summary', 'Summary', '7.5%', 'center')}
                  {renderSortHeader('status', 'Status', '10%', 'center')}
                </tr>
              </thead>
              <tbody>
                {sortedOrders.length > 0 ? (
                  sortedOrders.map((order, index) => {
                    const statusColor = getStatusColor(order.current_status);
                    const hasPickup = hasOrderPickupInfo(order);
                    const hasCargo = Boolean(order.serial_number && order.has_cargo_detail);
                    const customsClearanceDate = getCustomsClearanceDate(order);
                    const isCustomsCleared = Boolean(customsClearanceDate);
                    const isSummaryReady = order.current_status === 'SOLD';

                    return (
                      <tr key={order.id}>
                        <td style={{ padding: '13px 12px', textAlign: 'center', fontSize: '11px' }}>
                          <span style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>{index + 1}</span>
                        </td>
                        <td style={{ padding: '13px 12px', textAlign: 'center', fontSize: '11px' }}>
                          {order.dealer_order_date || order.created_at ? new Date(order.dealer_order_date || order.created_at).toLocaleDateString() : '-'}
                        </td>
                        <td style={{ padding: '13px 12px', textAlign: 'center', fontWeight: 500, fontSize: '11px', color: 'var(--text-primary)' }}>
                          {order.dealer_order_no || '-'}
                        </td>
                        <td style={{ padding: '13px 12px', textAlign: 'center', fontWeight: 600, fontSize: '11px' }}>
                          {order.product_model ? order.product_model.model_name : '-'}
                        </td>
                        <td style={{ padding: '13px 12px', textAlign: 'center', fontSize: '11px' }}>
                          {order.nc || '-'}
                        </td>
                        <td style={{ padding: '13px 12px', textAlign: 'center', fontSize: '11px' }}>
                          {order.serial_number || '-'}
                        </td>
                        <td style={{ padding: '13px 12px', textAlign: 'center', fontWeight: 500, fontSize: '11px' }}>
                          {order.reference_no || '-'}
                        </td>
                        <td style={{ padding: '13px 12px', textAlign: 'center', fontSize: '11px' }}>
                          <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>
                            {getOrderPort(order)}
                          </span>
                        </td>
                        <td style={{ padding: '13px 12px', textAlign: 'center', fontSize: '11px' }}>
                          <button
                            onClick={() => hasCargo && openCargoModal(order.serial_number, order.product_model ? order.product_model.model_name : '')}
                            disabled={!hasCargo}
                            className={hasCargo ? 'btn-wia-gold-hover' : undefined}
                            style={{
                              background: hasCargo ? 'rgb(10, 28, 143)' : 'transparent',
                              border: `1px solid ${hasCargo ? 'rgb(10, 28, 143)' : 'var(--border-color)'}`,
                              color: hasCargo ? '#ffffff' : 'var(--text-muted)',
                              fontFamily: 'SUITE, sans-serif',
                              fontWeight: hasCargo ? 600 : 400,
                              opacity: hasCargo ? 1 : 0.45,
                              padding: '5px 10px', borderRadius: '6px', fontSize: '11px',
                              cursor: hasCargo ? 'pointer' : 'not-allowed',
                              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                              whiteSpace: 'nowrap',
                              transition: 'all 0.2s'
                            }}
                          >
                            {t('dispatch.btn_dimension', 'cm / kg')}
                          </button>
                        </td>
                        <td style={{ padding: '13px 12px', textAlign: 'center', fontSize: '11px' }}>
                          <button
                            type="button"
                            onClick={() => isCustomsCleared && openCustomsModal(order, customsClearanceDate)}
                            disabled={!isCustomsCleared}
                            className={isCustomsCleared ? 'btn-wia-gold-hover' : undefined}
                            title={
                              isCustomsCleared
                                ? t('dealer_sales_archive.customs_btn_tooltip', '통관 완료 일자 확인')
                                : t('dealer_sales_archive.customs_pending', '수입통관 대기 중')
                            }
                            aria-label={t('dealer_sales_archive.header_customs', 'Customs')}
                            style={{
                              background: isCustomsCleared ? 'rgb(10, 28, 143)' : 'transparent',
                              border: `1px solid ${isCustomsCleared ? 'rgb(10, 28, 143)' : 'var(--border-color)'}`,
                              color: isCustomsCleared ? '#ffffff' : 'var(--text-muted)',
                              fontFamily: 'SUITE, sans-serif',
                              fontWeight: isCustomsCleared ? 600 : 400,
                              opacity: isCustomsCleared ? 1 : 0.45,
                              padding: '5px 10px', borderRadius: '6px', fontSize: '11px',
                              cursor: isCustomsCleared ? 'pointer' : 'not-allowed',
                              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                              transition: 'all 0.2s'
                            }}
                          >
                            <CustomsIcon size={15} />
                          </button>
                        </td>
                        <td style={{ padding: '13px 12px', textAlign: 'center', fontSize: '11px' }}>
                          <button
                            type="button"
                            onClick={() => hasPickup && openPickupModal(order)}
                            disabled={!hasPickup}
                            className={hasPickup ? 'btn-wia-gold-hover' : undefined}
                            title={
                              hasPickup
                                ? t('dispatch.pickup_completed_tooltip', '픽업 정보 및 창고 출고증 확인')
                                : t('dispatch.pickup_pending', '픽업 대기 중')
                            }
                            aria-label={t('dispatch.header_pickup', '픽업')}
                            style={{
                              background: hasPickup ? 'rgb(10, 28, 143)' : 'transparent',
                              border: `1px solid ${hasPickup ? 'rgb(10, 28, 143)' : 'var(--border-color)'}`,
                              color: hasPickup ? '#ffffff' : 'var(--text-muted)',
                              fontFamily: 'SUITE, sans-serif',
                              fontWeight: hasPickup ? 600 : 400,
                              opacity: hasPickup ? 1 : 0.45,
                              padding: '5px 10px', borderRadius: '6px', fontSize: '11px',
                              cursor: hasPickup ? 'pointer' : 'not-allowed',
                              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                              transition: 'all 0.2s'
                            }}
                          >
                            <Truck size={15} />
                          </button>
                        </td>
                        <td style={{ padding: '13px 12px', textAlign: 'center', fontSize: '11px' }}>
                          <button
                            type="button"
                            onClick={() => isSummaryReady && openSummaryModal(order)}
                            disabled={!isSummaryReady}
                            className={isSummaryReady ? 'btn-wia-gold-hover' : undefined}
                            title={
                              isSummaryReady
                                ? t('dealer_sales_archive.summary_btn_tooltip', '최종 구매 종합 정보 및 인보이스 확인')
                                : t('dealer_sales_archive.summary_pending', 'Complete 상태 전환 후 확인 가능합니다.')
                            }
                            aria-label="Summary"
                            style={{
                              background: isSummaryReady ? 'rgb(10, 28, 143)' : 'transparent',
                              border: `1px solid ${isSummaryReady ? 'rgb(10, 28, 143)' : 'var(--border-color)'}`,
                              color: isSummaryReady ? '#ffffff' : 'var(--text-muted)',
                              fontFamily: 'SUITE, sans-serif',
                              fontWeight: isSummaryReady ? 600 : 400,
                              opacity: isSummaryReady ? 1 : 0.45,
                              padding: '5px 10px', borderRadius: '6px', fontSize: '11px',
                              cursor: isSummaryReady ? 'pointer' : 'not-allowed',
                              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                              transition: 'all 0.2s'
                            }}
                          >
                            <SummaryIcon size={15} />
                          </button>
                        </td>
                        <td style={{ padding: '13px 12px', textAlign: 'center', fontSize: '11px' }}>
                          <span style={{
                            display: 'inline-block', width: '95px', textAlign: 'center', padding: '4px 8px', borderRadius: '4px',
                            fontWeight: 600, whiteSpace: 'nowrap', fontSize: '11px',
                            backgroundColor: `${statusColor}20`, color: statusColor, border: `1px solid ${statusColor}40`
                          }}>
                            {getStatusLabel(order.current_status)}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan="13" style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>
                      내역이 존재하지 않습니다.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
