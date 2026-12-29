import React, { useState, useEffect } from 'react';
import { Search, Package, CheckCircle2, Calendar, AlertCircle, X, Edit2, FileText, Trash2, Clock, ShoppingBag } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useStickyTableHeader } from '../../hooks/useStickyTableHeader';
import {
  PackingValueBadge,
  getPackingHighlight,
} from '../../components/PackingStatusBadge';

export default function AdminInventory({ isMobileView }) {
  const { t, i18n } = useTranslation();
  const isKo = !i18n?.language || String(i18n.language).toLowerCase().startsWith('ko');
  const { cardRef, toolbarRef } = useStickyTableHeader(!isMobileView);
  const [orders, setOrders] = useState([]);
  const [dealers, setDealers] = useState([]);
  const [portCodes, setPortCodes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [stockTypeFilter, setStockTypeFilter] = useState('ALL');
  const [pendingChanges, setPendingChanges] = useState({});

  // 임대 기간 모달 상태
  const [rentalModalOpen, setRentalModalOpen] = useState(false);
  const [rentalOrder, setRentalOrder] = useState(null);
  const [rentalDealerId, setRentalDealerId] = useState('');
  const [rentalStartDate, setRentalStartDate] = useState('');
  const [rentalEndDate, setRentalEndDate] = useState('');
  const [isRentalEditMode, setIsRentalEditMode] = useState(false);
  const [savingRental, setSavingRental] = useState(false);

  // 예약 기간 설정 모달 상태
  const [reserveModalOpen, setReserveModalOpen] = useState(false);
  const [reserveOrder, setReserveOrder] = useState(null);
  const [reserveDealerId, setReserveDealerId] = useState('');
  const [reserveStartDate, setReserveStartDate] = useState('');
  const [reserveEndDate, setReserveEndDate] = useState('');
  const [isReserveEditMode, setIsReserveEditMode] = useState(false);
  const [savingReserve, setSavingReserve] = useState(false);

  // 예약 상세 내역(예약내역 버튼) 모달 상태
  const [reserveDetailModalOpen, setReserveDetailModalOpen] = useState(false);
  const [reserveDetailOrder, setReserveDetailOrder] = useState(null);
  const [cancellingReserve, setCancellingReserve] = useState(false);

  // 예약 장비 판매완료 확정 모달 상태
  const [reserveSaleModalOpen, setReserveSaleModalOpen] = useState(false);
  const [reserveSaleOrder, setReserveSaleOrder] = useState(null);
  const [saleBuyerDealerId, setSaleBuyerDealerId] = useState('');
  const [confirmingSale, setConfirmingSale] = useState(false);

  const [expandedRows, setExpandedRows] = useState(new Set());

  const formatDateToYYYYMMDD = (dateVal) => {
    if (!dateVal) return '';
    const str = String(dateVal);
    const match = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) return `${match[1]}-${match[2]}-${match[3]}`;
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return '';
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  };

  // 예시 포맷: 2026.OCT.30
  const formatExpiryDateMMM = (dateVal) => {
    if (!dateVal) return '-';
    const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    const str = String(dateVal);
    const match = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
      const [, yyyy, mm, dd] = match;
      const mIdx = parseInt(mm, 10) - 1;
      if (mIdx >= 0 && mIdx < 12) {
        return `${yyyy}.${months[mIdx]}.${dd}`;
      }
    }
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return '-';
    const yyyy = d.getFullYear();
    const mmm = months[d.getMonth()];
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}.${mmm}.${dd}`;
  };

  const formatRentalPeriod = (startDate, endDate) => {
    if (!startDate && !endDate) return '미설정';
    const startStr = startDate ? new Date(startDate).toLocaleDateString() : '';
    const endStr = endDate ? new Date(endDate).toLocaleDateString() : '';
    if (startStr && endStr) return `${startStr} ~ ${endStr}`;
    if (endStr) return `~ ${endStr}`;
    return `${startStr} ~`;
  };

  const formatReservationPeriod = (startDate, endDate) => {
    if (!startDate && !endDate) return '미설정';
    const startStr = startDate ? formatExpiryDateMMM(startDate) : '';
    const endStr = endDate ? formatExpiryDateMMM(endDate) : '';
    if (startStr && endStr) return `${startStr} ~ ${endStr}`;
    if (endStr) return `~ ${endStr}`;
    return `${startStr} ~`;
  };

  const getRemainingDaysLabel = (expiryVal) => {
    if (!expiryVal) return null;
    const ymd = formatDateToYYYYMMDD(expiryVal);
    if (!ymd) return null;
    const [y, m, d] = ymd.split('-').map(Number);
    const endDay = new Date(y, m - 1, d, 23, 59, 59);
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
    const diffDays = Math.round((new Date(y, m - 1, d, 0, 0, 0) - todayStart) / (1000 * 60 * 60 * 24));
    if (endDay < now) return { text: t('menu2.badge_expired', '만료됨'), urgent: true };
    if (diffDays === 0) return { text: t('menu2.badge_expires_today', '오늘 만료 (D-Day)'), urgent: true };
    if (diffDays <= 2) return { text: t('menu2.badge_days_left', { count: diffDays, defaultValue: `D-${diffDays}일 남음` }), urgent: true };
    return { text: t('menu2.badge_days_left', { count: diffDays, defaultValue: `D-${diffDays}일 남음` }), urgent: false };
  };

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
      const res = await fetch('/api/orders?is_corporate_stock=true');
      const data = await res.json();
      if (Array.isArray(data)) {
        // WIA 재고리스트는 유럽법인 가용재고(F번호) 중 딜러주문(DEALER_ORDER)이 아닌 항목만 노출
        setOrders(
          data.filter((o) => {
            const ref = String(o.reference_no || '').trim().toUpperCase();
            const sType = String(o.stock_type || 'AVAILABLE').trim().toUpperCase();
            return ref.startsWith('F') && o.is_corporate_stock !== false && sType !== 'DEALER_ORDER';
          })
        );
      }
    } catch (err) {
      console.error("Failed to fetch inventory:", err);
    } finally {
      setLoading(false);
    }
  };

  const fetchDealersAndPorts = async () => {
    try {
      const [dealersRes, portsRes] = await Promise.all([
        fetch('/api/dealers'),
        fetch('/api/master-data/port-codes')
      ]);
      const data = await dealersRes.json();
      if (Array.isArray(data)) {
        setDealers(data);
      }
      setPortCodes(await portsRes.json());
    } catch (err) {
      console.error("Failed to fetch dealers or ports:", err);
    }
  };

  useEffect(() => {
    fetchInventory();
    fetchDealersAndPorts();
  }, []);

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

  const isCorporateDealerName = (name) => {
    const normalized = String(name || '').trim().toUpperCase();
    return normalized === 'WME' || normalized === 'HWME';
  };

  const isDealerSelectionEnabledForStatus = (stockType) => {
    return ['DEALER_ORDER', 'RESERVED', 'RENTAL'].includes(stockType);
  };

  const getDealerSelectConfig = (order, sType) => {
    const canSelectDealer = isDealerSelectionEnabledForStatus(sType);
    const selectableDealers = sType === 'DEALER_ORDER'
      ? dealers.filter(d => !isCorporateDealerName(d.name))
      : dealers;
    const rawDealerValue = pendingChanges[order.id]?.dealerId !== undefined
      ? String(pendingChanges[order.id].dealerId)
      : String(order.dealer_company_id || '');
    const selectedDealerObj = dealers.find(d => String(d.id) === rawDealerValue);
    const selectValue =
      sType === 'DEALER_ORDER' && (!selectedDealerObj || isCorporateDealerName(selectedDealerObj.name))
        ? ''
        : rawDealerValue;
    return { canSelectDealer, selectableDealers, selectValue };
  };

  const handlePendingChange = (orderId, field, value) => {
    const order = orders.find(o => o.id === orderId);
    setPendingChanges(prev => {
      const currentOrderChanges = { ...(prev[orderId] || {}) };
      if (order) {
        const origStockType = order.stock_type || 'AVAILABLE';
        const origDealerId = String(order.dealer_company_id || '');
        if (field === 'stockType') {
          if (value === origStockType) {
            delete currentOrderChanges.stockType;
          } else {
            currentOrderChanges.stockType = value;
          }
          // 법인재고 유지 상태(판매가능/전시/프로모션)로 변경 시 대기 중인 딜러 선택을 초기화하여 실수 발주 방지
          if (!isDealerSelectionEnabledForStatus(value)) {
            delete currentOrderChanges.dealerId;
          }
        } else if (field === 'dealerId') {
          const effectiveStockType = currentOrderChanges.stockType !== undefined ? currentOrderChanges.stockType : origStockType;
          if (!isDealerSelectionEnabledForStatus(effectiveStockType)) {
            return prev;
          }
          if (String(value) === origDealerId) {
            delete currentOrderChanges.dealerId;
          } else {
            currentOrderChanges.dealerId = value;
          }
        } else {
          currentOrderChanges[field] = value;
        }
      } else {
        currentOrderChanges[field] = value;
      }

      const next = { ...prev };
      if (Object.keys(currentOrderChanges).length === 0) {
        delete next[orderId];
      } else {
        next[orderId] = currentOrderChanges;
      }
      return next;
    });
  };

  const handleCancelPendingChanges = (orderId) => {
    setPendingChanges(prev => {
      const next = { ...prev };
      delete next[orderId];
      return next;
    });
  };

  const handleUpdateStockType = async (orderId, newType) => {
    try {
      const res = await fetch(`/api/orders/${orderId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stock_type: newType })
      });
      if (res.ok) {
        if (newType === 'DEALER_ORDER') {
          alert('딜러주문(DEALER_ORDER) 상태로 변경되어 WIA 재고리스트에서 제외되었습니다.');
        } else {
          alert(`장비 ID ${orderId}의 용도가 ${newType}으로 변경되었습니다.`);
        }
        return true;
      } else {
        const errorData = await res.json();
        alert(`용도 변경 실패: ${errorData.detail || "알 수 없는 오류"}`);
        return false;
      }
    } catch (err) {
      console.error("Failed to update stock type:", err);
      alert("용도 변경 중 오류가 발생했습니다.");
      return false;
    }
  };

  const handleAssignDealer = async (orderId, dealerId, stockType = 'DEALER_ORDER') => {
    if (!dealerId) return false;
    try {
      const res = await fetch(`/api/orders/${orderId}/assign-dealer`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dealer_company_id: parseInt(dealerId, 10),
          stock_type: stockType
        })
      });
      if (res.ok) {
        alert(
          stockType === 'DEALER_ORDER'
            ? t('menu2.msg_dealer_order_success', '딜러 발주로 변경되어 WIA 재고리스트에서 제외되었습니다.')
            : t('menu2.msg_dealer_updated', '딜러 정보가 변경되었습니다.')
        );
        return true;
      } else {
        const errorData = await res.json().catch(() => ({}));
        alert(`변경 실패: ${errorData.detail || "알 수 없는 오류"}`);
        return false;
      }
    } catch (err) {
      console.error("Failed to assign dealer:", err);
      alert("변경 중 오류가 발생했습니다.");
      return false;
    }
  };

  const handleConfirmChanges = async (orderId) => {
    const changes = pendingChanges[orderId];
    if (!changes) return;

    const order = orders.find(o => o.id === orderId);
    if (!order) return;

    const effectiveStockType = changes.stockType !== undefined ? changes.stockType : (order.stock_type || 'AVAILABLE');
    const effectiveDealerId = changes.dealerId !== undefined ? changes.dealerId : order.dealer_company_id;

    // 1. 상태가 '예약'(RESERVED)인 경우 -> '예약 기간 설정' 팝업 모달 오픈
    if (effectiveStockType === 'RESERVED') {
      const reserveTargetDealerId = changes.dealerId !== undefined
        ? changes.dealerId
        : (order.reserved_dealer_id || order.dealer_company_id);

      if (!reserveTargetDealerId) {
        alert("예약을 진행할 딜러를 선택해 주세요.");
        return;
      }
      setReserveOrder(order);
      setReserveDealerId(String(reserveTargetDealerId));

      const today = new Date();
      const defaultStart = order.reservation_start_date
        ? formatDateToYYYYMMDD(order.reservation_start_date)
        : formatDateToYYYYMMDD(today);
      let defaultEnd = '';
      if (order.reservation_expiry_date && order.stock_type === 'RESERVED') {
        defaultEnd = formatDateToYYYYMMDD(order.reservation_expiry_date);
      } else {
        const oneWeekLater = new Date(today);
        oneWeekLater.setDate(oneWeekLater.getDate() + 7);
        defaultEnd = formatDateToYYYYMMDD(oneWeekLater);
      }
      setReserveStartDate(defaultStart);
      setReserveEndDate(defaultEnd);
      setIsReserveEditMode(false);
      setReserveModalOpen(true);
      return;
    }

    // 2. 상태가 '임대'(RENTAL)인 경우 -> 팝업 모달창을 띄워 일정 입력 진행
    if (effectiveStockType === 'RENTAL') {
      if (!effectiveDealerId) {
        alert("임대를 진행할 딜러를 선택해 주세요.");
        return;
      }
      setRentalOrder(order);
      setRentalDealerId(effectiveDealerId);

      const today = new Date();
      const defaultStart = order.rental_start_date ? formatDateToYYYYMMDD(order.rental_start_date) : formatDateToYYYYMMDD(today);
      let defaultEnd = '';
      if (order.rental_expiry_date) {
        defaultEnd = formatDateToYYYYMMDD(order.rental_expiry_date);
      } else {
        const sixMonthsLater = new Date(today);
        sixMonthsLater.setMonth(sixMonthsLater.getMonth() + 6);
        defaultEnd = formatDateToYYYYMMDD(sixMonthsLater);
      }
      setRentalStartDate(defaultStart);
      setRentalEndDate(defaultEnd);
      setIsRentalEditMode(false);
      setRentalModalOpen(true);
      return;
    }

    // 3. 상태가 '딜러주문'(DEALER_ORDER)인 경우 -> 반드시 구매 딜러 선택 필수 후 단일 API로 딜러발주 확정
    if (effectiveStockType === 'DEALER_ORDER') {
      const selectedDealer = dealers.find(d => String(d.id) === String(effectiveDealerId));
      if (!effectiveDealerId || !selectedDealer || isCorporateDealerName(selectedDealer.name)) {
        alert(t('menu2.msg_select_order_dealer', '딜러주문을 실행하려면 구매 딜러를 선택해 주세요.'));
        return;
      }
      const confirmMsg = t('menu2.confirm_dealer_order', {
        dealer: selectedDealer.name,
        defaultValue: `선택한 딜러(${selectedDealer.name})로 딜러발주를 확정하시겠습니까?\n확정 시 WIA 재고리스트에서 제외되고 판매목록으로 이동합니다.`
      });
      if (!window.confirm(confirmMsg)) return;

      const success = await handleAssignDealer(orderId, effectiveDealerId, 'DEALER_ORDER');
      if (success) {
        setPendingChanges(prev => {
          const next = { ...prev };
          delete next[orderId];
          return next;
        });
        fetchInventory();
      }
      return;
    }

    // 4. '판매가능'/'전시'/'프로모션' 등 법인재고 유지 상태에서는 딜러발주 차단
    if (changes.dealerId) {
      const targetDealer = dealers.find(d => String(d.id) === String(changes.dealerId));
      if (!targetDealer || !isCorporateDealerName(targetDealer.name)) {
        alert(
          t(
            'menu2.msg_require_dealer_order_status',
            "판매가능 상태에서는 딜러발주를 진행할 수 없습니다.\n먼저 '상태'를 '딜러주문'으로 설정한 후 구매 딜러를 선택해 주세요."
          )
        );
        return;
      }
    }

    if (changes.dealerId || changes.stockType) {
      if (!window.confirm("선택한 내용으로 변경을 확정하시겠습니까?")) return;
    }

    let success = true;
    if (changes.dealerId) {
      success = await handleAssignDealer(orderId, changes.dealerId, effectiveStockType);
    }
    if (success && changes.stockType) {
      success = await handleUpdateStockType(orderId, changes.stockType);
    }

    if (success) {
      setPendingChanges(prev => {
        const next = { ...prev };
        delete next[orderId];
        return next;
      });
      fetchInventory(); // 목록 새로고침
    }
  };

  // 상세내역에서 임대 [기간수정] 버튼 클릭 시 모달 열기
  const handleOpenRentalModalForEdit = (order) => {
    setRentalOrder(order);
    setRentalDealerId(order.dealer_company_id ? String(order.dealer_company_id) : '');

    const today = new Date();
    const defaultStart = order.rental_start_date ? formatDateToYYYYMMDD(order.rental_start_date) : formatDateToYYYYMMDD(today);
    let defaultEnd = '';
    if (order.rental_expiry_date) {
      defaultEnd = formatDateToYYYYMMDD(order.rental_expiry_date);
    } else {
      const sixMonthsLater = new Date(today);
      sixMonthsLater.setMonth(sixMonthsLater.getMonth() + 6);
      defaultEnd = formatDateToYYYYMMDD(sixMonthsLater);
    }
    setRentalStartDate(defaultStart);
    setRentalEndDate(defaultEnd);
    setIsRentalEditMode(true);
    setRentalModalOpen(true);
  };

  // 임대 빠른 기간 프리셋 버튼
  const handleQuickPeriod = (months) => {
    const start = rentalStartDate ? new Date(rentalStartDate) : new Date();
    const end = new Date(start);
    end.setMonth(end.getMonth() + months);
    if (!rentalStartDate) {
      setRentalStartDate(formatDateToYYYYMMDD(start));
    }
    setRentalEndDate(formatDateToYYYYMMDD(end));
  };

  // 팝업 모달에서 [임대기간 확정] 클릭 시 저장
  const handleSaveRentalPeriod = async () => {
    if (!rentalOrder) return;
    if (!rentalStartDate || !rentalEndDate) {
      alert(t('menu2.msg_select_rental_dates', '임대 시작일과 종료일을 모두 입력(달력 선택)해 주세요.'));
      return;
    }
    if (new Date(rentalStartDate) > new Date(rentalEndDate)) {
      alert(t('menu2.msg_rental_end_after_start', '임대 종료일은 시작일보다 이후여야 합니다.'));
      return;
    }

    setSavingRental(true);
    try {
      const payload = {
        stock_type: 'RENTAL',
        rental_start_date: new Date(rentalStartDate).toISOString(),
        rental_expiry_date: new Date(rentalEndDate).toISOString()
      };
      if (rentalDealerId) {
        payload.dealer_company_id = parseInt(rentalDealerId);
      }

      const res = await fetch(`/api/orders/${rentalOrder.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        alert(isRentalEditMode ? t('menu2.msg_rental_edited', '임대 기간이 수정되었습니다.') : t('menu2.msg_rental_saved', '임대 상태 및 임대 기간 설정이 완료되었습니다.'));
        setPendingChanges(prev => {
          const next = { ...prev };
          delete next[rentalOrder.id];
          return next;
        });
        setRentalModalOpen(false);
        setRentalOrder(null);
        fetchInventory();
      } else {
        const errorData = await res.json();
        alert(`저장 실패: ${errorData.detail || "알 수 없는 오류"}`);
      }
    } catch (err) {
      console.error("Failed to save rental period:", err);
      alert(t('menu2.msg_rental_save_error', '임대 기간 저장 중 오류가 발생했습니다.'));
    } finally {
      setSavingRental(false);
    }
  };

  // ==========================================
  // 예약(Reservation) 관련 핸들러
  // ==========================================

  // 예약 빠른 기간 프리셋 버튼 (+1주 / +2주)
  const handleQuickReserveDays = (days) => {
    const start = reserveStartDate ? new Date(reserveStartDate) : new Date();
    const end = new Date(start);
    end.setDate(end.getDate() + days);
    if (!reserveStartDate) {
      setReserveStartDate(formatDateToYYYYMMDD(start));
    }
    setReserveEndDate(formatDateToYYYYMMDD(end));
  };

  // 예약 상세 내역 팝업에서 [기간수정] 클릭 시
  const handleOpenReserveModalForEdit = (order) => {
    setReserveDetailModalOpen(false);
    setReserveOrder(order);
    setReserveDealerId(
      order.reserved_dealer_id
        ? String(order.reserved_dealer_id)
        : (order.dealer_company_id ? String(order.dealer_company_id) : '')
    );

    const today = new Date();
    const defaultStart = order.reservation_start_date
      ? formatDateToYYYYMMDD(order.reservation_start_date)
      : formatDateToYYYYMMDD(today);
    let defaultEnd = '';
    if (order.reservation_expiry_date) {
      defaultEnd = formatDateToYYYYMMDD(order.reservation_expiry_date);
    } else {
      const oneWeekLater = new Date(today);
      oneWeekLater.setDate(oneWeekLater.getDate() + 7);
      defaultEnd = formatDateToYYYYMMDD(oneWeekLater);
    }
    setReserveStartDate(defaultStart);
    setReserveEndDate(defaultEnd);
    setIsReserveEditMode(true);
    setReserveModalOpen(true);
  };

  // 팝업 모달에서 [예약기간 확정] 클릭 시 저장
  const handleSaveReservePeriod = async () => {
    if (!reserveOrder) return;
    if (!reserveDealerId) {
      alert(t('menu2.msg_select_reserve_dealer', '예약을 진행할 딜러사를 선택해 주세요.'));
      return;
    }
    if (!reserveStartDate || !reserveEndDate) {
      alert(t('menu2.msg_select_reserve_dates', '예약 시작일과 종료일(만료일)을 모두 선택해 주세요.'));
      return;
    }
    if (new Date(reserveStartDate) > new Date(reserveEndDate)) {
      alert(t('menu2.msg_reserve_end_after_start', '예약 종료일(만료일)은 시작일보다 이후여야 합니다.'));
      return;
    }

    setSavingReserve(true);
    try {
      const res = await fetch(`/api/orders/${reserveOrder.id}/reserve`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reserved_dealer_id: parseInt(reserveDealerId, 10),
          reservation_start_date: new Date(reserveStartDate).toISOString(),
          reservation_expiry_date: new Date(reserveEndDate).toISOString()
        })
      });

      if (res.ok) {
        alert(isReserveEditMode ? t('menu2.msg_reserve_edited', '예약 정보 및 기간이 수정되었습니다.') : t('menu2.msg_reserve_saved', '예약 상태 및 예약 기간 설정이 완료되었습니다.'));
        setPendingChanges(prev => {
          const next = { ...prev };
          delete next[reserveOrder.id];
          return next;
        });
        setReserveModalOpen(false);
        setReserveOrder(null);
        fetchInventory();
      } else {
        const errorData = await res.json();
        alert(`예약 저장 실패: ${errorData.detail || "알 수 없는 오류"}`);
      }
    } catch (err) {
      console.error("Failed to save reservation:", err);
      alert(t('menu2.msg_reserve_save_error', '예약 기간 저장 중 오류가 발생했습니다.'));
    } finally {
      setSavingReserve(false);
    }
  };

  // [예약내역] 버튼 클릭 -> 상세 내역 팝업 오픈
  const handleOpenReserveDetail = (order) => {
    setReserveDetailOrder(order);
    setReserveDetailModalOpen(true);
  };

  // 상세 내역 팝업 내 [예약취소] 클릭
  const handleCancelReservation = async (order) => {
    if (!order) return;
    if (!window.confirm(t('menu2.msg_confirm_cancel_reserve', "정말로 예약을 취소하시겠습니까?\n예약 취소 시 프로모션 등록 장비는 '프로모션'으로, 일반 재고는 '판매가능' 상태로 복귀합니다."))) {
      return;
    }

    setCancellingReserve(true);
    try {
      const res = await fetch(`/api/orders/${order.id}/cancel-reservation`, {
        method: 'PATCH'
      });
      if (res.ok) {
        const updatedOrder = await res.json();
        alert(
          updatedOrder.stock_type === 'PROMOTION'
            ? "예약이 취소되어 프로모션 상태로 복귀되었습니다."
            : "예약이 취소되어 판매가능 상태로 복귀되었습니다."
        );
        setReserveDetailModalOpen(false);
        setReserveDetailOrder(null);
        setPendingChanges(prev => {
          const next = { ...prev };
          delete next[order.id];
          return next;
        });
        fetchInventory();
      } else {
        const err = await res.json();
        alert(err.detail || "예약 취소 실패");
      }
    } catch (e) {
      console.error("Failed to cancel reservation:", e);
      alert("서버 연결 실패");
    } finally {
      setCancellingReserve(false);
    }
  };

  // [판매완료] 버튼 클릭 -> 구매 딜러 확인 모달 오픈 (예약 딜러 자동 선택)
  const handleOpenReserveSaleModal = (order) => {
    setReserveDetailModalOpen(false);
    setReserveSaleOrder(order);
    const defaultBuyerId = order.reserved_dealer_id || order.dealer_company_id || '';
    setSaleBuyerDealerId(defaultBuyerId ? String(defaultBuyerId) : '');
    setReserveSaleModalOpen(true);
  };

  // 판매완료 모달에서 [판매완료 확정] 클릭 -> 딜러 발주로 귀속 전환
  const handleConfirmReservationSale = async () => {
    if (!reserveSaleOrder) return;
    if (!saleBuyerDealerId) {
      alert(t('menu2.msg_select_buyer_dealer', '최종 실 구매 딜러사를 선택해 주세요.'));
      return;
    }
    const chosenDealer = dealers.find(d => d.id === parseInt(saleBuyerDealerId, 10));
    if (chosenDealer && chosenDealer.name.toUpperCase() === 'WME') {
      alert("실 구매 현지 딜러사를 선택해 주세요. (WME 제외)");
      return;
    }

    setConfirmingSale(true);
    try {
      const res = await fetch(`/api/orders/${reserveSaleOrder.id}/confirm-reservation-sale`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          final_buyer_dealer_id: parseInt(saleBuyerDealerId, 10)
        })
      });
      if (res.ok) {
        alert(t('menu2.msg_sale_confirmed', '판매완료 처리되어 판매목록으로 이관되었습니다.'));
        setReserveSaleModalOpen(false);
        setReserveSaleOrder(null);
        setPendingChanges(prev => {
          const next = { ...prev };
          delete next[reserveSaleOrder.id];
          return next;
        });
        fetchInventory();
      } else {
        const err = await res.json();
        alert(err.detail || "판매완료 처리 실패");
      }
    } catch (e) {
      console.error("Failed to confirm reservation sale:", e);
      alert("서버 연결 실패");
    } finally {
      setConfirmingSale(false);
    }
  };

  const filteredOrders = orders.filter(o => {
    const query = searchQuery.toLowerCase();
    const matchesQuery = (o.reference_no && o.reference_no.toLowerCase().includes(query)) ||
      (o.nc && o.nc.toLowerCase().includes(query)) ||
      (o.product_model && o.product_model.model_name && o.product_model.model_name.toLowerCase().includes(query)) ||
      (o.serial_number && o.serial_number.toLowerCase().includes(query)) ||
      (o.detail_spec && o.detail_spec.toLowerCase().includes(query)) ||
      (o.packing_date && o.packing_date.toLowerCase().includes(query)) ||
      (o.reserved_dealer && o.reserved_dealer.name && o.reserved_dealer.name.toLowerCase().includes(query)) ||
      (o.dealer_company && o.dealer_company.name && o.dealer_company.name.toLowerCase().includes(query));

    const sType = o.stock_type || 'AVAILABLE';
    const matchesType = stockTypeFilter === 'ALL' || sType === stockTypeFilter;

    return matchesQuery && matchesType;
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
      case 'price': {
        const numA = Number(a.price) || 0;
        const numB = Number(b.price) || 0;
        return sortConfig.direction === 'asc' ? numA - numB : numB - numA;
      }
      case 'po':
        valA = a.reference_no || '';
        valB = b.reference_no || '';
        break;
      case 'detail_spec':
        valA = a.detail_spec || '';
        valB = b.detail_spec || '';
        break;
      case 'eta': {
        const timeA = a.eta ? new Date(a.eta).getTime() : 0;
        const timeB = b.eta ? new Date(b.eta).getTime() : 0;
        return sortConfig.direction === 'asc' ? timeA - timeB : timeB - timeA;
      }
      case 'progress': {
        const statusMap = { CONFIRMED: 1, IN_PRODUCTION: 2, SHIPPING: 3, ARRIVED: 4, IN_STOCK: 5 };
        const rankA = statusMap[String(a.current_status || '').toUpperCase()] || 0;
        const rankB = statusMap[String(b.current_status || '').toUpperCase()] || 0;
        return sortConfig.direction === 'asc' ? rankA - rankB : rankB - rankA;
      }
      case 'port':
        valA = getStandardPort(a.destination_port) || '';
        valB = getStandardPort(b.destination_port) || '';
        break;
      case 'stock_type':
        valA = pendingChanges[a.id]?.stockType || a.stock_type || 'AVAILABLE';
        valB = pendingChanges[b.id]?.stockType || b.stock_type || 'AVAILABLE';
        break;
      case 'dealer':
        valA = a.stock_type === 'RESERVED' ? (a.reserved_dealer?.name || '') : (a.dealer_company?.name || '');
        valB = b.stock_type === 'RESERVED' ? (b.reserved_dealer?.name || '') : (b.dealer_company?.name || '');
        break;
      default:
        return 0;
    }

    const cmp = String(valA).localeCompare(String(valB), undefined, { numeric: true, sensitivity: 'base' });
    return sortConfig.direction === 'asc' ? cmp : -cmp;
  });

  // 주문/배송현황(AdminDashboard)의 P/O 기준 '진행상황' 단계 라벨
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

  // 상태 드롭다운 공통 옵션: [판매가능 > 예약 > 딜러주문 > 임대 > 전시 > 프로모션]
  const renderStockTypeOptions = () => (
    <>
      <option value="AVAILABLE" style={{ background: 'var(--bg-secondary)', color: 'var(--text-primary)' }}>{t('menu2.type_available', '판매가능')}</option>
      <option value="RESERVED" style={{ background: 'var(--bg-secondary)', color: 'var(--text-primary)' }}>{t('menu2.type_reserved', '예약')}</option>
      <option value="DEALER_ORDER" style={{ background: 'var(--bg-secondary)', color: 'var(--text-primary)' }}>{t('menu2.type_dealer_order', '딜러주문')}</option>
      <option value="RENTAL" style={{ background: 'var(--bg-secondary)', color: 'var(--text-primary)' }}>{t('menu2.type_rental', '임대')}</option>
      <option value="SHOWROOM" style={{ background: 'var(--bg-secondary)', color: 'var(--text-primary)' }}>{t('menu2.type_showroom', '전시')}</option>
      <option value="PROMOTION" style={{ background: 'var(--bg-secondary)', color: 'var(--text-primary)' }}>{t('menu2.type_promotion', '프로모션')}</option>
    </>
  );

  const getStockTypeColors = (sType) => {
    if (sType === 'AVAILABLE') return { bg: 'hsla(142, 76%, 46%, 0.2)', color: 'var(--status-stock)' };
    if (sType === 'RESERVED') return { bg: 'hsla(262, 83%, 58%, 0.15)', color: '#7c3aed' };
    if (sType === 'DEALER_ORDER') return { bg: 'hsla(200, 76%, 46%, 0.2)', color: 'var(--accent-cyan)' };
    if (sType === 'RENTAL') return { bg: 'hsla(45, 93%, 58%, 0.2)', color: 'var(--status-production)' };
    if (sType === 'SHOWROOM') return { bg: 'hsla(200, 90%, 60%, 0.2)', color: 'var(--accent-cyan)' };
    if (sType === 'PROMOTION') return { bg: 'hsla(340, 82%, 52%, 0.18)', color: '#e11d48' };
    return { bg: 'var(--bg-secondary)', color: 'var(--text-primary)' };
  };

  return (
    <div className="page-body">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', paddingTop: '4px', paddingLeft: '28px' }}>
        <div>
          <h1 style={{ fontSize: '1.8rem', marginBottom: '4px' }}>{t('menu2.page_title', 'WIA 재고리스트')}</h1>
          {t('menu2.page_desc', '') && (
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem' }}>
              {t('menu2.page_desc', '')}
            </p>
          )}
        </div>
      </div>

      <div ref={cardRef} className="glass-card no-hover-bg" style={{ padding: '28px', marginBottom: '32px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <h2 style={{ fontSize: '1.3rem', display: 'flex', alignItems: 'center', gap: '10px', margin: 0 }}>
              <Package size={20} color="var(--status-stock)" />
              <span>{t('menu2.inventory_list_title', 'WIA 가용재고 목록')}</span>
            </h2>
          </div>
        </div>

        {/* 리스트 재고 수량 통계 + 검색/필터 통합 Header (틀 고정 대상) */}
        <div ref={toolbarRef} className="sticky-freeze-toolbar">
        <div style={{
          padding: isMobileView ? '14px 16px' : '12px 20px', backgroundColor: 'var(--bg-card)',
          border: '1px solid var(--border-color)', borderRadius: '12px',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap',
          boxShadow: '0 4px 12px rgba(0, 0, 0, 0.05)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: isMobileView ? '14px' : '18px', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{t('menu2.stat_all', '전체')}:</span>
              <span style={{ fontSize: '0.78rem', fontWeight: 'bold', color: 'var(--text-primary)' }}>{filteredOrders.length}</span>
            </div>
            <div style={{ height: '16px', width: '1px', backgroundColor: 'var(--border-color)' }}></div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{t('menu2.type_available', '판매가능')}:</span>
              <span style={{ fontSize: '0.78rem', fontWeight: 'bold', color: 'var(--status-stock)' }}>
                {filteredOrders.filter(o => (o.stock_type || 'AVAILABLE') === 'AVAILABLE').length}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{t('menu2.type_reserved', '예약')}:</span>
              <span style={{ fontSize: '0.78rem', fontWeight: 'bold', color: '#7c3aed' }}>
                {filteredOrders.filter(o => (o.stock_type || 'AVAILABLE') === 'RESERVED').length}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{t('menu2.type_rental', '임대')}:</span>
              <span style={{ fontSize: '0.78rem', fontWeight: 'bold', color: 'var(--status-production)' }}>
                {filteredOrders.filter(o => (o.stock_type || 'AVAILABLE') === 'RENTAL').length}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{t('menu2.type_showroom', '전시')}:</span>
              <span style={{ fontSize: '0.78rem', fontWeight: 'bold', color: '#4da6ff' }}>
                {filteredOrders.filter(o => (o.stock_type || 'AVAILABLE') === 'SHOWROOM').length}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{t('menu2.type_promotion', '프로모션')}:</span>
              <span style={{ fontSize: '0.78rem', fontWeight: 'bold', color: 'var(--text-primary)' }}>
                {filteredOrders.filter(o => (o.stock_type || 'AVAILABLE') === 'PROMOTION').length}
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', width: isMobileView ? '100%' : 'auto', marginLeft: isMobileView ? 0 : 'auto' }}>
            <div style={{ position: 'relative', flex: isMobileView ? 1 : 'none' }}>
              <Search size={14} color="var(--text-muted)" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
              <input
                type="text"
                placeholder={t('menu2.search_placeholder', '검색')}
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                style={{
                  background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-primary)',
                  padding: '6px 11px 6px 32px', borderRadius: '10px', fontSize: '0.78rem', width: isMobileView ? '100%' : '210px',
                  boxSizing: 'border-box'
                }}
              />
            </div>
            <select
              value={stockTypeFilter}
              onChange={e => setStockTypeFilter(e.target.value)}
              style={{
                background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-primary)',
                padding: '6px 11px', borderRadius: '10px', fontSize: '0.78rem', cursor: 'pointer', flex: isMobileView ? 1 : 'none'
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
                  const [key, direction] = e.target.value.split('_');
                  setSortConfig({ key, direction });
                }
              }}
              style={{
                background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-primary)',
                padding: '6px 11px', borderRadius: '10px', fontSize: '0.78rem', cursor: 'pointer', flex: isMobileView ? 1 : 'none'
              }}
              title={t('common.sort_by', '정렬 기준')}
            >
              <option value="">{t('common.sort_default', '기본 정렬')}</option>
              <option value="model_asc">{t('menu2.header_model', '모델')} ▲ {t('common.sort_asc', '(오름차순)')}</option>
              <option value="model_desc">{t('menu2.header_model', '모델')} ▼ {t('common.sort_desc', '(내림차순)')}</option>
              <option value="price_asc">{t('menu2.header_buying', '구매가')} ▲ {t('common.sort_lowest', '(낮은순)')}</option>
              <option value="price_desc">{t('menu2.header_buying', '구매가')} ▼ {t('common.sort_highest', '(높은순)')}</option>
              <option value="progress_asc">{t('menu2.header_progress', '진행상황')} ▲ {t('common.sort_stage_early', '(초기단계순)')}</option>
              <option value="progress_desc">{t('menu2.header_progress', '진행상황')} ▼ {t('common.sort_stage_late', '(완료단계순)')}</option>
              <option value="eta_asc">ETA ▲ {t('common.sort_earliest', '(빠른순)')}</option>
              <option value="eta_desc">ETA ▼ {t('common.sort_latest', '(늦은순)')}</option>
              <option value="po_asc">{t('menu2.header_po', '발주번호')} ▲</option>
              <option value="po_desc">{t('menu2.header_po', '발주번호')} ▼</option>
              <option value="nc_asc">{t('menu2.header_nc', 'NC')} ▲</option>
              <option value="nc_desc">{t('menu2.header_nc', 'NC')} ▼</option>
              <option value="sn_asc">{t('menu2.header_sn', 'S/N')} ▲</option>
              <option value="sn_desc">{t('menu2.header_sn', 'S/N')} ▼</option>
              <option value="port_asc">{t('menu2.header_port', '도착지')} ▲</option>
              <option value="port_desc">{t('menu2.header_port', '도착지')} ▼</option>
            </select>
          </div>
        </div>
        </div>

        {isMobileView ? (
          <div className="mobile-cards-grid">
            {loading ? (
              <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>{t('common.loading', 'Loading data...')}</div>
            ) : sortedOrders.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>{t('common.no_data', 'No inventory available.')}</div>
            ) : (
              sortedOrders.map((order) => {
                const sType = pendingChanges[order.id]?.stockType || order.stock_type || 'AVAILABLE';
                const showSchedule = ['SHIPPING', 'ARRIVED', 'IN_STOCK'].includes(order.current_status);
                const packingInfo = getPackingHighlight(order.packing_date, order.delivery_request_date, isKo);
                const { bg: typeBgColor, color: typeColor } = getStockTypeColors(sType);
                const isConfirmedReserved = order.stock_type === 'RESERVED' && (!pendingChanges[order.id]?.stockType || pendingChanges[order.id]?.stockType === 'RESERVED');
                const { canSelectDealer, selectableDealers, selectValue: mobileDealerSelectValue } = getDealerSelectConfig(order, sType);

                return (
                  <div key={order.id} className="mobile-order-card" onClick={() => toggleRow(order.id)} style={{ cursor: 'pointer' }}>
                    <div className="mobile-order-header" style={{ display: 'flex', justifyContent: 'flex-start', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <div style={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--text-primary)' }}>
                        {order.product_model ? order.product_model.model_name : 'Unknown Model'}
                      </div>
                      <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', background: 'var(--bg-input)', padding: '2px 6px', borderRadius: '4px', border: '1px solid var(--border-color)' }}>
                        {order.nc || 'F0iP'}
                      </div>
                    </div>
                    <div className="mobile-order-meta" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 12px', fontSize: '0.86rem' }}>
                      <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>P/O: <strong style={{ color: 'var(--accent-cyan)' }}>{order.reference_no || '-'}</strong></span>
                      <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>S/N: <strong style={{ color: 'var(--text-primary)' }}>{order.serial_number || '-'}</strong></span>
                      <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>Status: <strong style={{ color: 'rgb(255, 87, 51)' }}>{getOrderProgressLabel(order.current_status)}</strong></span>
                      <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>Buying: <strong style={{ color: 'var(--text-primary)' }}>{order.price ? (!isNaN(order.price) ? Number(order.price).toLocaleString() : order.price) : '-'}</strong></span>
                    </div>

                    <div className="mobile-order-meta" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 12px', fontSize: '0.86rem' }}>
                      <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>ETA: <strong style={{ color: 'var(--text-primary)' }}>{showSchedule && order.eta ? new Date(order.eta).toLocaleDateString() : '-'}</strong></span>
                      <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>Port: <strong style={{ color: 'var(--text-primary)' }}>{getStandardPort(order.destination_port)}</strong></span>
                    </div>

                    <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', lineHeight: 1.4, padding: '10px', background: 'var(--bg-secondary)', borderRadius: '8px' }}>
                      {order.detail_spec || 'T/F, CC(S-H)+B, 20BAR, B/I, P/C, Q(A)'}
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', alignItems: 'center', marginTop: '4px' }} onClick={e => e.stopPropagation()}>
                      <select
                        aria-label="Type"
                        value={sType}
                        onChange={(e) => handlePendingChange(order.id, 'stockType', e.target.value)}
                        style={{
                          background: typeBgColor, border: `1px solid ${typeBgColor}`, color: typeColor,
                          padding: '6px 10px', borderRadius: '8px', fontSize: '0.85rem', cursor: 'pointer', width: '100%',
                          fontWeight: 600, textAlign: 'center', minWidth: 0
                        }}
                      >
                        {renderStockTypeOptions()}
                      </select>

                      {isConfirmedReserved ? (
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '2px', minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--accent-cyan)', overflowWrap: 'anywhere', textAlign: 'right' }}>
                            {order.reserved_dealer?.name || order.dealer_company?.name || '-'}
                          </div>
                          <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                            {t('menu2.label_expire', '만료')}: {formatExpiryDateMMM(order.reservation_expiry_date)}
                          </div>
                        </div>
                      ) : (
                        <select
                          aria-label="Order"
                          disabled={!canSelectDealer}
                          title={!canSelectDealer ? t('menu2.tooltip_select_status_first', "먼저 '상태'를 '딜러주문'(또는 예약/임대)으로 변경한 후 딜러를 선택해 주세요.") : undefined}
                          value={mobileDealerSelectValue}
                          onChange={(e) => handlePendingChange(order.id, 'dealerId', e.target.value)}
                          style={{
                            background: 'var(--bg-secondary)',
                            border: canSelectDealer ? '1px solid var(--accent-cyan)' : '1px solid var(--border-color)',
                            color: canSelectDealer ? 'var(--text-primary)' : 'var(--text-muted)',
                            padding: '6px 10px', borderRadius: '8px', fontSize: '0.85rem',
                            cursor: canSelectDealer ? 'pointer' : 'not-allowed',
                            opacity: canSelectDealer ? 1 : 0.65,
                            width: '100%', textAlign: 'center', minWidth: 0
                          }}
                        >
                          <option value="" disabled>{t('menu2.convert_to_order', '딜러사 선택')}</option>
                          {selectableDealers.map(d => (
                            <option key={d.id} value={d.id}>{d.name}</option>
                          ))}
                        </select>
                      )}

                      {isConfirmedReserved && (
                        <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', gap: '6px' }}>
                          <button
                            type="button"
                            onClick={() => handleOpenReserveDetail(order)}
                            className="reserve-pill-btn reserve-detail-btn"
                          >
                            {t('menu2.btn_reservation_detail', '예약내역')}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenReserveSaleModal(order)}
                            className="reserve-pill-btn reserve-sold-btn"
                          >
                            {t('menu2.btn_sold_complete', '판매완료')}
                          </button>
                        </div>
                      )}

                      {!isConfirmedReserved && pendingChanges[order.id] && (Object.keys(pendingChanges[order.id]).length > 0) && (
                        <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', gap: '6px', alignItems: 'center' }}>
                          <button
                            type="button"
                            onClick={() => handleConfirmChanges(order.id)}
                            className="btn btn-primary"
                            style={{ padding: '6px 10px', fontSize: '0.85rem', whiteSpace: 'nowrap' }}
                          >
                            {t('menu2.btn_confirm', '확정')}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCancelPendingChanges(order.id)}
                            className="btn btn-outline"
                            style={{ padding: '6px 10px', fontSize: '0.85rem', whiteSpace: 'nowrap' }}
                          >
                            {t('menu2.btn_cancel', '취소')}
                          </button>
                        </div>
                      )}
                    </div>

                    {expandedRows.has(order.id) && (
                      <div style={{ marginTop: '12px', paddingTop: '12px', borderTop: '1px dashed var(--border-color)', display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                        <div style={{ display: 'flex', alignItems: 'center' }}><strong style={{ color: 'var(--text-primary)', width: '90px', flexShrink: 0 }}>{t('menu2.detail_packing', '포장예정')}:</strong> <PackingValueBadge packingInfo={packingInfo} fontSize="inherit" /></div>
                        <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '90px', flexShrink: 0 }}>{t('menu2.detail_so', 'S/O 번호')}:</strong> <span>{order.so_no || '-'}</span></div>
                        <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '90px', flexShrink: 0 }}>{t('menu2.detail_remark', 'Remark')}:</strong> <span>{order.remark || '-'}</span></div>
                        <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '90px', flexShrink: 0 }}>{t('menu2.detail_etd_eta', 'ETD / ETA')}:</strong> <span>{showSchedule ? `${order.etd ? new Date(order.etd).toLocaleDateString() : '-'} / ${order.eta ? new Date(order.eta).toLocaleDateString() : '-'}` : '-'}</span></div>
                        <div style={{ display: 'flex' }}><strong style={{ color: 'var(--text-primary)', width: '90px', flexShrink: 0 }}>{t('menu2.detail_vessel', '선박정보')}:</strong> <span>{order.vessel || '-'}</span></div>
                        {order.stock_type === 'RESERVED' && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                            <div style={{ display: 'flex' }}>
                              <strong style={{ color: 'var(--text-primary)', width: '90px' }}>{t('menu2.detail_reserved_dealer', '예약 딜러')}:</strong>
                              <span style={{ color: 'var(--accent-cyan)', fontWeight: 600 }}>{order.reserved_dealer ? order.reserved_dealer.name : '미지정'}</span>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                              <strong style={{ color: 'var(--text-primary)', width: '90px' }}>{t('menu2.detail_reservation_period', '예약 기간')}:</strong>
                              <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                                {formatReservationPeriod(order.reservation_start_date, order.reservation_expiry_date)}
                              </span>
                            </div>
                          </div>
                        )}
                        {order.stock_type === 'RENTAL' && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                            <div style={{ display: 'flex' }}>
                              <strong style={{ color: 'var(--text-primary)', width: '90px' }}>{t('menu2.detail_rental_dealer', '임대 딜러')}:</strong>
                              <span>({order.dealer_company ? order.dealer_company.name : '미지정'})</span>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                              <strong style={{ color: 'var(--text-primary)', width: '90px' }}>{t('menu2.detail_rental_period', '임대 기간')}:</strong>
                              <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                                {formatRentalPeriod(order.rental_start_date, order.rental_expiry_date)}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenRentalModalForEdit(order);
                                }}
                                className="btn btn-outline"
                                style={{
                                  padding: '2px 8px', fontSize: '11px', borderRadius: '4px',
                                  borderColor: 'var(--wia-blue)', color: 'var(--wia-blue)', cursor: 'pointer',
                                  display: 'inline-flex', alignItems: 'center', gap: '4px'
                                }}
                              >
                                <Edit2 size={11} />
                                {t('menu2.btn_edit_rental_period', '기간수정')}
                              </button>
                            </div>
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
            <table className="data-table inventory-table" style={{ minWidth: '1040px' }}>
              <thead>
                <tr>
                  <th
                    style={{ width: '4%', textAlign: 'left', fontWeight: 'bold', cursor: 'pointer', userSelect: 'none' }}
                    onClick={() => setSortConfig({ key: null, direction: 'asc' })}
                    title="기본 순서로 리셋"
                  >
                    {t('menu2.header_no')}
                  </th>
                  {renderSortHeader('model', t('menu2.header_model'), '9%', 'left')}
                  {renderSortHeader('nc', t('menu2.header_nc'), '4.5%', 'left')}
                  {renderSortHeader('sn', t('menu2.header_sn', 'S/N'), '8%', 'left')}
                  {renderSortHeader('price', t('menu2.header_buying'), '7.5%', 'left')}
                  {renderSortHeader('po', t('menu2.header_po'), '7.5%', 'left')}
                  {renderSortHeader('detail_spec', t('menu2.header_detailspec'), '15.5%', 'left', { paddingRight: '20px' })}
                  {renderSortHeader('progress', t('menu2.header_progress', '진행상황'), '8.5%', 'left', { paddingLeft: '12px' })}
                  {renderSortHeader('eta', 'ETA', '7.5%', 'left')}
                  {renderSortHeader('port', t('menu2.header_port'), '6.5%', 'left')}
                  {renderSortHeader('stock_type', t('menu2.header_status_change'), '8.5%', 'left')}
                  {renderSortHeader('dealer', t('menu2.header_dealer_order'), '13%', 'left')}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={12} style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>{t('common.loading', 'Loading data...')}</td></tr>
                ) : sortedOrders.length === 0 ? (
                  <tr><td colSpan={12} style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>{t('common.no_data', 'No inventory available.')}</td></tr>
                ) : (
                  sortedOrders.map((order, index) => {
                    const sType = pendingChanges[order.id]?.stockType || order.stock_type || 'AVAILABLE';
                    const showSchedule = ['SHIPPING', 'ARRIVED', 'IN_STOCK'].includes(order.current_status);
                    const packingInfo = getPackingHighlight(order.packing_date, order.delivery_request_date, isKo);
                    const { bg: typeBgColor, color: typeColor } = getStockTypeColors(sType);
                    const isConfirmedReserved = order.stock_type === 'RESERVED' && (!pendingChanges[order.id]?.stockType || pendingChanges[order.id]?.stockType === 'RESERVED');

                    return (
                      <React.Fragment key={order.id}>
                        <tr
                          onClick={() => toggleRow(order.id)}
                          style={{ cursor: 'pointer', transition: 'background-color 0.2s' }}
                          onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--bg-secondary)'}
                          onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                        >
                          <td style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '6px', paddingTop: '6px', textAlign: 'left', whiteSpace: 'nowrap' }}>
                            <span style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 500 }}>{index + 1}</span>
                          </td>
                          <td style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '6px', paddingTop: '6px', textAlign: 'left' }}>
                            <div style={{ fontWeight: 600, fontSize: '12px' }}>{order.product_model ? order.product_model.model_name : 'Unknown Model'}</div>
                          </td>
                          <td style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '6px', paddingTop: '6px', textAlign: 'left' }}>
                            <div style={{ fontSize: '12px' }}>{order.nc || 'F0iP'}</div>
                          </td>
                          <td style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '6px', paddingTop: '6px', textAlign: 'left' }}>
                            <div style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--text-secondary)', fontFamily: "'SUITE', sans-serif" }}>{order.serial_number || '-'}</div>
                          </td>
                          <td style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '6px', paddingTop: '6px', textAlign: 'left' }}>
                            <div style={{ fontSize: '12px' }}>{order.price ? (!isNaN(order.price) ? Number(order.price).toLocaleString() : order.price) : '-'}</div>
                          </td>
                          <td style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '6px', paddingTop: '6px', textAlign: 'left' }}>
                            <div style={{ fontWeight: 700, color: 'var(--accent-cyan)', fontSize: '11px' }}>{order.reference_no}</div>
                          </td>
                          <td style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '6px', paddingTop: '6px', textAlign: 'left', paddingRight: '20px' }}>
                            <div className="detail-spec-cell" style={{ fontSize: '11px' }}>{renderWrappableSpec(order.detail_spec)}</div>
                          </td>
                          <td style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '6px', paddingTop: '6px', textAlign: 'left', paddingLeft: '12px', whiteSpace: 'nowrap' }}>
                            <div style={{ fontSize: '11px', fontWeight: 700, color: 'rgb(255, 87, 51)', textAlign: 'left' }}>
                              {getOrderProgressLabel(order.current_status)}
                            </div>
                          </td>
                          <td style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '6px', paddingTop: '6px', textAlign: 'left', whiteSpace: 'nowrap' }}>
                            <div style={{ fontSize: '11px', fontWeight: showSchedule && order.eta ? 700 : 400 }}>
                              {showSchedule && order.eta ? new Date(order.eta).toLocaleDateString() : '-'}
                            </div>
                          </td>
                          <td style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '6px', paddingTop: '6px', textAlign: 'left' }}>
                            <div style={{ fontSize: '11px' }}>{getStandardPort(order.destination_port)}</div>
                          </td>
                          <td onClick={e => e.stopPropagation()} style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '6px', paddingTop: '6px', textAlign: 'left' }}>
                            <select
                              value={sType}
                              onChange={(e) => handlePendingChange(order.id, 'stockType', e.target.value)}
                              style={{
                                background: typeBgColor, border: `1px solid ${typeBgColor}`, color: typeColor,
                                padding: '4px 6px', borderRadius: '6px', fontSize: '10px', cursor: 'pointer', width: '100%', maxWidth: '90px',
                                fontWeight: 600, textAlign: 'center'
                              }}
                            >
                              {renderStockTypeOptions()}
                            </select>
                          </td>
                          <td onClick={e => e.stopPropagation()} style={{ borderBottom: expandedRows.has(order.id) ? 'none' : '1px solid var(--border-color)', paddingBottom: '6px', paddingTop: '6px', textAlign: 'left' }}>
                            {isConfirmedReserved ? (
                              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '2px', lineHeight: 1.3 }}>
                                <div style={{ fontWeight: 700, fontSize: '11.5px', color: 'var(--accent-cyan)', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {order.reserved_dealer?.name || order.dealer_company?.name || '-'}
                                </div>
                                <div style={{ fontSize: '10.5px', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                                  {t('menu2.label_expire', '만료')}: {formatExpiryDateMMM(order.reservation_expiry_date)}
                                </div>
                                <div style={{ display: 'flex', gap: '4px', justifyContent: 'flex-start', flexWrap: 'wrap', marginTop: '3px' }}>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenReserveDetail(order)}
                                    className="reserve-pill-btn reserve-detail-btn"
                                  >
                                    {t('menu2.btn_reservation_detail', '예약내역')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenReserveSaleModal(order)}
                                    className="reserve-pill-btn reserve-sold-btn"
                                  >
                                    {t('menu2.btn_sold_complete', '판매완료')}
                                  </button>
                                </div>
                              </div>
                            ) : (
                              (() => {
                                const { canSelectDealer, selectableDealers, selectValue: desktopDealerSelectValue } = getDealerSelectConfig(order, sType);

                                return (
                                  <div style={{ display: 'flex', gap: '4px', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-start' }}>
                                    <select
                                      disabled={!canSelectDealer}
                                      title={!canSelectDealer ? t('menu2.tooltip_select_status_first', "먼저 '상태'를 '딜러주문'(또는 예약/임대)으로 변경한 후 딜러를 선택해 주세요.") : undefined}
                                      value={desktopDealerSelectValue}
                                      onChange={(e) => handlePendingChange(order.id, 'dealerId', e.target.value)}
                                      style={{
                                        background: 'var(--bg-secondary)',
                                        border: canSelectDealer ? '1px solid var(--accent-cyan)' : '1px solid var(--border-color)',
                                        color: canSelectDealer ? 'var(--text-primary)' : 'var(--text-muted)',
                                        padding: '4px 6px', borderRadius: '6px', fontSize: '11px',
                                        cursor: canSelectDealer ? 'pointer' : 'not-allowed',
                                        opacity: canSelectDealer ? 1 : 0.65,
                                        flex: '1 1 76px', minWidth: 0, maxWidth: '100%', textAlign: 'left'
                                      }}
                                    >
                                      <option value="" disabled>{t('menu2.convert_to_order', '딜러선택')}</option>
                                      {selectableDealers.map(d => (
                                        <option key={d.id} value={d.id}>{d.name}</option>
                                      ))}
                                    </select>
                                    {pendingChanges[order.id] && (Object.keys(pendingChanges[order.id]).length > 0) && (
                                      <div style={{ display: 'flex', gap: '4px', alignItems: 'center', flexShrink: 0 }}>
                                        <button
                                          type="button"
                                          onClick={() => handleConfirmChanges(order.id)}
                                          className="btn btn-primary"
                                          style={{ padding: '4px 8px', fontSize: '11px', whiteSpace: 'nowrap' }}
                                        >
                                          {t('menu2.btn_confirm', '확정')}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleCancelPendingChanges(order.id)}
                                          className="btn btn-outline"
                                          style={{ padding: '4px 8px', fontSize: '11px', whiteSpace: 'nowrap' }}
                                        >
                                          {t('menu2.btn_cancel', '취소')}
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                );
                              })()
                            )}
                          </td>
                        </tr>
                        {expandedRows.has(order.id) && (
                          <tr>
                            <td colSpan={12} style={{ backgroundColor: 'var(--bg-card)', paddingTop: '12px', borderTop: '1px dashed var(--border-color)', paddingBottom: '16px', borderBottom: '1px solid var(--border-color)' }}>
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
                                  <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '100px' }}>{t('menu2.detail_etd_eta', 'ETD / ETA')}:</span> {showSchedule ? `${order.etd ? new Date(order.etd).toLocaleDateString() : '-'} / ${order.eta ? new Date(order.eta).toLocaleDateString() : '-'}` : '-'}</div>
                                  <div><span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'inline-block', width: '100px' }}>{t('menu2.detail_vessel', '선박정보')}:</span> {order.vessel || '-'}</div>
                                </div>
                                
                                <div style={{
                                  fontSize: '12px',
                                  color: 'var(--text-secondary)',
                                  lineHeight: '1.8',
                                  textAlign: 'left',
                                  paddingLeft: '16px',
                                }}>
                                  {order.stock_type === 'RESERVED' && (
                                    <>
                                      <div>
                                        <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{t('menu2.detail_reserved_dealer', '예약 딜러')}: </span>
                                        <span style={{ color: 'var(--accent-cyan)', fontWeight: 600 }}>{order.reserved_dealer ? order.reserved_dealer.name : '미지정'}</span>
                                      </div>
                                      <div style={{ marginTop: '6px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                        <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{t('menu2.detail_reservation_period', '예약 기간')}: </span>
                                        <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                                          {formatReservationPeriod(order.reservation_start_date, order.reservation_expiry_date)}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleOpenReserveDetail(order);
                                          }}
                                          className="btn btn-outline"
                                          style={{
                                            padding: '2px 8px',
                                            fontSize: '11px',
                                            borderRadius: '4px',
                                            borderColor: 'var(--wia-blue)',
                                            color: 'var(--wia-blue)',
                                            cursor: 'pointer',
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: '4px'
                                          }}
                                        >
                                          <FileText size={11} />
                                          {t('menu2.btn_reservation_detail', '예약내역')}
                                        </button>
                                      </div>
                                    </>
                                  )}
                                  {order.stock_type === 'RENTAL' && (
                                    <>
                                      <div>
                                        <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{t('menu2.detail_rental_dealer', '임대 딜러')}: </span> ({order.dealer_company ? order.dealer_company.name : '미지정'})
                                      </div>
                                      <div style={{ marginTop: '6px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                        <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{t('menu2.detail_rental_period', '임대 기간')}: </span>
                                        <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                                          {formatRentalPeriod(order.rental_start_date, order.rental_expiry_date)}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleOpenRentalModalForEdit(order);
                                          }}
                                          className="btn btn-outline"
                                          style={{
                                            padding: '2px 8px',
                                            fontSize: '11px',
                                            borderRadius: '4px',
                                            borderColor: 'var(--wia-blue)',
                                            color: 'var(--wia-blue)',
                                            cursor: 'pointer',
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: '4px'
                                          }}
                                        >
                                          <Edit2 size={11} />
                                          {t('menu2.btn_edit_rental_period', '기간수정')}
                                        </button>
                                      </div>
                                    </>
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

      {/* 1. 예약 기간 설정 팝업 모달 (임대 기간 설정 팝업과 동일한 디자인 구성) */}
      {reserveModalOpen && reserveOrder && (
        <div
          style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            width: '100%', height: '100%',
            backgroundColor: 'rgba(0, 0, 0, 0.65)',
            backdropFilter: 'blur(5px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            zIndex: 9999, padding: isMobileView ? 0 : '20px',
            overflow: 'hidden',
            touchAction: 'none'
          }}
          onClick={() => setReserveModalOpen(false)}
        >
          <div
            className="clean-card no-hover-bg"
            style={{
              width: isMobileView ? '100%' : '100%',
              maxWidth: isMobileView ? '100%' : '520px',
              height: isMobileView ? '100%' : 'auto',
              maxHeight: isMobileView ? '100%' : '90vh',
              backgroundColor: 'var(--bg-card, #ffffff)',
              border: isMobileView ? 'none' : '1px solid var(--border-color)',
              borderRadius: isMobileView ? 0 : '16px',
              boxShadow: isMobileView ? 'none' : '0 20px 40px rgba(0, 0, 0, 0.45)',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              padding: '0 !important',
              margin: 0,
              boxSizing: 'border-box',
              transition: 'none',
              animation: 'modalFadeIn 0.2s ease-out'
            }}
            onClick={e => e.stopPropagation()}
          >
            {/* 모달 헤더 */}
            <div style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'center',
              padding: isMobileView ? '14px 16px' : '18px 24px',
              borderBottom: '1px solid var(--border-color)',
              background: 'linear-gradient(to right, rgba(0, 51, 153, 0.12), transparent)',
              flexShrink: 0
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{
                  width: '36px', height: '36px', borderRadius: '10px',
                  backgroundColor: 'rgba(234, 179, 8, 0.15)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  color: 'var(--status-production, #eab308)'
                }}>
                  <Calendar size={20} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {isReserveEditMode
                      ? t('menu2.modal_reserve_edit_title', '예약 기간 수정')
                      : t('menu2.modal_reserve_title', '예약 기간 설정')}
                  </h3>
                  <p style={{ margin: '2px 0 0 0', fontSize: '0.85rem', fontWeight: 800, color: 'var(--text-secondary)', fontFamily: "'SUITE', sans-serif" }}>
                    {reserveOrder.product_model?.model_name || '-'} &nbsp;&nbsp;/&nbsp;&nbsp; {reserveOrder.serial_number || '-'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReserveModalOpen(false)}
                style={{
                  background: 'transparent', border: 'none', color: 'var(--text-muted)',
                  cursor: 'pointer', padding: '6px', borderRadius: '8px', display: 'flex'
                }}
              >
                <X size={20} />
              </button>
            </div>

            {/* 모달 바디 */}
            <div style={{
              width: '100%',
              maxWidth: '100%',
              boxSizing: 'border-box',
              padding: isMobileView ? '16px 12px' : '24px',
              display: 'flex', flexDirection: 'column',
              gap: isMobileView ? '14px' : '18px',
              flex: 1,
              overflowY: 'auto',
              overflowX: 'hidden',
              overscrollBehavior: 'contain',
              touchAction: 'pan-y',
              WebkitOverflowScrolling: 'touch'
            }}>
              {/* 공지 내용 텍스트 박스 */}
              <div style={{
                width: '100%',
                boxSizing: 'border-box',
                backgroundColor: 'rgba(59, 130, 246, 0.08)',
                border: '1px solid rgba(59, 130, 246, 0.25)',
                borderRadius: '10px',
                padding: '14px 16px',
                display: 'flex', gap: '12px', alignItems: 'flex-start'
              }}>
                <AlertCircle size={20} color="var(--wia-blue, #2563eb)" style={{ flexShrink: 0, marginTop: '2px' }} />
                <div style={{ fontSize: '0.85rem', color: 'var(--text-primary)', lineHeight: 1.5, minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 700, marginBottom: '2px', color: 'var(--wia-blue, #2563eb)' }}>
                    {t('menu2.modal_reserve_notice_title', '[공지] 예약 기간을 입력해 주시기 바랍니다.')}
                  </div>
                  <div style={{ color: 'var(--text-secondary)', fontSize: '0.82rem' }}>
                    {t('menu2.modal_reserve_notice_desc', "달력 기능을 사용하여 예약 시작일과 종료일(만료일)을 지정하신 후, 하단의 '예약기간 확정' 버튼을 클릭하여 일정을 저장해 주세요.")}
                  </div>
                </div>
              </div>

              {/* 장비 & 딜러 정보 카드 */}
              <div style={{
                width: '100%',
                boxSizing: 'border-box',
                overflow: 'hidden',
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                borderRadius: '10px',
                padding: '12px 14px',
                display: 'grid', gridTemplateColumns: isMobileView ? 'repeat(3, minmax(0, 1fr))' : 'repeat(3, 1fr)', gap: isMobileView ? '6px' : '10px',
                fontSize: '0.85rem', alignItems: 'center'
              }}>
                <div style={{ minWidth: 0, overflow: 'hidden' }}>
                  <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.75rem', marginBottom: '2px', whiteSpace: 'nowrap' }}>{t('menu2.modal_label_model', '모델')}</span>
                  <strong style={{ color: 'var(--text-primary)', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {reserveOrder.product_model?.model_name || '-'}
                  </strong>
                </div>
                <div style={{ minWidth: 0, overflow: 'hidden' }}>
                  <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.75rem', marginBottom: '2px', whiteSpace: 'nowrap' }}>{t('menu2.modal_label_po', '발주번호')}</span>
                  <strong style={{ color: 'var(--accent-cyan)', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {reserveOrder.reference_no || '-'}
                  </strong>
                </div>
                <div style={{ minWidth: 0, overflow: 'hidden' }}>
                  <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.75rem', marginBottom: '2px', whiteSpace: 'nowrap' }}>{t('menu2.modal_label_reserved_dealer', '예약 딜러')}</span>
                  <select
                    value={reserveDealerId}
                    onChange={e => setReserveDealerId(e.target.value)}
                    style={{
                      width: '100%',
                      maxWidth: '100%',
                      boxSizing: 'border-box',
                      background: 'transparent',
                      border: 'none',
                      padding: 0,
                      fontWeight: 700,
                      fontSize: '0.86rem',
                      color: 'var(--status-production, #CDAA7D)',
                      cursor: 'pointer',
                      outline: 'none',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap'
                    }}
                    title={t('menu2.modal_dealer_tooltip', '예약 딜러사 변경 가능')}
                  >
                    {dealers.map(d => (
                      <option key={d.id} value={d.id} style={{ color: 'var(--text-primary)', background: 'var(--bg-card)' }}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* 날짜 선택 달력 입력란 */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', width: '100%', boxSizing: 'border-box' }}>
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                  gap: isMobileView ? '8px' : '14px',
                  width: '100%',
                  boxSizing: 'border-box'
                }}>
                  <div style={{ minWidth: 0, overflow: 'hidden', boxSizing: 'border-box' }}>
                    <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontFamily: "'SUITE', sans-serif" }}>
                      {t('menu2.modal_reserve_start_date', '예약 시작일')}
                    </label>
                    <input
                      type="date"
                      value={reserveStartDate}
                      onChange={e => setReserveStartDate(e.target.value)}
                      style={{
                        width: '100%',
                        maxWidth: '100%',
                        minWidth: 0,
                        background: 'var(--bg-input)',
                        border: '1px solid var(--border-color)',
                        color: 'var(--text-primary)',
                        padding: isMobileView ? '8px 6px' : '10px 12px',
                        borderRadius: '8px',
                        fontSize: isMobileView ? '0.82rem' : '0.9rem',
                        fontFamily: "'SUITE', sans-serif",
                        fontWeight: 600,
                        cursor: 'pointer',
                        boxSizing: 'border-box'
                      }}
                    />
                  </div>

                  <div style={{ minWidth: 0, overflow: 'hidden', boxSizing: 'border-box' }}>
                    <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontFamily: "'SUITE', sans-serif" }}>
                      {t('menu2.modal_reserve_end_date', '예약 종료일 (만료일)')}
                    </label>
                    <input
                      type="date"
                      value={reserveEndDate}
                      onChange={e => setReserveEndDate(e.target.value)}
                      style={{
                        width: '100%',
                        maxWidth: '100%',
                        minWidth: 0,
                        background: 'var(--bg-input)',
                        border: '1px solid var(--border-color)',
                        color: 'var(--text-primary)',
                        padding: isMobileView ? '8px 6px' : '10px 12px',
                        borderRadius: '8px',
                        fontSize: isMobileView ? '0.82rem' : '0.9rem',
                        fontFamily: "'SUITE', sans-serif",
                        fontWeight: 600,
                        cursor: 'pointer',
                        boxSizing: 'border-box'
                      }}
                    />
                  </div>
                </div>

                {/* 빠른 기간 설정 프리셋 버튼 (+1주, +2주) */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginTop: '2px' }}>
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginRight: '4px' }}>{t('menu2.modal_quick_select', '빠른 기간 선택:')}</span>
                  {[
                    { label: t('menu2.modal_plus_1week', '+1주'), days: 7 },
                    { label: t('menu2.modal_plus_2weeks', '+2주'), days: 14 }
                  ].map(p => (
                    <button
                      key={p.days}
                      type="button"
                      onClick={() => handleQuickReserveDays(p.days)}
                      style={{
                        background: 'var(--bg-secondary)',
                        border: '1px solid var(--border-color)',
                        color: 'var(--text-secondary)',
                        padding: '4px 10px',
                        borderRadius: '6px',
                        fontSize: '0.78rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                        transition: 'all 0.15s'
                      }}
                      onMouseEnter={e => { e.currentTarget.style.borderColor = 'var(--wia-blue)'; e.currentTarget.style.color = 'var(--wia-blue)'; }}
                      onMouseLeave={e => { e.currentTarget.style.borderColor = 'var(--border-color)'; e.currentTarget.style.color = 'var(--text-secondary)'; }}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* 모달 푸터 버튼 */}
            <div style={{
              padding: isMobileView ? '12px 14px' : '16px 24px',
              borderTop: '1px solid var(--border-color)',
              display: 'flex', justifyContent: isMobileView ? 'stretch' : 'flex-end',
              gap: isMobileView ? '8px' : '10px',
              backgroundColor: 'var(--bg-card)',
              flexShrink: 0
            }}>
              <button
                type="button"
                onClick={() => setReserveModalOpen(false)}
                style={{
                  flex: isMobileView ? 1 : 'none',
                  padding: isMobileView ? '11px 14px' : '9px 18px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-color)',
                  background: 'transparent',
                  color: 'var(--text-secondary)',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  textAlign: 'center',
                  justifyContent: 'center'
                }}
              >
                {t('menu2.modal_btn_cancel', '취소')}
              </button>
              <button
                type="button"
                onClick={handleSaveReservePeriod}
                disabled={savingReserve}
                className="btn btn-primary"
                style={{
                  flex: isMobileView ? 1.5 : 'none',
                  padding: isMobileView ? '11px 14px' : '9px 20px',
                  fontSize: '0.88rem',
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  cursor: savingReserve ? 'not-allowed' : 'pointer',
                  whiteSpace: 'nowrap'
                }}
              >
                <CheckCircle2 size={16} />
                {savingReserve ? t('menu2.modal_btn_saving', '저장 중...') : t('menu2.btn_confirm_reservation_period', '예약기간 확정')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. 예약 상세 내역(예약내역 버튼) 팝업 모달 (예약취소 및 기간수정 지원) */}
      {reserveDetailModalOpen && reserveDetailOrder && (
        <div
          style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            width: '100%', height: '100%',
            backgroundColor: 'rgba(0, 0, 0, 0.65)',
            backdropFilter: 'blur(5px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            zIndex: 9999, padding: isMobileView ? 0 : '20px',
            overflow: 'hidden',
            touchAction: 'none'
          }}
          onClick={() => setReserveDetailModalOpen(false)}
        >
          <div
            className="clean-card no-hover-bg"
            style={{
              width: isMobileView ? '100%' : '100%',
              maxWidth: isMobileView ? '100%' : '540px',
              height: isMobileView ? '100%' : 'auto',
              maxHeight: isMobileView ? '100%' : '90vh',
              backgroundColor: 'var(--bg-card, #ffffff)',
              border: isMobileView ? 'none' : '1px solid var(--border-color)',
              borderRadius: isMobileView ? 0 : '16px',
              boxShadow: isMobileView ? 'none' : '0 20px 40px rgba(0, 0, 0, 0.45)',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              padding: '0 !important',
              margin: 0,
              boxSizing: 'border-box',
              transition: 'none',
              animation: 'modalFadeIn 0.2s ease-out'
            }}
            onClick={e => e.stopPropagation()}
          >
            {/* 헤더 */}
            <div style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'center',
              padding: isMobileView ? '14px 16px' : '18px 24px',
              borderBottom: '1px solid var(--border-color)',
              background: 'linear-gradient(to right, rgba(124, 58, 237, 0.12), transparent)',
              flexShrink: 0
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{
                  width: '36px', height: '36px', borderRadius: '10px',
                  backgroundColor: 'rgba(124, 58, 237, 0.14)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  color: '#7c3aed'
                }}>
                  <FileText size={20} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {t('menu2.modal_reserve_detail_title', '예약 상세 내역')}
                  </h3>
                  <p style={{ margin: '2px 0 0 0', fontSize: '0.85rem', fontWeight: 800, color: 'var(--text-secondary)', fontFamily: "'SUITE', sans-serif" }}>
                    {reserveDetailOrder.product_model?.model_name || '-'} &nbsp;&nbsp;/&nbsp;&nbsp; {reserveDetailOrder.serial_number || '-'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReserveDetailModalOpen(false)}
                style={{
                  background: 'transparent', border: 'none', color: 'var(--text-muted)',
                  cursor: 'pointer', padding: '6px', borderRadius: '8px', display: 'flex'
                }}
              >
                <X size={20} />
              </button>
            </div>

            {/* 바디 */}
            <div style={{
              width: '100%',
              maxWidth: '100%',
              boxSizing: 'border-box',
              padding: isMobileView ? '12px 10px' : '24px',
              display: 'flex', flexDirection: 'column',
              gap: isMobileView ? '12px' : '16px',
              flex: 1,
              overflowY: 'auto',
              overflowX: 'hidden',
              overscrollBehavior: 'contain',
              touchAction: 'pan-y',
              WebkitOverflowScrolling: 'touch'
            }}>
              {/* 예약 요약 카드 */}
              <div style={{
                background: 'rgba(45, 99, 255, 0.05)',
                border: '1px solid rgba(45, 99, 255, 0.2)',
                borderRadius: '12px',
                padding: isMobileView ? '12px 12px' : '16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <div>
                    <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', display: 'block', marginBottom: '2px' }}>{t('menu2.modal_reserved_dealer_company', '예약 딜러사')}</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: isMobileView ? '1.02rem' : '1.08rem', color: 'var(--accent-cyan)' }}>
                        {reserveDetailOrder.reserved_dealer?.name || reserveDetailOrder.dealer_company?.name || '-'}
                      </strong>
                      {reserveDetailOrder.reserved_dealer?.country && (
                        <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', background: 'var(--bg-card)', padding: '2px 8px', borderRadius: '999px', border: '1px solid var(--border-color)' }}>
                          {reserveDetailOrder.reserved_dealer.country}
                        </span>
                      )}
                    </div>
                  </div>
                  {(() => {
                    const rem = getRemainingDaysLabel(reserveDetailOrder.reservation_expiry_date);
                    if (!rem) return null;
                    return (
                      <span style={{
                        display: 'inline-flex', alignItems: 'center', gap: '5px',
                        padding: '4px 10px', borderRadius: '999px', fontSize: '0.76rem', fontWeight: 700,
                        backgroundColor: rem.urgent ? 'rgba(230, 0, 18, 0.1)' : 'rgba(124, 58, 237, 0.12)',
                        color: rem.urgent ? 'var(--wia-red)' : '#7c3aed'
                      }}>
                        <Clock size={13} />
                        {rem.text}
                      </span>
                    );
                  })()}
                </div>

                <div style={{
                  display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: isMobileView ? '8px' : '12px',
                  paddingTop: '12px', borderTop: '1px dashed rgba(45, 99, 255, 0.2)', width: '100%', boxSizing: 'border-box'
                }}>
                  <div>
                    <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', display: 'block', marginBottom: '2px' }}>{t('menu2.modal_reserve_start_date', '예약 시작일')}</span>
                    <div style={{ fontSize: isMobileView ? '0.86rem' : '0.92rem', fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>
                      {formatExpiryDateMMM(reserveDetailOrder.reservation_start_date)}
                    </div>
                    {reserveDetailOrder.reservation_start_date && (
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '2px', whiteSpace: 'nowrap' }}>
                        {formatDateToYYYYMMDD(reserveDetailOrder.reservation_start_date)}
                      </div>
                    )}
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px' }}>
                      <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', display: 'block', marginBottom: '2px' }}>{t('menu2.modal_reserve_expiry_date', '예약 만료일')}</span>
                      <button
                        type="button"
                        onClick={() => handleOpenReserveModalForEdit(reserveDetailOrder)}
                        style={{
                          background: 'transparent', border: 'none', color: 'var(--wia-blue)',
                          fontSize: '0.74rem', fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '2px', padding: 0
                        }}
                      >
                        <Edit2 size={11} />
                        {t('menu2.btn_edit_reservation_period', '기간수정')}
                      </button>
                    </div>
                    <div style={{ fontSize: isMobileView ? '0.86rem' : '0.92rem', fontWeight: 700, color: 'var(--wia-red)', whiteSpace: 'nowrap' }}>
                      {formatExpiryDateMMM(reserveDetailOrder.reservation_expiry_date)}
                    </div>
                    {reserveDetailOrder.reservation_expiry_date && (
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '2px', whiteSpace: 'nowrap' }}>
                        {formatDateToYYYYMMDD(reserveDetailOrder.reservation_expiry_date)}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* 장비 상세 스펙 카드 */}
              <div style={{
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                borderRadius: '12px',
                padding: isMobileView ? '12px 12px' : '16px',
                display: 'flex', flexDirection: 'column',
                gap: isMobileView ? '8px' : '10px',
                fontSize: '0.84rem',
                width: '100%',
                boxSizing: 'border-box',
                overflow: 'hidden'
              }}>
                <div style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--text-primary)', marginBottom: '2px' }}>
                  {t('menu2.modal_reserve_equip_info', '예약 장비 상세 정보')}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: isMobileView ? '8px' : '10px', width: '100%', boxSizing: 'border-box' }}>
                  <div>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.74rem', display: 'block' }}>{t('menu2.modal_label_model_nc', '모델 / NC')}</span>
                    <strong style={{ color: 'var(--text-primary)', fontSize: isMobileView ? '0.82rem' : '0.85rem', wordBreak: 'break-word' }}>
                      {reserveDetailOrder.product_model?.model_name || '-'} / {reserveDetailOrder.nc || 'F0iP'}
                    </strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.74rem', display: 'block' }}>{t('menu2.modal_label_po_num', '발주번호 (P/O)')}</span>
                    <strong style={{ color: 'var(--accent-cyan)', fontSize: isMobileView ? '0.82rem' : '0.85rem' }}>{reserveDetailOrder.reference_no || '-'}</strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.74rem', display: 'block' }}>{t('menu2.modal_label_sn', '시리얼 번호 (S/N)')}</span>
                    <strong style={{ color: 'var(--text-primary)', fontSize: isMobileView ? '0.82rem' : '0.85rem' }}>{reserveDetailOrder.serial_number || '-'}</strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.74rem', display: 'block' }}>{t('menu2.modal_label_price', '구매가 (€)')}</span>
                    <strong style={{ color: 'var(--text-primary)', fontSize: isMobileView ? '0.82rem' : '0.85rem' }}>
                      {reserveDetailOrder.price ? (!isNaN(reserveDetailOrder.price) ? Number(reserveDetailOrder.price).toLocaleString() : reserveDetailOrder.price) : '-'}
                    </strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.74rem', display: 'block' }}>{t('menu2.modal_label_status', '진행 상태')}</span>
                    <strong style={{ color: 'var(--text-primary)', fontSize: isMobileView ? '0.82rem' : '0.85rem' }}>
                      {reserveDetailOrder.current_status ? t(`stepbar.${reserveDetailOrder.current_status.toLowerCase()}`, reserveDetailOrder.current_status) : '-'}
                    </strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.74rem', display: 'block' }}>{t('menu2.modal_label_dest_eta', '도착지 / ETA')}</span>
                    <strong style={{ color: 'var(--text-primary)', fontSize: isMobileView ? '0.82rem' : '0.85rem' }}>
                      {getStandardPort(reserveDetailOrder.destination_port)} / {reserveDetailOrder.eta ? new Date(reserveDetailOrder.eta).toLocaleDateString() : '-'}
                    </strong>
                  </div>
                </div>
                <div style={{ paddingTop: '8px', borderTop: '1px solid var(--border-color)' }}>
                  <span style={{ color: 'var(--text-muted)', fontSize: '0.74rem', display: 'block', marginBottom: '2px' }}>{t('menu2.modal_label_detail_spec', '옵션 상세 (Spec)')}</span>
                  <div style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', lineHeight: 1.45 }}>
                    {reserveDetailOrder.detail_spec || 'T/F, CC(S-H)+B, 20BAR, B/I, P/C, Q(A)'}
                  </div>
                </div>
              </div>
            </div>

            {/* 푸터: [예약취소], [판매완료], [닫기] 3개 버튼 나란히 배치 */}
            <div style={{
              padding: isMobileView ? '12px 10px' : '16px 24px',
              borderTop: '1px solid var(--border-color)',
              display: 'flex', alignItems: 'center',
              gap: isMobileView ? '6px' : '10px',
              backgroundColor: 'var(--bg-card)',
              flexShrink: 0
            }}>
              <button
                type="button"
                onClick={() => handleCancelReservation(reserveDetailOrder)}
                disabled={cancellingReserve}
                style={{
                  flex: isMobileView ? 1 : 'none',
                  padding: isMobileView ? '10px 4px' : '9px 16px',
                  borderRadius: '8px',
                  border: '1px solid var(--wia-red)',
                  background: 'rgba(230, 0, 18, 0.04)',
                  color: 'var(--wia-red)',
                  fontSize: isMobileView ? '0.8rem' : '0.85rem',
                  fontWeight: 600,
                  cursor: cancellingReserve ? 'not-allowed' : 'pointer',
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '4px',
                  whiteSpace: 'nowrap',
                  transition: 'all 0.15s'
                }}
              >
                <Trash2 size={isMobileView ? 14 : 15} />
                {cancellingReserve ? t('menu2.modal_btn_cancelling', '취소 중..') : t('menu2.btn_cancel_reservation', '예약취소')}
              </button>

              <div style={{
                display: 'flex',
                gap: isMobileView ? '6px' : '8px',
                flex: isMobileView ? 2 : 'none',
                alignItems: 'center'
              }}>
                <button
                  type="button"
                  onClick={() => handleOpenReserveSaleModal(reserveDetailOrder)}
                  style={{
                    flex: isMobileView ? 1.1 : 'none',
                    padding: isMobileView ? '10px 4px' : '9px 16px',
                    borderRadius: '8px',
                    border: '1px solid var(--status-stock)',
                    background: 'hsla(142, 76%, 46%, 0.1)',
                    color: 'var(--status-stock)',
                    fontSize: isMobileView ? '0.8rem' : '0.85rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '4px',
                    whiteSpace: 'nowrap'
                  }}
                >
                  <CheckCircle2 size={isMobileView ? 14 : 15} />
                  {t('menu2.btn_sold_complete', '판매완료')}
                </button>
                <button
                  type="button"
                  onClick={() => setReserveDetailModalOpen(false)}
                  style={{
                    flex: isMobileView ? 0.9 : 'none',
                    padding: isMobileView ? '10px 4px' : '9px 18px',
                    borderRadius: '8px',
                    border: '1px solid var(--border-color)',
                    background: 'transparent',
                    color: 'var(--text-secondary)',
                    fontSize: isMobileView ? '0.8rem' : '0.85rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    whiteSpace: 'nowrap'
                  }}
                >
                  {t('menu2.modal_btn_close', '닫기')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3. 예약 장비 판매완료 확정(딜러발주 전환) 팝업 모달 */}
      {reserveSaleModalOpen && reserveSaleOrder && (
        <div
          style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            width: '100%', height: '100%',
            backgroundColor: 'rgba(0, 0, 0, 0.65)',
            backdropFilter: 'blur(5px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            zIndex: 9999, padding: isMobileView ? 0 : '20px',
            overflow: 'hidden',
            touchAction: 'none'
          }}
          onClick={() => setReserveSaleModalOpen(false)}
        >
          <div
            className="clean-card no-hover-bg"
            style={{
              width: isMobileView ? '100%' : '100%',
              maxWidth: isMobileView ? '100%' : '480px',
              height: isMobileView ? '100%' : 'auto',
              maxHeight: isMobileView ? '100%' : '90vh',
              backgroundColor: 'var(--bg-card, #ffffff)',
              border: isMobileView ? 'none' : '1px solid var(--border-color)',
              borderRadius: isMobileView ? 0 : '16px',
              boxShadow: isMobileView ? 'none' : '0 20px 40px rgba(0, 0, 0, 0.45)',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              padding: '0 !important',
              margin: 0,
              boxSizing: 'border-box',
              transition: 'none',
              animation: 'modalFadeIn 0.2s ease-out'
            }}
            onClick={e => e.stopPropagation()}
          >
            <div style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'center',
              padding: isMobileView ? '14px 16px' : '18px 24px',
              borderBottom: '1px solid var(--border-color)',
              background: 'linear-gradient(to right, rgba(22, 196, 127, 0.14), transparent)',
              flexShrink: 0
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{
                  width: '36px', height: '36px', borderRadius: '10px',
                  backgroundColor: 'rgba(22, 196, 127, 0.15)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  color: 'var(--status-stock)'
                }}>
                  <ShoppingBag size={20} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {t('menu2.modal_reserve_sold_title', '예약 장비 판매완료 확정')}
                  </h3>
                  <p style={{ margin: '2px 0 0 0', fontSize: '0.85rem', fontWeight: 800, color: 'var(--text-secondary)', fontFamily: "'SUITE', sans-serif" }}>
                    {reserveSaleOrder.product_model?.model_name || '-'} &nbsp;&nbsp;/&nbsp;&nbsp; {reserveSaleOrder.serial_number || '-'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReserveSaleModalOpen(false)}
                style={{
                  background: 'transparent', border: 'none', color: 'var(--text-muted)',
                  cursor: 'pointer', padding: '6px', borderRadius: '8px', display: 'flex'
                }}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{
              width: '100%',
              maxWidth: '100%',
              boxSizing: 'border-box',
              padding: isMobileView ? '16px 12px' : '24px',
              display: 'flex', flexDirection: 'column',
              gap: isMobileView ? '14px' : '16px',
              flex: 1,
              overflowY: 'auto',
              overflowX: 'hidden',
              overscrollBehavior: 'contain',
              touchAction: 'pan-y',
              WebkitOverflowScrolling: 'touch'
            }}>
              <div style={{
                backgroundColor: 'rgba(22, 196, 127, 0.08)',
                border: '1px solid rgba(22, 196, 127, 0.28)',
                borderRadius: '10px',
                padding: '12px 14px',
                fontSize: '0.83rem',
                color: 'var(--text-secondary)',
                lineHeight: 1.5
              }}>
                {t('menu2.modal_reserve_sold_notice', "최종 구매 딜러사를 확인하신 후 '판매완료 확정'을 누르시면, 해당 장비는 선택된 딜러사의 확정 발주(주문/배송현황 및 창고 출고 흐름)로 즉시 귀속 전환됩니다.")}
              </div>

              <div style={{
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                borderRadius: '10px',
                padding: '12px 16px',
                display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px',
                fontSize: '0.84rem'
              }}>
                <div>
                  <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.74rem' }}>{t('menu2.modal_label_model', '모델')}</span>
                  <strong style={{ color: 'var(--text-primary)' }}>{reserveSaleOrder.product_model?.model_name || '-'}</strong>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.74rem' }}>{t('menu2.modal_label_po', '발주번호')}</span>
                  <strong style={{ color: 'var(--accent-cyan)' }}>{reserveSaleOrder.reference_no || '-'}</strong>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.74rem' }}>{t('menu2.modal_label_reserved_dealer', '예약 딜러')}</span>
                  <strong style={{ color: 'var(--text-primary)' }}>{reserveSaleOrder.reserved_dealer?.name || '-'}</strong>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.84rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px' }}>
                  {t('menu2.modal_sold_buyer_dealer_label', '최종 구매 딜러사 확인')}
                </label>
                <select
                  value={saleBuyerDealerId}
                  onChange={e => setSaleBuyerDealerId(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    background: 'var(--bg-input)',
                    color: 'var(--text-primary)',
                    border: '1px solid var(--border-color)',
                    fontSize: '0.9rem',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  <option value="">{t('menu2.modal_sold_buyer_dealer_select', '-- 실 구매 딜러사 선택 --')}</option>
                  {dealers.filter(d => d.name.toUpperCase() !== 'WME').map(d => (
                    <option key={d.id} value={d.id}>{d.name} ({d.country})</option>
                  ))}
                </select>
              </div>
            </div>

            <div style={{
              padding: isMobileView ? '12px 14px' : '16px 24px',
              borderTop: '1px solid var(--border-color)',
              display: 'flex', justifyContent: isMobileView ? 'stretch' : 'flex-end',
              gap: isMobileView ? '8px' : '10px',
              backgroundColor: 'var(--bg-card)',
              flexShrink: 0
            }}>
              <button
                type="button"
                onClick={() => setReserveSaleModalOpen(false)}
                style={{
                  padding: '9px 18px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-color)',
                  background: 'transparent',
                  color: 'var(--text-secondary)',
                  fontSize: '0.85rem',
                  cursor: 'pointer'
                }}
              >
                {t('menu2.modal_btn_cancel', '취소')}
              </button>
              <button
                type="button"
                onClick={handleConfirmReservationSale}
                disabled={confirmingSale}
                className="btn btn-primary"
                style={{
                  padding: '9px 20px',
                  fontSize: '0.88rem',
                  fontWeight: 600,
                  backgroundColor: 'var(--status-stock)',
                  borderColor: 'var(--status-stock)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  cursor: confirmingSale ? 'not-allowed' : 'pointer'
                }}
              >
                <CheckCircle2 size={16} />
                {confirmingSale ? t('menu2.modal_btn_processing', '처리 중...') : t('menu2.modal_btn_confirm_sale', '판매완료 확정')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4. 임대 기간 설정 팝업 모달 */}
      {rentalModalOpen && rentalOrder && (
        <div
          style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            width: '100%', height: '100%',
            backgroundColor: 'rgba(0, 0, 0, 0.65)',
            backdropFilter: 'blur(5px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            zIndex: 9999, padding: isMobileView ? 0 : '20px',
            overflow: 'hidden',
            touchAction: 'none'
          }}
          onClick={() => setRentalModalOpen(false)}
        >
          <div
            className="clean-card no-hover-bg"
            style={{
              width: isMobileView ? '100%' : '100%',
              maxWidth: isMobileView ? '100%' : '520px',
              height: isMobileView ? '100%' : 'auto',
              maxHeight: isMobileView ? '100%' : '90vh',
              backgroundColor: 'var(--bg-card, #1a202c)',
              border: isMobileView ? 'none' : '1px solid var(--border-color, rgba(255, 255, 255, 0.12))',
              borderRadius: isMobileView ? 0 : '16px',
              boxShadow: isMobileView ? 'none' : '0 20px 40px rgba(0, 0, 0, 0.45)',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              padding: '0 !important',
              margin: 0,
              boxSizing: 'border-box',
              transition: 'none',
              animation: 'modalFadeIn 0.2s ease-out'
            }}
            onClick={e => e.stopPropagation()}
          >
            {/* 모달 헤더 */}
            <div style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'center',
              padding: isMobileView ? '14px 16px' : '18px 24px',
              borderBottom: '1px solid var(--border-color)',
              background: 'linear-gradient(to right, rgba(0, 51, 153, 0.15), transparent)',
              flexShrink: 0
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{
                  width: '36px', height: '36px', borderRadius: '10px',
                  backgroundColor: 'rgba(234, 179, 8, 0.15)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  color: 'var(--status-production, #eab308)'
                }}>
                  <Calendar size={20} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {isRentalEditMode ? t('menu2.modal_rental_edit_title', '임대 기간 수정') : t('menu2.modal_rental_title', '임대 기간 설정')}
                  </h3>
                  <p style={{ margin: '2px 0 0 0', fontSize: '0.85rem', fontWeight: 800, color: 'var(--text-secondary)', fontFamily: "'SUITE', sans-serif" }}>
                    {rentalOrder.product_model?.model_name || '-'} &nbsp;&nbsp;/&nbsp;&nbsp; {rentalOrder.serial_number || '-'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRentalModalOpen(false)}
                style={{
                  background: 'transparent', border: 'none', color: 'var(--text-muted)',
                  cursor: 'pointer', padding: '6px', borderRadius: '8px', display: 'flex'
                }}
              >
                <X size={20} />
              </button>
            </div>

            {/* 모달 바디 */}
            <div style={{
              width: '100%',
              maxWidth: '100%',
              boxSizing: 'border-box',
              padding: isMobileView ? '16px 12px' : '24px',
              display: 'flex', flexDirection: 'column',
              gap: isMobileView ? '14px' : '18px',
              flex: 1,
              overflowY: 'auto',
              overflowX: 'hidden',
              overscrollBehavior: 'contain',
              touchAction: 'pan-y',
              WebkitOverflowScrolling: 'touch'
            }}>
              
              {/* 공지 내용 텍스트 박스 */}
              <div style={{
                width: '100%',
                boxSizing: 'border-box',
                backgroundColor: 'rgba(59, 130, 246, 0.08)',
                border: '1px solid rgba(59, 130, 246, 0.25)',
                borderRadius: '10px',
                padding: '14px 16px',
                display: 'flex', gap: '12px', alignItems: 'flex-start'
              }}>
                <AlertCircle size={20} color="var(--wia-blue, #2563eb)" style={{ flexShrink: 0, marginTop: '2px' }} />
                <div style={{ fontSize: '0.85rem', color: 'var(--text-primary)', lineHeight: 1.5, minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 700, marginBottom: '2px', color: 'var(--wia-blue, #2563eb)' }}>
                    {t('menu2.modal_rental_notice_title', '[공지] 임대 기간을 입력해 주시기 바랍니다.')}
                  </div>
                  <div style={{ color: 'var(--text-secondary)', fontSize: '0.82rem' }}>
                    {t('menu2.modal_rental_notice_desc', "달력 기능을 사용하여 임대 시작일과 종료일을 지정하신 후, 하단의 '임대기간 확정' 버튼을 클릭하여 일정을 저장해 주세요.")}
                  </div>
                </div>
              </div>

              {/* 장비 & 딜러 정보 카드 */}
              <div style={{
                width: '100%',
                boxSizing: 'border-box',
                overflow: 'hidden',
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                borderRadius: '10px',
                padding: '12px 14px',
                display: 'grid', gridTemplateColumns: isMobileView ? 'repeat(3, minmax(0, 1fr))' : 'repeat(3, 1fr)', gap: isMobileView ? '6px' : '10px',
                fontSize: '0.85rem'
              }}>
                <div style={{ minWidth: 0, overflow: 'hidden' }}>
                  <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.75rem', marginBottom: '2px', whiteSpace: 'nowrap' }}>{t('menu2.modal_label_model', '모델')}</span>
                  <strong style={{ color: 'var(--text-primary)', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {rentalOrder.product_model?.model_name || '-'}
                  </strong>
                </div>
                <div style={{ minWidth: 0, overflow: 'hidden' }}>
                  <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.75rem', marginBottom: '2px', whiteSpace: 'nowrap' }}>{t('menu2.modal_label_po', '발주번호')}</span>
                  <strong style={{ color: 'var(--accent-cyan)', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {rentalOrder.reference_no || '-'}
                  </strong>
                </div>
                <div style={{ minWidth: 0, overflow: 'hidden' }}>
                  <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.75rem', marginBottom: '2px', whiteSpace: 'nowrap' }}>{t('menu2.modal_label_rental_dealer', '임대 딜러')}</span>
                  <strong style={{ color: 'var(--status-production, #eab308)', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {dealers.find(d => d.id === parseInt(rentalDealerId))?.name || rentalOrder.dealer_company?.name || t('menu2.modal_select_dealer', '딜러 선택')}
                  </strong>
                </div>
              </div>

              {/* 날짜 선택 달력 입력란 */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', width: '100%', boxSizing: 'border-box' }}>
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                  gap: isMobileView ? '8px' : '14px',
                  width: '100%',
                  boxSizing: 'border-box'
                }}>
                  <div style={{ minWidth: 0, overflow: 'hidden', boxSizing: 'border-box' }}>
                    <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontFamily: "'SUITE', sans-serif" }}>
                      {t('menu2.modal_rental_start_date', '임대 시작일')}
                    </label>
                    <input
                      type="date"
                      value={rentalStartDate}
                      onChange={e => setRentalStartDate(e.target.value)}
                      style={{
                        width: '100%',
                        maxWidth: '100%',
                        minWidth: 0,
                        background: 'var(--bg-input)',
                        border: '1px solid var(--border-color)',
                        color: 'var(--text-primary)',
                        padding: isMobileView ? '8px 6px' : '10px 12px',
                        borderRadius: '8px',
                        fontSize: isMobileView ? '0.82rem' : '0.9rem',
                        fontFamily: "'SUITE', sans-serif",
                        fontWeight: 600,
                        cursor: 'pointer',
                        boxSizing: 'border-box'
                      }}
                    />
                  </div>

                  <div style={{ minWidth: 0, overflow: 'hidden', boxSizing: 'border-box' }}>
                    <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontFamily: "'SUITE', sans-serif" }}>
                      {t('menu2.modal_rental_end_date', '임대 종료일 (만료일)')}
                    </label>
                    <input
                      type="date"
                      value={rentalEndDate}
                      onChange={e => setRentalEndDate(e.target.value)}
                      style={{
                        width: '100%',
                        maxWidth: '100%',
                        minWidth: 0,
                        background: 'var(--bg-input)',
                        border: '1px solid var(--border-color)',
                        color: 'var(--text-primary)',
                        padding: isMobileView ? '8px 6px' : '10px 12px',
                        borderRadius: '8px',
                        fontSize: isMobileView ? '0.82rem' : '0.9rem',
                        fontFamily: "'SUITE', sans-serif",
                        fontWeight: 600,
                        cursor: 'pointer',
                        boxSizing: 'border-box'
                      }}
                    />
                  </div>
                </div>

                {/* 빠른 기간 설정 프리셋 버튼 */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginTop: '2px' }}>
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginRight: '4px' }}>{t('menu2.modal_quick_select', '빠른 기간 선택:')}</span>
                  {[
                    { label: t('menu2.modal_plus_1month', '+1개월'), months: 1 },
                    { label: t('menu2.modal_plus_3months', '+3개월'), months: 3 },
                    { label: t('menu2.modal_plus_6months', '+6개월'), months: 6 },
                    { label: t('menu2.modal_plus_1year', '+1년'), months: 12 }
                  ].map(p => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => handleQuickPeriod(p.months)}
                      style={{
                        background: 'var(--bg-secondary)',
                        border: '1px solid var(--border-color)',
                        color: 'var(--text-secondary)',
                        padding: '4px 8px',
                        borderRadius: '6px',
                        fontSize: '0.78rem',
                        cursor: 'pointer',
                        transition: 'all 0.15s'
                      }}
                      onMouseEnter={e => { e.currentTarget.style.borderColor = 'var(--wia-blue)'; e.currentTarget.style.color = 'var(--text-primary)'; }}
                      onMouseLeave={e => { e.currentTarget.style.borderColor = 'var(--border-color)'; e.currentTarget.style.color = 'var(--text-secondary)'; }}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

            </div>

            {/* 모달 푸터 버튼 */}
            <div style={{
              padding: isMobileView ? '12px 14px' : '16px 24px',
              borderTop: '1px solid var(--border-color)',
              display: 'flex', justifyContent: isMobileView ? 'stretch' : 'flex-end',
              gap: isMobileView ? '8px' : '10px',
              backgroundColor: 'var(--bg-card)',
              flexShrink: 0
            }}>
              <button
                type="button"
                onClick={() => setRentalModalOpen(false)}
                style={{
                  flex: isMobileView ? 1 : 'none',
                  padding: isMobileView ? '11px 14px' : '9px 18px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-color)',
                  background: 'transparent',
                  color: 'var(--text-secondary)',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  textAlign: 'center',
                  justifyContent: 'center'
                }}
              >
                {t('menu2.modal_btn_cancel', '취소')}
              </button>
              <button
                type="button"
                onClick={handleSaveRentalPeriod}
                disabled={savingRental}
                className="btn btn-primary"
                style={{
                  flex: isMobileView ? 1.5 : 'none',
                  padding: isMobileView ? '11px 14px' : '9px 20px',
                  fontSize: '0.88rem',
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  cursor: savingRental ? 'not-allowed' : 'pointer',
                  whiteSpace: 'nowrap'
                }}
              >
                <CheckCircle2 size={16} />
                {savingRental ? t('menu2.modal_btn_saving', "저장 중...") : (t('menu2.btn_confirm_rental_period', '임대기간 확정'))}
              </button>
            </div>
          </div>
        </div>
      )}

      <style>{`
        input[type="date"] {
          font-family: 'SUITE', sans-serif !important;
        }
        input[type="date"]::-webkit-datetime-edit,
        input[type="date"]::-webkit-datetime-edit-fields-wrapper,
        input[type="date"]::-webkit-datetime-edit-text,
        input[type="date"]::-webkit-datetime-edit-month-field,
        input[type="date"]::-webkit-datetime-edit-day-field,
        input[type="date"]::-webkit-datetime-edit-year-field {
          font-family: 'SUITE', sans-serif !important;
        }
        .sortable-th:hover {
          background-color: var(--bg-secondary) !important;
          color: var(--wia-blue) !important;
        }
        .reserve-pill-btn {
          padding: 2px 9px;
          font-size: 10px;
          font-weight: 600;
          border-radius: 999px;
          cursor: pointer;
          white-space: nowrap;
          transition: all 0.15s ease;
          font-family: var(--font-body);
          line-height: 1.4;
        }
        .mobile-cards-grid .reserve-pill-btn {
          padding: 4px 11px;
          font-size: 12px;
        }
        .reserve-detail-btn {
          background: var(--bg-card);
          border: 1px solid var(--border-color);
          color: var(--text-secondary);
        }
        .reserve-detail-btn:hover {
          border-color: var(--wia-blue);
          color: var(--wia-blue);
          background: rgba(10, 28, 143, 0.05);
        }
        .reserve-sold-btn {
          background: transparent;
          border: 1px solid var(--status-stock);
          color: var(--status-stock);
        }
        .reserve-sold-btn:hover {
          background: var(--status-stock);
          color: #ffffff;
        }
        @keyframes modalFadeIn {
          from {
            opacity: 0;
            transform: scale(0.96);
          }
          to {
            opacity: 1;
            transform: scale(1);
          }
        }
      `}</style>
    </div>
  );
}
