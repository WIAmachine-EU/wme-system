import React, { useState, useEffect, useRef } from 'react';
import { Search, Download, Edit, Archive, X, Calendar, CheckCircle2, Clock, Check, FileText, DollarSign, Truck, RotateCcw, Package, Upload, Trash2, Paperclip } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import CopyableField from '../../components/CopyableField';
import { downloadPickupSlipPdf, formatFileSizeKb } from '../../components/PickupDetailModal';
import { useStickyTableHeader } from '../../hooks/useStickyTableHeader';
import { matchMasterCode, matchStandardPort } from '../../utils/masterCodeMatcher';

export default function AdminSalesArchive({ isMobileView }) {
  const { t } = useTranslation();
  const { cardRef, toolbarRef } = useStickyTableHeader(!isMobileView);
  const [orders, setOrders] = useState([]);

  // Master data for edit modal
  const [models, setModels] = useState([]);
  const [dealers, setDealers] = useState([]);
  const [ncCodes, setNcCodes] = useState([]);
  const [incotermCodes, setIncotermCodes] = useState([]);
  const [portCodes, setPortCodes] = useState([]);

  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [pickupFilter, setPickupFilter] = useState('ALL'); // 'ALL' | 'PICKED_UP' | 'PENDING_PICKUP'

  const [editingOrder, setEditingOrder] = useState(null);
  const [cancelSaleConfirmOpen, setCancelSaleConfirmOpen] = useState(false);
  const [cancelingSale, setCancelingSale] = useState(false);
  const [invoiceDocs, setInvoiceDocs] = useState([]);
  const [invoiceDocsLoading, setInvoiceDocsLoading] = useState(false);
  const [uploadingInvoice, setUploadingInvoice] = useState(false);
  const [deletingInvoiceId, setDeletingInvoiceId] = useState(null);
  const [downloadingInvoiceId, setDownloadingInvoiceId] = useState(null);
  const [invoiceDocError, setInvoiceDocError] = useState('');
  const invoiceFileInputRef = useRef(null);
  const [editForm, setEditForm] = useState({
    product_model_id: '',
    reference_no: '',
    nc: '',
    dealer_company_id: '',
    dealer_order_no: '',
    serial_number: '',
    so_no: '',
    dealer_order_date: '',
    order_month: '',
    sales_price: '',
    price: '',
    sales_month: '',
    pickup_date: '',
    destination_port: '',
    detail_spec: '',
    incoterms: '',
    etd: '',
    eta: '',
    vessel: '',
    remark: ''
  });

  const fetchData = async () => {
    setLoading(true);
    try {
      const [ordersRes, modelsRes, dealersRes, ncRes, incotermRes, portRes] = await Promise.all([
        fetch('/api/orders?sales_archive=true'),
        fetch('/api/models'),
        fetch('/api/dealers'),
        fetch('/api/master-data/nc-codes'),
        fetch('/api/master-data/incoterm-codes'),
        fetch('/api/master-data/port-codes')
      ]);
      const data = await ordersRes.json();
      const modelsData = await modelsRes.json();
      if (Array.isArray(data)) setOrders(data);
      if (Array.isArray(modelsData)) setModels(modelsData);
      setDealers(await dealersRes.json());
      setNcCodes(await ncRes.json());
      setIncotermCodes(await incotermRes.json());
      setPortCodes(await portRes.json());
    } catch (err) {
      console.error("Failed to fetch data:", err);
    } finally {
      setLoading(false);
    }
  };

  const fetchSoldOrdersOnly = async () => {
    try {
      const res = await fetch('/api/orders?sales_archive=true');
      const data = await res.json();
      if (Array.isArray(data)) {
        setOrders(data);
      }
    } catch (err) {
      console.error("Failed to fetch sold orders:", err);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const fetchOrderInvoiceDocs = async (orderId) => {
    if (!orderId) {
      setInvoiceDocs([]);
      return;
    }
    setInvoiceDocsLoading(true);
    setInvoiceDocError('');
    try {
      const res = await fetch(`/api/warehouse/orders/${orderId}/documents`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const invList = Array.isArray(data) ? data.filter(d => d.doc_type === 'INVOICE') : [];
      setInvoiceDocs(invList);
    } catch (err) {
      console.error('Failed to load invoice documents:', err);
      setInvoiceDocs([]);
    } finally {
      setInvoiceDocsLoading(false);
    }
  };

  useEffect(() => {
    setCancelSaleConfirmOpen(false);
    if (editingOrder?.id) {
      fetchOrderInvoiceDocs(editingOrder.id);
    } else {
      setInvoiceDocs([]);
      setInvoiceDocError('');
    }
  }, [editingOrder?.id]);

  const handleInvoiceFileUpload = async (e) => {
    const selectedFile = e.target.files?.[0];
    e.target.value = '';
    if (!selectedFile || !editingOrder?.id) return;
    if (!selectedFile.name.toLowerCase().endsWith('.pdf') && selectedFile.type !== 'application/pdf') {
      setInvoiceDocError(t('menu4.invoice_pdf_only', 'PDF 파일(.pdf)만 업로드할 수 있습니다.'));
      return;
    }

    setUploadingInvoice(true);
    setInvoiceDocError('');
    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      const res = await fetch(`/api/warehouse/orders/${editingOrder.id}/documents/invoice`, {
        method: 'POST',
        body: formData
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || t('menu4.invoice_pdf_upload_fail', '인보이스 PDF 업로드에 실패했습니다.'));
      }
      await fetchOrderInvoiceDocs(editingOrder.id);
      fetchSoldOrdersOnly();
    } catch (err) {
      setInvoiceDocError(err.message || t('menu4.invoice_pdf_upload_fail', '인보이스 PDF 업로드에 실패했습니다.'));
    } finally {
      setUploadingInvoice(false);
    }
  };

  const handleInvoiceDocDownload = async (doc) => {
    setDownloadingInvoiceId(doc.id);
    setInvoiceDocError('');
    try {
      await downloadPickupSlipPdf(doc.id, doc.display_filename || doc.original_filename || 'Invoice.pdf');
    } catch (err) {
      setInvoiceDocError(err.message || t('menu4.invoice_pdf_download_fail', '인보이스 PDF 다운로드 중 오류가 발생했습니다.'));
    } finally {
      setDownloadingInvoiceId(null);
    }
  };

  const handleInvoiceDocDelete = async (doc) => {
    if (!window.confirm(t('menu4.invoice_pdf_delete_confirm', '첨부된 인보이스 PDF 파일을 삭제하시겠습니까?'))) return;
    setDeletingInvoiceId(doc.id);
    setInvoiceDocError('');
    try {
      const res = await fetch(`/api/warehouse/documents/${doc.id}`, {
        method: 'DELETE'
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || t('menu4.invoice_pdf_delete_fail', '인보이스 PDF 삭제에 실패했습니다.'));
      }
      await fetchOrderInvoiceDocs(editingOrder.id);
      fetchSoldOrdersOnly();
    } catch (err) {
      setInvoiceDocError(err.message || t('menu4.invoice_pdf_delete_fail', '인보이스 PDF 삭제에 실패했습니다.'));
    } finally {
      setDeletingInvoiceId(null);
    }
  };

  // Format Helper Functions
  const formatDate = (dateStr) => {
    if (!dateStr) return '-';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return String(dateStr);
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      return `${yyyy}.${mm}.${dd}`;
    } catch {
      return String(dateStr);
    }
  };

  const formatOrderMonth = (val) => {
    if (!val) return '-';
    const s = String(val).trim();
    if (!s || s === '-') return '-';
    const m = s.match(/^(20\d{2})[-./](\d{1,2})(?:[-./]\d{1,2})?$/);
    if (m) {
      return `${m[1]}.${String(parseInt(m[2], 10)).padStart(2, '0')}`;
    }
    return s;
  };

  const toDateInputValue = (val) => {
    if (!val) return '';
    const s = String(val).trim();
    const isoMatch = s.match(/^(\d{4}-\d{2}-\d{2})/);
    if (isoMatch) return isoMatch[1];
    try {
      const d = new Date(s);
      if (isNaN(d.getTime())) return '';
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      return `${yyyy}-${mm}-${dd}`;
    } catch {
      return '';
    }
  };

  const toMonthInputValue = (val) => {
    if (!val) return '';
    const s = String(val).trim();
    if (!s || s === '-') return '';
    const m = s.match(/^(20\d{2})[-./](\d{1,2})(?:[-./]\d{1,2})?$/);
    if (m) {
      return `${m[1]}-${String(parseInt(m[2], 10)).padStart(2, '0')}`;
    }
    return '';
  };

  const formatPrice = (val) => {
    if (!val && val !== 0) return '-';
    const clean = String(val).replace(/[^0-9.-]+/g, '');
    const num = parseFloat(clean);
    if (isNaN(num)) return String(val);
    return `€ ${num.toLocaleString()}`;
  };

  const handleExportCSV = () => {
    if (orders.length === 0) return;

    const headers = [
      t('menu4.header_no', '*'),
      t('menu4.header_order_month', 'Order Month'),
      t('menu4.header_dealer', 'Dealer'),
      t('menu4.header_order_date', 'Order Date'),
      t('menu4.header_model', 'Model'),
      t('menu4.header_sn', 'S/N'),
      t('menu4.header_po', 'P/O'),
      t('menu4.header_nc', 'NC'),
      t('menu4.header_sales_price', 'Selling'),
      t('menu4.header_buying_price', 'Buying'),
      t('menu4.header_sales_month', 'Invoice'),
      t('menu4.header_pickup', 'Pickup')
    ];
    const rows = sortedOrders.map((order, idx) => [
      idx + 1,
      formatOrderMonth(order.order_month),
      `"${(order.dealer_company?.name || '-').replace(/"/g, '""')}"`,
      order.dealer_order_date ? formatDate(order.dealer_order_date) : (order.created_at ? formatDate(order.created_at) : '-'),
      `"${(order.product_model?.model_name || '-').replace(/"/g, '""')}"`,
      `"${(order.serial_number || '-').replace(/"/g, '""')}"`,
      `"${(order.reference_no || '-').replace(/"/g, '""')}"`,
      `"${(order.nc || '-').replace(/"/g, '""')}"`,
      order.sales_price ? `"${formatPrice(order.sales_price)}"` : '-',
      order.price ? `"${formatPrice(order.price)}"` : '-',
      order.sales_month || '-',
      order.pickup_date ? formatDate(order.pickup_date) : '-'
    ]);

    let csvContent = "data:text/csv;charset=utf-8,﻿"
      + headers.join(",") + "\n"
      + rows.map(e => e.join(",")).join("\n");

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `sales_list_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Filtering
  const filteredOrders = orders.filter(o => {
    // 1. Pickup filter (ALL | PICKED_UP | PENDING_PICKUP)
    const isPickedUp = !!o.pickup_date;
    if (pickupFilter === 'PICKED_UP' && !isPickedUp) return false;
    if (pickupFilter === 'PENDING_PICKUP' && isPickedUp) return false;

    // 2. Search query filter
    if (!searchQuery) return true;
    const s = searchQuery.toLowerCase().trim();
    const sn = (o.serial_number || '').toLowerCase();
    const mn = (o.product_model?.model_name || '').toLowerCase();
    const dn = (o.dealer_company?.name || '').toLowerCase();
    const po = (o.reference_no || '').toLowerCase();
    const dno = (o.dealer_order_no || '').toLowerCase();
    const nc = (o.nc || '').toLowerCase();
    const om = (o.order_month || '').toLowerCase();
    const omDash = om.replace(/\./g, '-');
    const sm = (o.sales_month || '').toLowerCase();
    return sn.includes(s) || mn.includes(s) || dn.includes(s) || po.includes(s) || dno.includes(s) || nc.includes(s) || om.includes(s) || omDash.includes(s) || sm.includes(s);
  });

  // Sorting (기본 정렬: Order Month 최신순)
  const DEFAULT_SORT_CONFIG = { key: 'order_month', direction: 'desc' };
  const [sortConfig, setSortConfig] = useState(DEFAULT_SORT_CONFIG);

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
      case 'order_month': {
        const fmtA = formatOrderMonth(a.order_month);
        const fmtB = formatOrderMonth(b.order_month);
        valA = fmtA === '-' ? '' : fmtA;
        valB = fmtB === '-' ? '' : fmtB;
        break;
      }
      case 'dealer':
        valA = a.dealer_company?.name || '';
        valB = b.dealer_company?.name || '';
        break;
      case 'model':
        valA = a.product_model?.model_name || '';
        valB = b.product_model?.model_name || '';
        break;
      case 'sn':
        valA = a.serial_number || '';
        valB = b.serial_number || '';
        break;
      case 'po':
        valA = a.reference_no || '';
        valB = b.reference_no || '';
        break;
      case 'nc':
        valA = a.nc || '';
        valB = b.nc || '';
        break;
      case 'order_date': {
        const timeA = new Date(a.dealer_order_date || a.created_at || 0).getTime();
        const timeB = new Date(b.dealer_order_date || b.created_at || 0).getTime();
        return sortConfig.direction === 'asc' ? timeA - timeB : timeB - timeA;
      }
      case 'sales_price': {
        const numA = parseFloat(String(a.sales_price || '').replace(/[^0-9.-]+/g, '')) || 0;
        const numB = parseFloat(String(b.sales_price || '').replace(/[^0-9.-]+/g, '')) || 0;
        return sortConfig.direction === 'asc' ? numA - numB : numB - numA;
      }
      case 'buying_price': {
        const numA = parseFloat(String(a.price || '').replace(/[^0-9.-]+/g, '')) || 0;
        const numB = parseFloat(String(b.price || '').replace(/[^0-9.-]+/g, '')) || 0;
        return sortConfig.direction === 'asc' ? numA - numB : numB - numA;
      }
      case 'sales_month':
        valA = a.sales_month || '';
        valB = b.sales_month || '';
        break;
      case 'pickup': {
        const timeA = a.pickup_date ? new Date(a.pickup_date).getTime() : 0;
        const timeB = b.pickup_date ? new Date(b.pickup_date).getTime() : 0;
        return sortConfig.direction === 'asc' ? timeA - timeB : timeB - timeA;
      }
      default:
        return 0;
    }
    const cmp = String(valA).localeCompare(String(valB), undefined, { numeric: true, sensitivity: 'base' });
    return sortConfig.direction === 'asc' ? cmp : -cmp;
  });

  const renderSortHeader = (key, label, width = '10%', align = 'left') => {
    const isSorted = sortConfig.key === key;
    return (
      <th
        style={{
          width,
          textAlign: align,
          fontWeight: 'bold',
          cursor: 'pointer',
          userSelect: 'none',
          transition: 'all 0.15s ease',
          whiteSpace: 'nowrap'
        }}
        onClick={() => handleSort(key)}
        className="sortable-th"
        title={`${label} ${isSorted ? (sortConfig.direction === 'asc' ? t('menu4.sort_desc_action', '내림차순 정렬') : t('menu4.sort_asc_action', '오름차순 정렬')) : t('menu4.sort_action', '정렬')}`}
      >
        <div style={{
          display: 'flex',
          width: '100%',
          alignItems: 'center',
          justifyContent: align === 'left' ? 'flex-start' : (align === 'right' ? 'flex-end' : 'center'),
          gap: '4px'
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

  // Edit Modal Handlers
  const openEditModal = (order) => {
    setEditingOrder(order);
    const matchedNc = matchMasterCode(order.nc, ncCodes, 'nc_code');
    const matchedPort = matchStandardPort(order.destination_port, portCodes);
    const matchedIncoterm = matchMasterCode(order.incoterms, incotermCodes, 'incoterm_code');

    setEditForm({
      product_model_id: order.product_model_id || '',
      reference_no: order.reference_no || '',
      nc: matchedNc,
      dealer_company_id: order.dealer_company_id || '',
      dealer_order_no: order.dealer_order_no || '',
      serial_number: order.serial_number || '',
      so_no: order.so_no || '',
      dealer_order_date: toDateInputValue(order.dealer_order_date),
      order_month: toMonthInputValue(order.order_month),
      sales_price: order.sales_price || '',
      price: order.price || '',
      sales_month: order.sales_month || '',
      pickup_date: toDateInputValue(order.pickup_date),
      destination_port: matchedPort,
      detail_spec: order.detail_spec || '',
      incoterms: matchedIncoterm,
      etd: toDateInputValue(order.etd || order.shipment?.etd),
      eta: toDateInputValue(order.eta || order.shipment?.eta),
      vessel: order.vessel || order.shipment?.vessel_name || '',
      remark: order.remark || ''
    });
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    try {
      const payload = {
        product_model_id: editForm.product_model_id ? parseInt(editForm.product_model_id, 10) : null,
        reference_no: editForm.reference_no,
        nc: editForm.nc,
        dealer_company_id: editForm.dealer_company_id ? parseInt(editForm.dealer_company_id, 10) : null,
        dealer_order_no: (editForm.dealer_order_no || '').trim() || null,
        serial_number: editForm.serial_number,
        so_no: editForm.so_no,
        dealer_order_date: editForm.dealer_order_date ? `${editForm.dealer_order_date}T00:00:00` : null,
        order_month: editForm.order_month ? formatOrderMonth(editForm.order_month) : null,
        sales_price: editForm.sales_price,
        price: editForm.price,
        sales_month: editForm.sales_month,
        pickup_date: editForm.pickup_date ? `${editForm.pickup_date}T00:00:00` : null,
        destination_port: editForm.destination_port,
        detail_spec: editForm.detail_spec,
        incoterms: editForm.incoterms,
        etd: editForm.etd ? `${editForm.etd}T00:00:00` : null,
        eta: editForm.eta ? `${editForm.eta}T00:00:00` : null,
        vessel: editForm.vessel,
        remark: editForm.remark
      };

      const res = await fetch(`/api/orders/${editingOrder.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        alert(t('menu1.update_success', '저장되었습니다.'));
        setEditingOrder(null);
        fetchSoldOrdersOnly();
      } else {
        const errData = await res.json().catch(() => ({}));
        alert(errData.detail || t('menu1.update_fail', '저장 실패'));
      }
    } catch (err) {
      console.error(err);
      alert(t('menu1.update_error', '오류 발생'));
    }
  };

  const isCancelSaleEligible = Boolean(
    editingOrder && String(editingOrder.reference_no || '').trim().toUpperCase().startsWith('F')
  );

  const handleConfirmCancelSale = async () => {
    if (!editingOrder?.id || cancelingSale) return;
    setCancelingSale(true);
    try {
      const res = await fetch(`/api/orders/${editingOrder.id}/cancel-sale`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' }
      });
      if (res.ok) {
        setCancelSaleConfirmOpen(false);
        setEditingOrder(null);
        await fetchSoldOrdersOnly();
        alert(t('menu4.cancel_sale_success', '판매가 취소되어 WIA 재고리스트(판매가능)로 복귀되었습니다.'));
      } else {
        const errData = await res.json().catch(() => ({}));
        alert(errData.detail || t('menu4.cancel_sale_fail', '판매취소 처리에 실패했습니다.'));
      }
    } catch (err) {
      console.error('Failed to cancel sale:', err);
      alert(t('menu4.cancel_sale_fail', '판매취소 처리에 실패했습니다.'));
    } finally {
      setCancelingSale(false);
    }
  };

  // Helper buttons for Edit Modal
  const setTodayPickup = () => {
    const today = new Date().toISOString().slice(0, 10);
    setEditForm(prev => ({ ...prev, pickup_date: today }));
  };

  const clearPickupDate = () => {
    setEditForm(prev => ({ ...prev, pickup_date: '' }));
  };

  const setCurrentOrderMonth = () => {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    setEditForm(prev => ({ ...prev, order_month: `${yyyy}-${mm}` }));
  };

  const clearOrderMonth = () => {
    setEditForm(prev => ({ ...prev, order_month: '' }));
  };

  const setCurrentMonth = () => {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    setEditForm(prev => ({ ...prev, sales_month: `${yyyy}.${mm}` }));
  };

  // Stats calculation
  const totalCount = orders.length;
  const pickedUpCount = orders.filter(o => !!o.pickup_date).length;
  const pendingPickupCount = orders.filter(o => !o.pickup_date).length;

  return (
    <div className="page-body">
      {/* Page Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', paddingTop: '4px', paddingLeft: '28px' }}>
        <div>
          <h1 style={{ fontSize: '1.8rem', marginBottom: '4px' }}>{t('menu4.page_title', '판매 목록')}</h1>
          {t('menu4.page_desc', '') && (
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem' }}>
              {t('menu4.page_desc', '')}
            </p>
          )}
        </div>
      </div>

      <div ref={cardRef} className="glass-card no-hover-bg" style={{ padding: '28px', marginBottom: '32px' }}>
        {/* Top Title */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <h2 style={{ fontSize: '1.3rem', display: 'flex', alignItems: 'center', gap: '10px', margin: 0 }}>
              <Archive size={20} color="var(--accent-blue)" />
              <span>{t('menu4.list_title', '매출 확정 장비')}</span>
            </h2>
          </div>
        </div>

        {/* Status Stat Bar + Search/Filter/Export Controls (틀 고정 대상) */}
        <div ref={toolbarRef} className="sticky-freeze-toolbar">
        <div style={{
          padding: isMobileView ? '14px 16px' : '12px 20px', backgroundColor: 'var(--bg-card)',
          border: '1px solid var(--border-color)', borderRadius: '12px',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap',
          boxShadow: '0 2px 8px rgba(0, 0, 0, 0.04)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: isMobileView ? '14px' : '22px', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{t('menu4.stat_total', '전체')}:</span>
              <span style={{ fontSize: '0.78rem', fontWeight: 'bold', color: 'var(--text-primary)' }}>{totalCount}</span>
            </div>
            <div style={{ height: '16px', width: '1px', backgroundColor: 'var(--border-color)' }}></div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{t('menu4.stat_picked_up', '픽업 완료')}:</span>
              <span style={{ fontSize: '0.78rem', fontWeight: 'bold', color: 'var(--status-stock, #10b981)' }}>{pickedUpCount}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{t('menu4.stat_pending_pickup', '픽업 대기(선매출)')}:</span>
              <span style={{ fontSize: '0.78rem', fontWeight: 'bold', color: 'var(--accent-amber, #f59e0b)' }}>{pendingPickupCount}</span>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', width: isMobileView ? '100%' : 'auto', marginLeft: isMobileView ? 0 : 'auto' }}>
            {/* Search Input */}
            <div style={{ position: 'relative', flex: isMobileView ? 1 : 'none' }}>
              <Search size={14} color="var(--text-muted)" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
              <input
                type="text"
                placeholder={t('menu4.search_placeholder', '검색 (모델, S/N, P/O, 딜러, 매출월...)')}
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                style={{
                  background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-primary)',
                  padding: '6px 11px 6px 32px', borderRadius: '10px', fontSize: '0.78rem', width: isMobileView ? '100%' : '220px',
                  outline: 'none', boxSizing: 'border-box'
                }}
              />
            </div>

            {/* Pickup / Pre-sale Status Filter */}
            <select
              value={pickupFilter}
              onChange={e => setPickupFilter(e.target.value)}
              style={{
                background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-primary)',
                padding: '6px 11px', borderRadius: '10px', fontSize: '0.78rem', cursor: 'pointer', outline: 'none',
                flex: isMobileView ? 1 : 'none'
              }}
            >
              <option value="ALL">{t('menu4.filter_pickup_all', '전체 출고/픽업 상태')}</option>
              <option value="PICKED_UP">{t('menu4.filter_picked_up', '출고/픽업 완료')}</option>
              <option value="PENDING_PICKUP">{t('menu4.filter_pending_pickup', '출고/픽업 대기 (선매출)')}</option>
            </select>

            {/* Sort Dropdown */}
            <select
              value={sortConfig.key ? `${sortConfig.key}_${sortConfig.direction}` : ""}
              onChange={e => {
                if (!e.target.value) {
                  setSortConfig(DEFAULT_SORT_CONFIG);
                } else {
                  const lastUnderscore = e.target.value.lastIndexOf('_');
                  const key = e.target.value.slice(0, lastUnderscore);
                  const direction = e.target.value.slice(lastUnderscore + 1);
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
              <option value="order_month_asc">{t('menu4.header_order_month', 'Order Month')} ▲</option>
              <option value="order_month_desc">{t('menu4.header_order_month', 'Order Month')} ▼</option>
              <option value="dealer_asc">{t('menu4.header_dealer', 'Dealer')} ▲</option>
              <option value="dealer_desc">{t('menu4.header_dealer', 'Dealer')} ▼</option>
              <option value="order_date_asc">{t('menu4.header_order_date', 'Order Date')} ▲ {t('common.sort_oldest', '(과거순)')}</option>
              <option value="order_date_desc">{t('menu4.header_order_date', 'Order Date')} ▼ {t('common.sort_newest', '(최신순)')}</option>
              <option value="model_asc">{t('menu4.header_model', 'Model')} ▲ {t('common.sort_asc', '(오름차순)')}</option>
              <option value="model_desc">{t('menu4.header_model', 'Model')} ▼ {t('common.sort_desc', '(내림차순)')}</option>
              <option value="sn_asc">{t('menu4.header_sn', 'S/N')} ▲</option>
              <option value="sn_desc">{t('menu4.header_sn', 'S/N')} ▼</option>
              <option value="po_asc">{t('menu4.header_po', 'P/O')} ▲</option>
              <option value="po_desc">{t('menu4.header_po', 'P/O')} ▼</option>
              <option value="nc_asc">{t('menu4.header_nc', 'NC')} ▲</option>
              <option value="nc_desc">{t('menu4.header_nc', 'NC')} ▼</option>
              <option value="sales_price_asc">{t('menu4.header_sales_price', 'Selling')} ▲ {t('common.sort_lowest', '(낮은순)')}</option>
              <option value="sales_price_desc">{t('menu4.header_sales_price', 'Selling')} ▼ {t('common.sort_highest', '(높은순)')}</option>
              <option value="buying_price_asc">{t('menu4.header_buying_price', 'Buying')} ▲ {t('common.sort_lowest', '(낮은순)')}</option>
              <option value="buying_price_desc">{t('menu4.header_buying_price', 'Buying')} ▼ {t('common.sort_highest', '(높은순)')}</option>
              <option value="sales_month_asc">{t('menu4.header_sales_month', 'Invoice')} ▲</option>
              <option value="sales_month_desc">{t('menu4.header_sales_month', 'Invoice')} ▼</option>
              <option value="pickup_asc">{t('menu4.header_pickup', 'Pickup')} ▲</option>
              <option value="pickup_desc">{t('menu4.header_pickup', 'Pickup')} ▼</option>
            </select>

            {/* CSV Export Button */}
            <button onClick={handleExportCSV} className="btn btn-primary" style={{ display: 'flex', alignItems: 'center', gap: '5px', padding: '6px 12px', borderRadius: '10px', fontSize: '0.78rem', whiteSpace: 'nowrap' }}>
              <Download size={14} /> Excel Export
            </button>
          </div>
        </div>
        </div>

        {/* Table Content */}
        {isMobileView ? (
          /* Mobile Card View */
          <div className="mobile-cards-grid">
            {loading ? (
              <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>{t('common.loading', 'Loading data...')}</div>
            ) : sortedOrders.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>{t('common.no_data', 'No sales history available.')}</div>
            ) : (
              sortedOrders.map((order, idx) => {
                const isPickedUp = !!order.pickup_date;
                return (
                  <div
                    key={order.id}
                    className="mobile-order-card"
                    onClick={() => openEditModal(order)}
                    style={{ cursor: 'pointer', transition: 'all 0.15s ease' }}
                  >
                    <div className="mobile-order-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <div>
                        <span style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '2px' }}>No. {idx + 1}</span>
                        <div style={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--text-primary)' }}>
                          {order.product_model ? order.product_model.model_name : '-'}
                        </div>
                      </div>
                      <div style={{ fontWeight: 700, color: 'var(--accent-cyan)', fontSize: '0.95rem' }}>
                        {order.reference_no || '-'}
                      </div>
                    </div>

                    <div className="mobile-order-meta" style={{ marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem' }}>
                        <span style={{ color: 'var(--text-muted)' }}>{t('menu4.header_order_month', 'Order Month')}:</span>
                        <strong style={{ color: 'var(--text-primary)' }}>{formatOrderMonth(order.order_month)}</strong>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem' }}>
                        <span style={{ color: 'var(--text-muted)' }}>{t('menu4.header_dealer', 'Dealer')}:</span>
                        <strong style={{ color: 'var(--text-primary)' }}>{order.dealer_company?.name || '-'}</strong>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem' }}>
                        <span style={{ color: 'var(--text-muted)' }}>{t('menu4.header_order_date', 'Order Date')}:</span>
                        <span>{order.dealer_order_date ? formatDate(order.dealer_order_date) : (order.created_at ? formatDate(order.created_at) : '-')}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem' }}>
                        <span style={{ color: 'var(--text-muted)' }}>{t('menu4.header_sn', 'S/N')}:</span>
                        <strong style={{ color: 'var(--text-primary)' }}>{order.serial_number || '-'}</strong>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem' }}>
                        <span style={{ color: 'var(--text-muted)' }}>{t('menu4.header_nc', 'NC')}:</span>
                        <span>{order.nc || '-'}</span>
                      </div>
                    </div>

                    {/* Price Row */}
                    <div style={{
                      marginTop: '10px', paddingTop: '10px', borderTop: '1px dashed var(--border-color)',
                      display: 'flex', justifyContent: 'space-between', fontSize: '0.88rem'
                    }}>
                      <div>
                        <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>{t('menu4.header_sales_price', 'Selling')}: </span>
                        <strong style={{ color: 'var(--text-primary)' }}>{formatPrice(order.sales_price)}</strong>
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>{t('menu4.header_buying_price', 'Buying')}: </span>
                        <span style={{ color: 'var(--text-secondary)' }}>{formatPrice(order.price)}</span>
                      </div>
                    </div>

                    {/* Invoice & Pickup Status Row */}
                    <div style={{
                      marginTop: '8px', paddingTop: '8px', borderTop: '1px dashed var(--border-color)',
                      display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.85rem'
                    }}>
                      <div>
                        <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>{t('menu4.header_sales_month', 'Invoice')}: </span>
                        <strong style={{ color: 'var(--wia-blue)' }}>{order.sales_month || '-'}</strong>
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>{t('menu4.header_pickup', 'Pickup')}: </span>
                        {isPickedUp ? (
                          <strong style={{ color: 'var(--status-stock, #10b981)' }}>{formatDate(order.pickup_date)}</strong>
                        ) : (
                          <span style={{ color: 'var(--accent-amber, #f59e0b)', fontWeight: 600 }}>{t('menu4.stat_pending_pickup', '미출고 (선매출)')}</span>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }} onClick={e => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => openEditModal(order)}
                        className="btn btn-outline"
                        style={{ flex: 1, padding: '8px', fontSize: '0.85rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                      >
                        <Edit size={14} /> {t('menu4.btn_edit', '정보 수정')}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        ) : (
          /* Desktop Table View */
          <div className="data-table-container full-bleed sticky-freeze-table">
            <table className="data-table">
              <thead>
                <tr>
                  {/* Exact Column Order as Requested:
                      * - ORDER MONTH - DEALER - ORDER DATE - MODEL - S/N - P/O - NC - SELLING - BUYING - INVOICE - PICKUP */}
                  <th 
                    style={{ width: '3%', textAlign: 'left', fontWeight: 'bold', cursor: 'pointer', userSelect: 'none' }}
                    onClick={() => setSortConfig(DEFAULT_SORT_CONFIG)}
                    title={t('menu4.reset_sort', '기본 순서로 리셋')}
                  >
                    {t('menu4.header_no', '*')}
                  </th>
                  {renderSortHeader('order_month', t('menu4.header_order_month', 'Order Month'), '9%', 'left')}
                  {renderSortHeader('dealer', t('menu4.header_dealer', 'Dealer'), '10%', 'left')}
                  {renderSortHeader('order_date', t('menu4.header_order_date', 'Order Date'), '9%', 'left')}
                  {renderSortHeader('model', t('menu4.header_model', 'Model'), '10%', 'left')}
                  {renderSortHeader('sn', t('menu4.header_sn', 'S/N'), '10%', 'left')}
                  {renderSortHeader('po', t('menu4.header_po', 'P/O'), '9%', 'left')}
                  {renderSortHeader('nc', t('menu4.header_nc', 'NC'), '5%', 'left')}
                  {renderSortHeader('sales_price', t('menu4.header_sales_price', 'Selling'), '8%', 'left')}
                  {renderSortHeader('buying_price', t('menu4.header_buying_price', 'Buying'), '8%', 'left')}
                  {renderSortHeader('sales_month', t('menu4.header_sales_month', 'Invoice'), '8%', 'left')}
                  {renderSortHeader('pickup', t('menu4.header_pickup', 'Pickup'), '11%', 'left')}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={12} style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>{t('common.loading', 'Loading data...')}</td></tr>
                ) : sortedOrders.length === 0 ? (
                  <tr><td colSpan={12} style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>{t('common.no_data', 'No sales history available.')}</td></tr>
                ) : (
                  sortedOrders.map((order, index) => {
                    const isPickedUp = !!order.pickup_date;
                    const formattedOrderMonth = formatOrderMonth(order.order_month);
                    return (
                      <tr
                        key={order.id}
                        onClick={() => openEditModal(order)}
                        style={{ cursor: 'pointer', transition: 'background-color 0.15s ease' }}
                        className="sales-table-row"
                        title={t('menu4.tooltip_edit', '클릭하여 장비 및 판매/출고 정보 수정')}
                      >
                        {/* 1. * (번호) */}
                        <td style={{ textAlign: 'left', verticalAlign: 'middle', padding: '8px 13px' }}>
                          <span style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 500 }}>{index + 1}</span>
                        </td>

                        {/* 2. ORDER MONTH */}
                        <td style={{ textAlign: 'left', verticalAlign: 'middle', padding: '8px 13px' }}>
                          {formattedOrderMonth !== '-' ? (
                            <span style={{
                              display: 'inline-block',
                              fontWeight: 700,
                              fontSize: '11.5px',
                              color: 'var(--text-primary)',
                              padding: '2px 8px',
                              borderRadius: '6px',
                              background: 'rgba(15, 23, 42, 0.06)'
                            }}>
                              {formattedOrderMonth}
                            </span>
                          ) : (
                            <span style={{ color: 'var(--text-muted)' }}>-</span>
                          )}
                        </td>

                        {/* 3. DEALER */}
                        <td style={{ textAlign: 'left', verticalAlign: 'middle', padding: '8px 13px' }}>
                          <div style={{ fontWeight: 600, fontSize: '12px' }}>{order.dealer_company ? order.dealer_company.name : '-'}</div>
                        </td>

                        {/* 4. ORDER DATE */}
                        <td style={{ textAlign: 'left', verticalAlign: 'middle', padding: '8px 13px' }}>
                          <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                            {order.dealer_order_date ? formatDate(order.dealer_order_date) : (order.created_at ? formatDate(order.created_at) : '-')}
                          </div>
                        </td>

                        {/* 5. MODEL */}
                        <td style={{ textAlign: 'left', verticalAlign: 'middle', padding: '8px 13px' }}>
                          <div style={{ fontWeight: 700, fontSize: '12px', color: 'var(--text-primary)' }}>
                            {order.product_model ? order.product_model.model_name : '-'}
                          </div>
                        </td>

                        {/* 6. S/N */}
                        <td style={{ textAlign: 'left', verticalAlign: 'middle', padding: '8px 13px' }}>
                          <div style={{ fontSize: '12px', color: 'var(--text-primary)' }}>{order.serial_number || '-'}</div>
                        </td>

                        {/* 7. P/O */}
                        <td style={{ textAlign: 'left', verticalAlign: 'middle', padding: '8px 13px' }}>
                          <div style={{ fontWeight: 700, color: 'var(--accent-cyan)', fontSize: '11.5px' }}>{order.reference_no || '-'}</div>
                        </td>

                        {/* 8. NC */}
                        <td style={{ textAlign: 'left', verticalAlign: 'middle', padding: '8px 13px' }}>
                          <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{order.nc || '-'}</div>
                        </td>

                        {/* 9. SELLING */}
                        <td style={{ textAlign: 'left', verticalAlign: 'middle', padding: '8px 13px' }}>
                          <div style={{ fontWeight: 700, fontSize: '12px', color: 'var(--text-primary)' }}>
                            {formatPrice(order.sales_price)}
                          </div>
                        </td>

                        {/* 10. BUYING */}
                        <td style={{ textAlign: 'left', verticalAlign: 'middle', padding: '8px 13px' }}>
                          <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                            {formatPrice(order.price)}
                          </div>
                        </td>

                        {/* 11. INVOICE */}
                        <td style={{ textAlign: 'left', verticalAlign: 'middle', padding: '8px 13px' }}>
                          {order.sales_month ? (
                            <span style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              fontWeight: 700,
                              fontSize: '11.5px',
                              color: 'var(--wia-blue)',
                              padding: '2px 8px',
                              borderRadius: '6px',
                              background: 'rgba(2, 132, 199, 0.08)'
                            }}>
                              {order.sales_month}
                              {order.has_invoice_doc && (
                                <Paperclip size={11} title={order.invoice_doc_filename || 'Invoice PDF'} />
                              )}
                            </span>
                          ) : order.has_invoice_doc ? (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px',
                                fontSize: '11px',
                                fontWeight: 600,
                                color: 'var(--wia-blue)',
                                padding: '2px 7px',
                                borderRadius: '6px',
                                background: 'rgba(2, 132, 199, 0.08)'
                              }}
                              title={order.invoice_doc_filename || 'Invoice PDF'}
                            >
                              <Paperclip size={11} /> PDF
                            </span>
                          ) : (
                            <span style={{ color: 'var(--text-muted)' }}>-</span>
                          )}
                        </td>

                        {/* 12. PICKUP */}
                        <td style={{ textAlign: 'left', verticalAlign: 'middle', padding: '8px 13px' }}>
                          {isPickedUp ? (
                            <span style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              fontWeight: 600,
                              fontSize: '11.5px',
                              color: 'var(--status-stock, #10b981)',
                              padding: '2px 8px',
                              borderRadius: '6px',
                              background: 'hsla(142, 76%, 46%, 0.1)'
                            }}>
                              <CheckCircle2 size={12} />
                              {formatDate(order.pickup_date)}
                            </span>
                          ) : (
                            <span
                              style={{
                                color: 'var(--text-muted)',
                                fontWeight: 700,
                                fontSize: '13px',
                                display: 'inline-block',
                                padding: '2px 0'
                              }}
                              title={t('menu4.tooltip_pre_sale', '선매출 (미출고) - 클릭하여 픽업일자 등록')}
                            >
                              -
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Edit Modal */}
      {editingOrder && (
        <div className="modal-overlay" onClick={() => setEditingOrder(null)} style={{ zIndex: 1050, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div 
            className="modal-content" 
            onClick={e => e.stopPropagation()} 
            style={{ 
              maxWidth: '820px', 
              width: '94%', 
              maxHeight: '92vh',
              borderRadius: '16px',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)',
              display: 'flex',
              flexDirection: 'column',
              padding: 0,
              overflow: 'hidden',
              backgroundColor: 'var(--bg-primary, #ffffff)',
              fontFamily: "'SUITE', sans-serif"
            }}
          >
            {/* Modal Header */}
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '20px 24px',
              borderBottom: '1px solid var(--border-color)',
              background: 'linear-gradient(to right, rgba(2, 132, 199, 0.08), transparent)'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div style={{
                  width: '38px',
                  height: '38px',
                  borderRadius: '10px',
                  backgroundColor: 'rgba(2, 132, 199, 0.12)',
                  color: 'var(--wia-blue)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}>
                  <Edit size={20} />
                </div>
                <div>
                  <h2 style={{ fontSize: '1.25rem', fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>
                    {t('menu1.edit_modal.title', '장비 및 판매 정보 수정')}
                  </h2>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px', flexWrap: 'wrap' }}>
                    <span style={{
                      backgroundColor: 'rgba(2, 132, 199, 0.1)',
                      color: 'var(--wia-blue)',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      padding: '2px 8px',
                      borderRadius: '6px'
                    }}>
                      P/O: {editingOrder.reference_no || '-'}
                    </span>
                    {editingOrder.serial_number && (
                      <span style={{
                        backgroundColor: 'var(--bg-secondary)',
                        color: 'var(--text-secondary)',
                        border: '1px solid var(--border-color)',
                        fontSize: '0.78rem',
                        fontWeight: 600,
                        padding: '2px 8px',
                        borderRadius: '6px'
                      }}>
                        S/N: {editingOrder.serial_number}
                      </span>
                    )}
                    {editingOrder.product_model?.model_name && (
                      <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        ({editingOrder.product_model.model_name})
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingOrder(null)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--text-secondary)',
                  cursor: 'pointer',
                  padding: '6px',
                  borderRadius: '8px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'background-color 0.15s ease'
                }}
                title={t('menu4.btn_close', '닫기')}
              >
                <X size={20} />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleEditSubmit} style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' }}>
              <div 
                className="modal-body" 
                style={{ 
                  display: 'flex', 
                  flexDirection: 'column', 
                  gap: '18px', 
                  padding: '20px 24px', 
                  maxHeight: 'calc(92vh - 145px)', 
                  overflowY: 'auto',
                  boxSizing: 'border-box'
                }}
              >
                
                {/* Section 1: 기본 주문 및 장비 정보 */}
                <div style={{
                  backgroundColor: 'var(--bg-secondary, #f8fafc)',
                  border: '1px solid var(--border-color)',
                  borderRadius: '12px',
                  padding: '16px 18px'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '14px', color: 'var(--text-primary)', fontWeight: 700, fontSize: '0.9rem' }}>
                    <FileText size={16} color="var(--wia-blue)" />
                    <span>{t('menu4.edit_modal.section_basic', '기본 주문 및 장비 정보')}</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>

                    {/* Row 1: MODEL // S/N */}
                    <div style={{ display: 'grid', gridTemplateColumns: isMobileView ? '1fr' : '1fr 1fr', gap: '14px' }}>
                      {/* MODEL */}
                      <div>
                        <label style={{ display: 'block', marginBottom: '5px', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                          {t('menu4.header_model', 'Model')}
                        </label>
                        <select
                          value={editForm.product_model_id}
                          onChange={e => setEditForm({ ...editForm, product_model_id: e.target.value })}
                          style={{
                            width: '100%',
                            height: '38px',
                            padding: '6px 12px',
                            borderRadius: '8px',
                            border: '1px solid var(--border-color)',
                            background: 'var(--bg-primary, #ffffff)',
                            color: 'var(--text-primary)',
                            outline: 'none',
                            boxSizing: 'border-box',
                            fontFamily: "'SUITE', sans-serif"
                          }}
                        >
                          <option value="">{t('menu4.edit_modal.select_model', '-- 모델 선택 --')}</option>
                          {models.map(m => (
                            <option key={m.id} value={m.id}>{m.model_code || m.model_name}</option>
                          ))}
                        </select>
                      </div>

                      {/* S/N */}
                      <div>
                        <label style={{ display: 'block', marginBottom: '5px', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                          {t('menu4.header_sn', 'S/N')}
                        </label>
                        <CopyableField value={editForm.serial_number}>
                          <input
                            type="text"
                            value={editForm.serial_number}
                            onChange={e => setEditForm({ ...editForm, serial_number: e.target.value })}
                            placeholder={t('menu4.edit_modal.sn_placeholder', 'S/N 입력')}
                            style={{
                              width: '100%',
                              height: '38px',
                              padding: '6px 12px',
                              borderRadius: '8px',
                              border: '1px solid var(--border-color)',
                              background: 'var(--bg-primary, #ffffff)',
                              color: 'var(--text-primary)',
                              outline: 'none',
                              boxSizing: 'border-box',
                              fontFamily: "'SUITE', sans-serif"
                            }}
                          />
                        </CopyableField>
                      </div>
                    </div>

                    {/* Row 2: DEALER // ORDER DATE // ORDER NO */}
                    <div style={{ display: 'grid', gridTemplateColumns: isMobileView ? '1fr' : '1fr 1fr 1fr', gap: '14px' }}>
                      {/* DEALER */}
                      <div>
                        <label style={{ display: 'block', marginBottom: '5px', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                          {t('menu4.header_dealer', 'Dealer')}
                        </label>
                        <select
                          value={editForm.dealer_company_id}
                          onChange={e => setEditForm({ ...editForm, dealer_company_id: e.target.value })}
                          style={{
                            width: '100%',
                            height: '38px',
                            padding: '6px 12px',
                            borderRadius: '8px',
                            border: '1px solid var(--border-color)',
                            background: 'var(--bg-primary, #ffffff)',
                            color: 'var(--text-primary)',
                            outline: 'none',
                            boxSizing: 'border-box',
                            fontFamily: "'SUITE', sans-serif"
                          }}
                        >
                          <option value="">{t('menu4.edit_modal.select_dealer', '-- 딜러 선택 --')}</option>
                          {dealers.map(d => (
                            <option key={d.id} value={d.id}>{d.name}</option>
                          ))}
                        </select>
                      </div>

                      {/* ORDER DATE */}
                      <div>
                        <label style={{ display: 'block', marginBottom: '5px', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                          {t('menu4.header_order_date', 'Order Date')}
                        </label>
                        <input
                          type="date"
                          value={editForm.dealer_order_date}
                          onChange={e => setEditForm({ ...editForm, dealer_order_date: e.target.value })}
                          style={{
                            width: '100%',
                            height: '38px',
                            padding: '6px 12px',
                            borderRadius: '8px',
                            border: '1px solid var(--border-color)',
                            background: 'var(--bg-primary, #ffffff)',
                            color: 'var(--text-primary)',
                            outline: 'none',
                            boxSizing: 'border-box',
                            fontFamily: "'SUITE', sans-serif"
                          }}
                        />
                      </div>

                      {/* ORDER NO (DEALER Order no - P/O 기준 동일 데이터) */}
                      <div>
                        <label style={{ display: 'block', marginBottom: '5px', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                          {t('menu4.edit_modal.order_no_label', 'Order No')}
                        </label>
                        <CopyableField value={editForm.dealer_order_no}>
                          <input
                            type="text"
                            value={editForm.dealer_order_no}
                            onChange={e => setEditForm({ ...editForm, dealer_order_no: e.target.value })}
                            placeholder={t('menu4.edit_modal.order_no_placeholder', '딜러 주문번호 입력')}
                            style={{
                              width: '100%',
                              height: '38px',
                              padding: '6px 12px',
                              borderRadius: '8px',
                              border: '1px solid var(--border-color)',
                              background: 'var(--bg-primary, #ffffff)',
                              color: 'var(--text-primary)',
                              outline: 'none',
                              boxSizing: 'border-box',
                              fontFamily: "'SUITE', sans-serif"
                            }}
                          />
                        </CopyableField>
                      </div>
                    </div>

                    {/* Row 3: P/O // NC // S/O */}
                    <div style={{ display: 'grid', gridTemplateColumns: isMobileView ? '1fr' : '1fr 1fr 1fr', gap: '14px' }}>
                      {/* P/O */}
                      <div>
                        <label style={{ display: 'block', marginBottom: '5px', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                          {t('menu4.header_po', 'P/O')}
                        </label>
                        <CopyableField value={editForm.reference_no}>
                          <input
                            type="text"
                            value={editForm.reference_no}
                            onChange={e => setEditForm({ ...editForm, reference_no: e.target.value })}
                            placeholder={t('menu4.edit_modal.po_placeholder', 'P/O 번호 입력')}
                            style={{
                              width: '100%',
                              height: '38px',
                              padding: '6px 12px',
                              borderRadius: '8px',
                              border: '1px solid var(--border-color)',
                              background: 'var(--bg-primary, #ffffff)',
                              color: 'var(--text-primary)',
                              outline: 'none',
                              boxSizing: 'border-box',
                              fontWeight: 600,
                              fontFamily: "'SUITE', sans-serif"
                            }}
                          />
                        </CopyableField>
                      </div>

                      {/* NC */}
                      <div>
                        <label style={{ display: 'block', marginBottom: '5px', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                          {t('menu4.header_nc', 'NC')}
                        </label>
                        <select
                          value={editForm.nc}
                          onChange={e => setEditForm({ ...editForm, nc: e.target.value })}
                          style={{
                            width: '100%',
                            height: '38px',
                            padding: '6px 12px',
                            borderRadius: '8px',
                            border: '1px solid var(--border-color)',
                            background: 'var(--bg-primary, #ffffff)',
                            color: 'var(--text-primary)',
                            outline: 'none',
                            boxSizing: 'border-box',
                            fontFamily: "'SUITE', sans-serif"
                          }}
                        >
                          <option value="">{t('menu4.edit_modal.select_nc', '-- NC 선택 --')}</option>
                          {editForm.nc && !ncCodes.some(nc => nc.nc_code === editForm.nc) && (
                            <option value={editForm.nc}>{editForm.nc}</option>
                          )}
                          {ncCodes.map(nc => (
                            <option key={nc.nc_code} value={nc.nc_code}>{nc.nc_code}</option>
                          ))}
                        </select>
                      </div>

                      {/* S/O */}
                      <div>
                        <label style={{ display: 'block', marginBottom: '5px', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                          {t('menu4.edit_modal.so_label', 'S/O')}
                        </label>
                        <CopyableField value={editForm.so_no}>
                          <input
                            type="text"
                            value={editForm.so_no}
                            onChange={e => setEditForm({ ...editForm, so_no: e.target.value })}
                            placeholder={t('menu4.edit_modal.so_placeholder', 'S/O 번호')}
                            style={{
                              width: '100%',
                              height: '38px',
                              padding: '6px 12px',
                              borderRadius: '8px',
                              border: '1px solid var(--border-color)',
                              background: 'var(--bg-primary, #ffffff)',
                              color: 'var(--text-primary)',
                              outline: 'none',
                              boxSizing: 'border-box',
                              fontFamily: "'SUITE', sans-serif"
                            }}
                          />
                        </CopyableField>
                      </div>
                    </div>

                    {/* Row 4: SPEC */}
                    <div>
                      <label style={{ display: 'block', marginBottom: '5px', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                        {t('menu4.edit_modal.detail_spec_label', 'Spec')}
                      </label>
                      <CopyableField value={editForm.detail_spec}>
                        <input
                          type="text"
                          value={editForm.detail_spec}
                          onChange={e => setEditForm({ ...editForm, detail_spec: e.target.value })}
                          placeholder={t('menu4.edit_modal.detail_spec_placeholder', '상세 스펙')}
                          style={{
                            width: '100%',
                            height: '38px',
                            padding: '6px 12px',
                            borderRadius: '8px',
                            border: '1px solid var(--border-color)',
                            background: 'var(--bg-primary, #ffffff)',
                            color: 'var(--text-primary)',
                            outline: 'none',
                            boxSizing: 'border-box',
                            fontFamily: "'SUITE', sans-serif"
                          }}
                        />
                      </CopyableField>
                    </div>
                  </div>
                </div>

                {/* Section 2: 판매 매출 및 출고/픽업 현황 (가장 핵심적인 하이라이트 블록) */}
                <div style={{
                  backgroundColor: 'rgba(2, 132, 199, 0.04)',
                  border: '1px solid rgba(2, 132, 199, 0.25)',
                  borderRadius: '12px',
                  padding: '16px 18px'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '14px', color: 'var(--wia-blue)', fontWeight: 700, fontSize: '0.92rem' }}>
                    <DollarSign size={17} />
                    <span>{t('menu4.edit_modal.section_sales', '판매 매출 및 출고/픽업 현황')}</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: isMobileView ? '1fr' : '1fr 1fr', gap: '14px' }}>
                    
                    {/* ORDER MONTH (년도/월) */}
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '5px' }}>
                        <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                          {t('menu4.label_order_month', 'Order Month (주문월)')}
                        </label>
                        <div style={{ display: 'flex', gap: '4px' }}>
                          <button
                            type="button"
                            onClick={setCurrentOrderMonth}
                            style={{
                              background: 'rgba(2, 132, 199, 0.08)',
                              border: '1px solid rgba(2, 132, 199, 0.2)',
                              color: 'var(--wia-blue)',
                              fontSize: '0.74rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                              padding: '2px 8px',
                              borderRadius: '5px',
                              transition: 'all 0.15s ease',
                              whiteSpace: 'nowrap'
                            }}
                          >
                            {t('menu4.btn_quick_order_month', '이번 달')}
                          </button>
                          {editForm.order_month && (
                            <button
                              type="button"
                              onClick={clearOrderMonth}
                              style={{
                                background: 'rgba(245, 158, 11, 0.1)',
                                border: '1px solid rgba(245, 158, 11, 0.25)',
                                color: 'var(--accent-amber, #f59e0b)',
                                fontSize: '0.74rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                                padding: '2px 8px',
                                borderRadius: '5px',
                                whiteSpace: 'nowrap'
                              }}
                            >
                              {t('menu4.edit_modal.btn_clear_pickup', '초기화')}
                            </button>
                          )}
                        </div>
                      </div>
                      <input
                        type="month"
                        value={editForm.order_month}
                        onChange={e => setEditForm({ ...editForm, order_month: e.target.value })}
                        style={{
                          width: '100%',
                          height: '38px',
                          padding: '6px 12px',
                          borderRadius: '8px',
                          border: '1px solid var(--border-color)',
                          background: 'var(--bg-primary, #ffffff)',
                          color: 'var(--text-primary)',
                          fontWeight: 700,
                          outline: 'none',
                          boxSizing: 'border-box',
                          fontFamily: "'SUITE', sans-serif"
                        }}
                      />
                      <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginTop: '4px', lineHeight: 1.3 }}>
                        {t('menu4.edit_modal.order_month_note', "* 월별 판매 주문 관리용 '년도/월' 단위 정보입니다. (날짜 제외)")}
                      </div>
                    </div>

                    {/* INVOICE (매출월) */}
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '5px' }}>
                        <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                          {t('menu4.label_sales_month', 'Invoice (인보이스 발행월)')}
                        </label>
                        <button
                          type="button"
                          onClick={setCurrentMonth}
                          style={{
                            background: 'rgba(2, 132, 199, 0.08)',
                            border: '1px solid rgba(2, 132, 199, 0.2)',
                            color: 'var(--wia-blue)',
                            fontSize: '0.74rem',
                            fontWeight: 600,
                            cursor: 'pointer',
                            padding: '2px 8px',
                            borderRadius: '5px',
                            transition: 'all 0.15s ease'
                          }}
                        >
                          {t('menu4.btn_quick_sales_month', '이번 달')}
                        </button>
                      </div>
                      <CopyableField value={editForm.sales_month}>
                        <input
                          type="text"
                          value={editForm.sales_month}
                          onChange={e => setEditForm({ ...editForm, sales_month: e.target.value })}
                          placeholder={t('menu4.edit_modal.sales_month_placeholder', '예: 2026.11')}
                          style={{
                            width: '100%',
                            height: '38px',
                            padding: '6px 12px',
                            borderRadius: '8px',
                            border: '1px solid var(--border-color)',
                            background: 'var(--bg-primary, #ffffff)',
                            color: 'var(--wia-blue)',
                            fontWeight: 700,
                            outline: 'none',
                            boxSizing: 'border-box',
                            fontFamily: "'SUITE', sans-serif"
                          }}
                        />
                      </CopyableField>
                    </div>

                    {/* 판매가 */}
                    <div>
                      <label style={{ display: 'block', marginBottom: '5px', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                        {t('menu4.label_sales_price', '판매가(€)')}
                      </label>
                      <CopyableField value={editForm.sales_price}>
                        <input
                          type="text"
                          value={editForm.sales_price}
                          onChange={e => setEditForm({ ...editForm, sales_price: e.target.value })}
                          placeholder={t('menu4.edit_modal.sales_price_placeholder', '판매가 입력 (예: 150000)')}
                          style={{
                            width: '100%',
                            height: '38px',
                            padding: '6px 12px',
                            borderRadius: '8px',
                            border: '1px solid var(--border-color)',
                            background: 'var(--bg-primary, #ffffff)',
                            color: 'var(--text-primary)',
                            outline: 'none',
                            boxSizing: 'border-box',
                            fontWeight: 700,
                            fontFamily: "'SUITE', sans-serif"
                          }}
                        />
                      </CopyableField>
                    </div>

                    {/* 구매가 */}
                    <div>
                      <label style={{ display: 'block', marginBottom: '5px', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                        {t('menu4.label_buying_price', '구매가(€)')}
                      </label>
                      <CopyableField value={editForm.price}>
                        <input
                          type="text"
                          value={editForm.price}
                          onChange={e => setEditForm({ ...editForm, price: e.target.value })}
                          placeholder={t('menu4.edit_modal.buying_price_placeholder', '구매가 입력 (예: 65000)')}
                          style={{
                            width: '100%',
                            height: '38px',
                            padding: '6px 12px',
                            borderRadius: '8px',
                            border: '1px solid var(--border-color)',
                            background: 'var(--bg-primary, #ffffff)',
                            color: 'var(--text-primary)',
                            outline: 'none',
                            boxSizing: 'border-box',
                            fontFamily: "'SUITE', sans-serif"
                          }}
                        />
                      </CopyableField>
                    </div>

                    {/* 출고/픽업 일자 */}
                    <div style={{ gridColumn: isMobileView ? '1' : '1 / -1' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '5px' }}>
                        <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                          {t('menu4.label_pickup_date', '출고/픽업 일자')}
                        </label>
                        <div style={{ display: 'flex', gap: '4px' }}>
                          <button
                            type="button"
                            onClick={setTodayPickup}
                            style={{
                              background: 'rgba(16, 185, 129, 0.1)',
                              border: '1px solid rgba(16, 185, 129, 0.25)',
                              color: 'var(--status-stock, #10b981)',
                              fontSize: '0.74rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                              padding: '2px 8px',
                              borderRadius: '5px',
                              whiteSpace: 'nowrap'
                            }}
                          >
                            {t('menu4.btn_quick_pickup_today', '오늘 픽업')}
                          </button>
                          {editForm.pickup_date && (
                            <button
                              type="button"
                              onClick={clearPickupDate}
                              style={{
                                background: 'rgba(245, 158, 11, 0.1)',
                                border: '1px solid rgba(245, 158, 11, 0.25)',
                                color: 'var(--accent-amber, #f59e0b)',
                                fontSize: '0.74rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                                padding: '2px 8px',
                                borderRadius: '5px',
                                whiteSpace: 'nowrap'
                              }}
                            >
                              {t('menu4.edit_modal.btn_clear_pickup', '초기화')}
                            </button>
                          )}
                        </div>
                      </div>
                      <input
                        type="date"
                        value={editForm.pickup_date}
                        onChange={e => setEditForm({ ...editForm, pickup_date: e.target.value })}
                        style={{
                          width: '100%',
                          height: '38px',
                          padding: '6px 12px',
                          borderRadius: '8px',
                          border: '1px solid var(--border-color)',
                          background: 'var(--bg-primary, #ffffff)',
                          color: 'var(--text-primary)',
                          outline: 'none',
                          boxSizing: 'border-box',
                          fontFamily: "'SUITE', sans-serif"
                        }}
                      />
                      <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginTop: '4px', lineHeight: 1.3 }}>
                        {t('menu4.edit_modal.pickup_note', "* 미출고(선매출) 상태는 비워두면 '-'로 표기되며, 실물 출고 시 일자를 입력하세요.")}
                      </div>
                    </div>

                    {/* 정산서 (Invoice PDF) 첨부 파일 */}
                    <div
                      style={{
                        gridColumn: isMobileView ? '1' : '1 / -1',
                        marginTop: '4px',
                        paddingTop: '12px',
                        borderTop: '1px dashed var(--border-color)'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', gap: '8px', flexWrap: 'wrap' }}>
                        <label style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-primary)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <FileText size={14} color="var(--wia-blue)" />
                          <span>{t('menu4.invoice_pdf_section_title', '정산서(Invoice) PDF 파일')}</span>
                        </label>
                        <div>
                          <input
                            ref={invoiceFileInputRef}
                            type="file"
                            accept=".pdf,application/pdf"
                            onChange={handleInvoiceFileUpload}
                            style={{ display: 'none' }}
                          />
                          <button
                            type="button"
                            onClick={() => invoiceFileInputRef.current?.click()}
                            disabled={uploadingInvoice}
                            className="btn-wia-gold-hover"
                            style={{
                              background: 'rgb(10, 28, 143)',
                              border: '1px solid rgb(10, 28, 143)',
                              color: '#ffffff',
                              padding: '5px 12px',
                              borderRadius: '7px',
                              fontSize: '0.76rem',
                              fontWeight: 600,
                              cursor: uploadingInvoice ? 'wait' : 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              transition: 'all 0.15s ease'
                            }}
                          >
                            <Upload size={13} />
                            {uploadingInvoice
                              ? t('menu4.invoice_pdf_uploading', '업로드 중...')
                              : t('menu4.invoice_pdf_upload_btn', '인보이스 PDF 업로드')}
                          </button>
                        </div>
                      </div>

                      {invoiceDocError && (
                        <div style={{
                          marginBottom: '8px',
                          padding: '8px 10px',
                          borderRadius: '7px',
                          background: 'rgba(239, 68, 68, 0.1)',
                          border: '1px solid rgba(239, 68, 68, 0.28)',
                          color: '#dc2626',
                          fontSize: '0.78rem'
                        }}>
                          {invoiceDocError}
                        </div>
                      )}

                      {invoiceDocsLoading ? (
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', padding: '8px 0' }}>
                          {t('common.loading', '데이터를 불러오는 중입니다...')}
                        </div>
                      ) : invoiceDocs.length === 0 ? (
                        <div style={{
                          fontSize: '0.78rem',
                          color: 'var(--text-muted)',
                          padding: '10px 12px',
                          borderRadius: '8px',
                          border: '1px dashed var(--border-color)',
                          background: 'var(--bg-primary, #ffffff)'
                        }}>
                          {t('menu4.invoice_pdf_empty', '첨부된 인보이스 PDF 파일이 없습니다. 업로드 시 딜러 포털 [내 구매 내역] Summary 팝업에서 다운로드할 수 있습니다.')}
                        </div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                          {invoiceDocs.map((doc) => (
                            <div
                              key={doc.id}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '10px',
                                padding: '9px 12px',
                                borderRadius: '8px',
                                border: '1px solid var(--border-color)',
                                background: 'var(--bg-primary, #ffffff)'
                              }}
                            >
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-primary)', wordBreak: 'break-all' }}>
                                  {doc.display_filename || doc.original_filename}
                                </div>
                                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '2px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                                  {doc.file_size ? <span>{formatFileSizeKb(doc.file_size)}</span> : null}
                                  {doc.created_at ? <span>{new Date(doc.created_at).toLocaleDateString()}</span> : null}
                                </div>
                              </div>
                              <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                                <button
                                  type="button"
                                  onClick={() => handleInvoiceDocDownload(doc)}
                                  disabled={downloadingInvoiceId === doc.id}
                                  className="btn btn-outline"
                                  style={{
                                    padding: '4px 10px',
                                    fontSize: '0.75rem',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px'
                                  }}
                                >
                                  <Download size={13} />
                                  {downloadingInvoiceId === doc.id ? '...' : t('menu4.invoice_pdf_download_btn', '다운로드')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleInvoiceDocDelete(doc)}
                                  disabled={deletingInvoiceId === doc.id}
                                  style={{
                                    padding: '4px 9px',
                                    fontSize: '0.75rem',
                                    borderRadius: '8px',
                                    border: '1px solid rgba(239, 68, 68, 0.35)',
                                    background: 'rgba(239, 68, 68, 0.08)',
                                    color: '#dc2626',
                                    cursor: deletingInvoiceId === doc.id ? 'wait' : 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    fontWeight: 600
                                  }}
                                >
                                  <Trash2 size={13} />
                                  {t('menu4.invoice_pdf_delete_btn', '삭제')}
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Section 3: 물류 운송 및 상세 스펙 */}
                <div style={{
                  backgroundColor: 'var(--bg-secondary, #f8fafc)',
                  border: '1px solid var(--border-color)',
                  borderRadius: '12px',
                  padding: '16px 18px'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '14px', color: 'var(--text-primary)', fontWeight: 700, fontSize: '0.9rem' }}>
                    <Truck size={16} color="var(--wia-blue)" />
                    <span>{t('menu4.edit_modal.section_logistics', '물류 운송 및 상세 스펙')}</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>

                    {/* Row 1: Incoterms // Port */}
                    <div style={{ display: 'grid', gridTemplateColumns: isMobileView ? '1fr' : '1fr 1fr', gap: '14px' }}>
                      {/* Incoterms */}
                      <div>
                        <label style={{ display: 'block', marginBottom: '5px', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                          {t('menu4.edit_modal.incoterms_label', 'Incoterms')}
                        </label>
                        <select
                          value={editForm.incoterms}
                          onChange={e => setEditForm({ ...editForm, incoterms: e.target.value })}
                          style={{
                            width: '100%',
                            height: '38px',
                            padding: '6px 12px',
                            borderRadius: '8px',
                            border: '1px solid var(--border-color)',
                            background: 'var(--bg-primary, #ffffff)',
                            color: 'var(--text-primary)',
                            outline: 'none',
                            boxSizing: 'border-box',
                            fontFamily: "'SUITE', sans-serif"
                          }}
                        >
                          <option value="">{t('menu4.edit_modal.select_incoterms', '-- Incoterms 선택 --')}</option>
                          {editForm.incoterms && !incotermCodes.some(term => term.incoterm_code === editForm.incoterms) && (
                            <option value={editForm.incoterms}>{editForm.incoterms}</option>
                          )}
                          {incotermCodes.map(term => (
                            <option key={term.incoterm_code} value={term.incoterm_code}>{term.incoterm_code}</option>
                          ))}
                        </select>
                      </div>

                      {/* Port */}
                      <div>
                        <label style={{ display: 'block', marginBottom: '5px', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                          {t('menu4.edit_modal.port_label', 'Port')}
                        </label>
                        <select
                          value={editForm.destination_port}
                          onChange={e => setEditForm({ ...editForm, destination_port: e.target.value })}
                          style={{
                            width: '100%',
                            height: '38px',
                            padding: '6px 12px',
                            borderRadius: '8px',
                            border: '1px solid var(--border-color)',
                            background: 'var(--bg-primary, #ffffff)',
                            color: 'var(--text-primary)',
                            outline: 'none',
                            boxSizing: 'border-box',
                            fontFamily: "'SUITE', sans-serif"
                          }}
                        >
                          <option value="">{t('menu4.edit_modal.select_port', '-- 항구 선택 --')}</option>
                          {editForm.destination_port && !portCodes.some(port => port.port_code === editForm.destination_port) && (
                            <option value={editForm.destination_port}>{editForm.destination_port}</option>
                          )}
                          {portCodes.map(port => (
                            <option key={port.port_code} value={port.port_code}>{port.port_code}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* Row 2: ETD // ETA // VESSEL */}
                    <div style={{ display: 'grid', gridTemplateColumns: isMobileView ? '1fr' : '1fr 1fr 1fr', gap: '14px' }}>
                      {/* ETD */}
                      <div>
                        <label style={{ display: 'block', marginBottom: '5px', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                          {t('menu4.edit_modal.etd_label', 'ETD')}
                        </label>
                        <input
                          type="date"
                          value={editForm.etd}
                          onChange={e => setEditForm({ ...editForm, etd: e.target.value })}
                          style={{
                            width: '100%',
                            height: '38px',
                            padding: '6px 12px',
                            borderRadius: '8px',
                            border: '1px solid var(--border-color)',
                            background: 'var(--bg-primary, #ffffff)',
                            color: 'var(--text-primary)',
                            outline: 'none',
                            boxSizing: 'border-box',
                            fontFamily: "'SUITE', sans-serif"
                          }}
                        />
                      </div>

                      {/* ETA */}
                      <div>
                        <label style={{ display: 'block', marginBottom: '5px', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                          {t('menu4.edit_modal.eta_label', 'ETA')}
                        </label>
                        <input
                          type="date"
                          value={editForm.eta}
                          onChange={e => setEditForm({ ...editForm, eta: e.target.value })}
                          style={{
                            width: '100%',
                            height: '38px',
                            padding: '6px 12px',
                            borderRadius: '8px',
                            border: '1px solid var(--border-color)',
                            background: 'var(--bg-primary, #ffffff)',
                            color: 'var(--text-primary)',
                            outline: 'none',
                            boxSizing: 'border-box',
                            fontFamily: "'SUITE', sans-serif"
                          }}
                        />
                      </div>

                      {/* VESSEL */}
                      <div>
                        <label style={{ display: 'block', marginBottom: '5px', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                          {t('menu4.edit_modal.vessel_label', 'Vessel')}
                        </label>
                        <CopyableField value={editForm.vessel}>
                          <input
                            type="text"
                            value={editForm.vessel}
                            onChange={e => setEditForm({ ...editForm, vessel: e.target.value })}
                            placeholder={t('menu4.edit_modal.vessel_placeholder', '선박명 입력')}
                            style={{
                              width: '100%',
                              height: '38px',
                              padding: '6px 12px',
                              borderRadius: '8px',
                              border: '1px solid var(--border-color)',
                              background: 'var(--bg-primary, #ffffff)',
                              color: 'var(--text-primary)',
                              outline: 'none',
                              boxSizing: 'border-box',
                              fontFamily: "'SUITE', sans-serif"
                            }}
                          />
                        </CopyableField>
                      </div>
                    </div>

                    {/* Row 3: REMARK */}
                    <div>
                      <label style={{ display: 'block', marginBottom: '5px', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                        {t('menu4.edit_modal.remark_label', 'Remark')}
                      </label>
                      <CopyableField value={editForm.remark} multiline>
                        <textarea
                          value={editForm.remark}
                          onChange={e => setEditForm({ ...editForm, remark: e.target.value })}
                          placeholder={t('menu4.edit_modal.remark_placeholder', '비고사항을 입력하세요...')}
                          style={{
                            width: '100%',
                            padding: '10px 12px',
                            borderRadius: '8px',
                            border: '1px solid var(--border-color)',
                            background: 'var(--bg-primary, #ffffff)',
                            color: 'var(--text-primary)',
                            outline: 'none',
                            resize: 'vertical',
                            minHeight: '65px',
                            boxSizing: 'border-box',
                            fontFamily: "'SUITE', sans-serif",
                            fontSize: '0.85rem',
                            lineHeight: 1.4
                          }}
                        />
                      </CopyableField>
                    </div>
                  </div>
                </div>

              </div>

              {/* Modal Footer */}
              <div 
                className="modal-footer" 
                style={{ 
                  display: 'flex', 
                  gap: '10px', 
                  justifyContent: 'flex-end',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  borderTop: '1px solid var(--border-color)', 
                  padding: '16px 24px',
                  backgroundColor: 'var(--bg-secondary, #f8fafc)',
                  fontFamily: "'SUITE', sans-serif"
                }}
              >
                {isCancelSaleEligible && (
                  <button
                    type="button"
                    onClick={() => setCancelSaleConfirmOpen(true)}
                    disabled={cancelingSale}
                    className="btn-cancel-sale"
                    style={{
                      padding: '8px 16px',
                      fontSize: '0.85rem',
                      borderRadius: '8px',
                      fontWeight: 700,
                      fontFamily: "'SUITE', sans-serif",
                      border: '1px solid rgba(239, 68, 68, 0.45)',
                      background: 'rgba(239, 68, 68, 0.08)',
                      color: '#dc2626',
                      cursor: cancelingSale ? 'wait' : 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      marginRight: '4px',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <RotateCcw size={14} />
                    {t('menu4.btn_cancel_sale', '판매취소')}
                  </button>
                )}
                <button 
                  type="button" 
                  onClick={() => setEditingOrder(null)} 
                  disabled={cancelingSale}
                  className="btn btn-outline" 
                  style={{ padding: '8px 18px', fontSize: '0.85rem', borderRadius: '8px', fontWeight: 600, fontFamily: "'SUITE', sans-serif" }}
                >
                  {t('menu1.edit_modal.cancel', '취소')}
                </button>
                <button 
                  type="submit" 
                  disabled={cancelingSale}
                  className="btn btn-primary" 
                  style={{ padding: '8px 22px', fontSize: '0.85rem', borderRadius: '8px', fontWeight: 700, fontFamily: "'SUITE', sans-serif" }}
                >
                  {t('menu1.edit_modal.save', '저장')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Cancel Sale Confirmation Modal */}
      {cancelSaleConfirmOpen && editingOrder && (
        <div
          className="modal-overlay"
          onClick={() => { if (!cancelingSale) setCancelSaleConfirmOpen(false); }}
          style={{ zIndex: 1150, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >
          <div
            className="modal-content"
            onClick={e => e.stopPropagation()}
            style={{
              maxWidth: '480px',
              width: '92%',
              borderRadius: '16px',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.4)',
              padding: 0,
              overflow: 'hidden',
              backgroundColor: 'var(--bg-primary, #ffffff)',
              fontFamily: "'SUITE', sans-serif"
            }}
          >
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '18px 22px',
              borderBottom: '1px solid var(--border-color)',
              background: 'linear-gradient(to right, rgba(239, 68, 68, 0.1), transparent)'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{
                  width: '34px',
                  height: '34px',
                  borderRadius: '10px',
                  backgroundColor: 'rgba(239, 68, 68, 0.14)',
                  color: '#dc2626',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}>
                  <RotateCcw size={18} />
                </div>
                <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {t('menu4.cancel_sale_title', '판매취소 확인')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => { if (!cancelingSale) setCancelSaleConfirmOpen(false); }}
                disabled={cancelingSale}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--text-secondary)',
                  cursor: cancelingSale ? 'not-allowed' : 'pointer',
                  padding: '4px',
                  display: 'flex'
                }}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <p style={{ margin: 0, fontSize: '0.92rem', fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.5 }}>
                {t('menu4.cancel_sale_desc', '이 장비의 판매를 취소하고 WIA 가용재고(판매가능)로 되돌리시겠습니까?')}
              </p>

              <div style={{
                padding: '12px 14px',
                borderRadius: '10px',
                background: 'var(--bg-secondary, #f8fafc)',
                border: '1px solid var(--border-color)',
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '8px 12px',
                fontSize: '0.84rem'
              }}>
                <div>
                  <span style={{ color: 'var(--text-muted)' }}>P/O: </span>
                  <strong style={{ color: 'var(--wia-blue)' }}>{editingOrder.reference_no || '-'}</strong>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted)' }}>Model: </span>
                  <strong style={{ color: 'var(--text-primary)' }}>{editingOrder.product_model?.model_name || '-'}</strong>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted)' }}>S/N: </span>
                  <strong style={{ color: 'var(--text-primary)' }}>{editingOrder.serial_number || '-'}</strong>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted)' }}>Dealer: </span>
                  <strong style={{ color: 'var(--text-primary)' }}>{editingOrder.dealer_company?.name || '-'}</strong>
                </div>
              </div>

              <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.55, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <li>{t('menu4.cancel_sale_effect_1', '[판매목록] 및 해당 딜러 포털 [내 구매내역]에서 즉시 제외됩니다.')}</li>
                <li>{t('menu4.cancel_sale_effect_2', "관리자·RSM·딜러 포털 [WIA 재고리스트]에 '판매가능' 상태로 재노출됩니다.")}</li>
                <li>{t('menu4.cancel_sale_effect_3', '딜러 주문·매출 정보(딜러, 주문일/번호, 주문월, 인보이스월, 판매가, 픽업일)가 초기화되며 기존 장비·물류 정보(구매가, S/N, ETD/ETA, 항구 등)는 유지됩니다.')}</li>
              </ul>

              {editingOrder.pickup_date && (
                <div style={{
                  padding: '10px 12px',
                  borderRadius: '8px',
                  background: 'rgba(245, 158, 11, 0.12)',
                  border: '1px solid rgba(245, 158, 11, 0.35)',
                  color: '#b45309',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  lineHeight: 1.45
                }}>
                  {t('menu4.cancel_sale_pickup_warning', {
                    date: toDateInputValue(editingOrder.pickup_date),
                    defaultValue: `출고/픽업 일자(${toDateInputValue(editingOrder.pickup_date)})가 이미 등록된 장비입니다. 판매취소 시 픽업 일자 및 연결된 출고증이 초기화됩니다.`
                  })}
                </div>
              )}

              {invoiceDocs.length > 0 && (
                <div style={{
                  padding: '10px 12px',
                  borderRadius: '8px',
                  background: 'rgba(239, 68, 68, 0.1)',
                  border: '1px solid rgba(239, 68, 68, 0.32)',
                  color: '#dc2626',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  lineHeight: 1.45
                }}>
                  {t('menu4.cancel_sale_invoice_warning', {
                    count: invoiceDocs.length,
                    defaultValue: `첨부된 정산서(Invoice PDF) ${invoiceDocs.length}건이 타 딜러 유출 방지를 위해 자동 삭제됩니다.`
                  })}
                </div>
              )}
            </div>

            <div style={{
              display: 'flex',
              justifyContent: 'flex-end',
              gap: '10px',
              padding: '14px 22px',
              borderTop: '1px solid var(--border-color)',
              backgroundColor: 'var(--bg-secondary, #f8fafc)'
            }}>
              <button
                type="button"
                onClick={() => setCancelSaleConfirmOpen(false)}
                disabled={cancelingSale}
                className="btn btn-outline"
                style={{ padding: '8px 16px', fontSize: '0.85rem', borderRadius: '8px', fontWeight: 600, fontFamily: "'SUITE', sans-serif" }}
              >
                {t('menu4.btn_close', '닫기')}
              </button>
              <button
                type="button"
                onClick={handleConfirmCancelSale}
                disabled={cancelingSale}
                style={{
                  padding: '8px 18px',
                  fontSize: '0.85rem',
                  borderRadius: '8px',
                  fontWeight: 700,
                  fontFamily: "'SUITE', sans-serif",
                  border: '1px solid #dc2626',
                  background: '#dc2626',
                  color: '#ffffff',
                  cursor: cancelingSale ? 'wait' : 'pointer',
                  opacity: cancelingSale ? 0.7 : 1
                }}
              >
                {cancelingSale
                  ? t('menu4.cancel_sale_processing', '처리 중...')
                  : t('menu4.cancel_sale_confirm_btn', '판매취소 확정')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Scoped CSS for hover effects */}
      <style>{`
        .sortable-th:hover {
          background-color: var(--bg-secondary) !important;
          color: var(--wia-blue) !important;
        }
        .sales-table-row:hover {
          background-color: var(--bg-secondary) !important;
        }
        .btn-cancel-sale:hover:not(:disabled) {
          background: rgba(239, 68, 68, 0.16) !important;
          border-color: rgba(220, 38, 38, 0.7) !important;
        }
      `}</style>
    </div>
  );
}
