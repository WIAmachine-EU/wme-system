import React, { useState, useRef } from 'react';
import { useTranslation, Trans } from 'react-i18next';
import { LayoutDashboard, BarChart3, FileSpreadsheet, Package, ShieldAlert, X, FolderOpen, RefreshCw, User, LogOut, UploadCloud, Sparkles, ClipboardList } from 'lucide-react';
import WiaLogo from './WiaLogo';
import { SidebarColorIcon, OrderStatusOutlineIcon, PromotionOutlineIcon, WarehouseOutlineIcon, TrackingOutlineIcon } from './SidebarColorIcons';

export default function Sidebar({ activeTab, setActiveTab, currentRole, currentUserId, isMobileOpen, onClose, onProfileClick, onLogout, onOpenLegal }) {
  const { t } = useTranslation();
  const touchStartX = useRef(null);
  const touchStartY = useRef(null);

  const handleTouchStart = (e) => {
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
  };

  const handleTouchMove = (e) => {
    if (touchStartX.current === null || touchStartY.current === null) return;
    const currentX = e.touches[0].clientX;
    const currentY = e.touches[0].clientY;
    const diffX = touchStartX.current - currentX;
    const diffY = touchStartY.current - currentY;

    // 가로 스와이프가 세로 스크롤보다 크고, 왼쪽으로 50px 이상 이동했을 때 닫기
    if (Math.abs(diffX) > Math.abs(diffY)) {
      if (diffX > 50) {
        if (onClose) onClose();
        touchStartX.current = null;
        touchStartY.current = null;
      }
    }
  };

  const handleTouchEnd = () => {
    touchStartX.current = null;
    touchStartY.current = null;
  };

  // SCM-ADMIN & RSM 용 메뉴 구조 (V7 기준)
  const adminMenuItems = [
    {
      id: 'admin-dashboard',
      label: t('sidebar.admin_menu.dashboard'),
      icon: <OrderStatusOutlineIcon size={20} />,
      activeIcon: <SidebarColorIcon type="order-status" size={20} />
    },
    {
      id: 'admin-inquiries',
      label: t('sidebar.admin_menu.inquiries', '영업 인콰이어리'),
      icon: <ClipboardList size={20} />,
      activeIcon: <SidebarColorIcon type="inquiries" size={20} />
    },
    {
      id: 'admin-tracking',
      label: t('sidebar.admin_menu.tracking', '선적 트래킹'),
      icon: <TrackingOutlineIcon size={20} />,
      activeIcon: <SidebarColorIcon type="tracking" size={20} />
    },
    {
      id: 'admin-inventory',
      label: t('sidebar.admin_menu.inventory'),
      icon: <Package size={20} />,
      activeIcon: <SidebarColorIcon type="inventory" size={20} />
    },
    {
      id: 'admin-promotion',
      label: t('sidebar.admin_menu.promotion'),
      icon: <PromotionOutlineIcon size={20} />,
      activeIcon: <SidebarColorIcon type="promotion" size={20} />
    },
    {
      id: 'admin-dispatch',
      label: t('sidebar.admin_menu.dispatch'),
      icon: <WarehouseOutlineIcon size={20} />,
      activeIcon: <SidebarColorIcon type="dispatch" size={20} />
    },
    {
      id: 'admin-sales-archive',
      label: t('sidebar.admin_menu.sales_archive'),
      icon: <FileSpreadsheet size={20} />,
      activeIcon: <SidebarColorIcon type="sales-archive" size={20} />
    },
    {
      id: 'analytics',
      label: t('sidebar.admin_menu.analytics'),
      icon: <BarChart3 size={20} />,
      activeIcon: <SidebarColorIcon type="analytics" size={20} />
    },
    {
      id: 'management',
      label: t('sidebar.admin_menu.management'),
      icon: <FileSpreadsheet size={20} />,
      activeIcon: <SidebarColorIcon type="management" size={20} />
    },
    {
      id: 'admin-erp-sync',
      label: t('sidebar.admin_menu.erp_sync', 'AI 엑셀 동기화'),
      icon: <Sparkles size={20} />,
      activeIcon: <SidebarColorIcon type="erp-sync" size={20} />
    },
    {
      id: 'admin-shipment-upload',
      label: t('sidebar.admin_menu.shipment_upload'),
      icon: <UploadCloud size={20} />,
      activeIcon: <SidebarColorIcon type="shipment-upload" size={20} />
    },
    {
      id: 'admin-library',
      label: t('sidebar.admin_menu.library'),
      icon: <FolderOpen size={20} />,
      activeIcon: <SidebarColorIcon type="library" size={20} />
    },
    {
      id: 'admin-users',
      label: t('sidebar.admin_menu.users'),
      icon: <ShieldAlert size={20} />,
      activeIcon: <SidebarColorIcon type="users" size={20} />
    }
  ];

  // DEALER 용 메뉴 구조 (V7 기준)
  const dealerMenuItems = [
    {
      id: 'dealer-dashboard',
      label: t('sidebar.dealer_menu.dashboard'),
      icon: <LayoutDashboard size={20} />,
      activeIcon: <SidebarColorIcon type="dashboard" size={20} />
    },
    {
      id: 'dealer-inquiries',
      label: t('sidebar.dealer_menu.inquiries', '견적 문의'),
      icon: <ClipboardList size={20} />,
      activeIcon: <SidebarColorIcon type="inquiries" size={20} />
    },
    {
      id: 'dealer-orders',
      label: t('sidebar.dealer_menu.orders'),
      icon: <OrderStatusOutlineIcon size={20} />,
      activeIcon: <SidebarColorIcon type="order-status" size={20} />
    },
    {
      id: 'dealer-sales-archive',
      label: t('sidebar.dealer_menu.sales_archive'),
      icon: <FileSpreadsheet size={20} />,
      activeIcon: <SidebarColorIcon type="sales-archive" size={20} />
    },
    {
      id: 'dealer-inventory',
      label: t('sidebar.dealer_menu.inventory'),
      icon: <Package size={20} />,
      activeIcon: <SidebarColorIcon type="inventory" size={20} />
    },
    {
      id: 'dealer-promotion',
      label: t('sidebar.dealer_menu.promotion'),
      icon: <PromotionOutlineIcon size={20} />,
      activeIcon: <SidebarColorIcon type="promotion" size={20} />
    },
    {
      id: 'dealer-library',
      label: t('sidebar.dealer_menu.library'),
      icon: <FolderOpen size={20} />,
      activeIcon: <SidebarColorIcon type="library" size={20} />
    }
  ];

  // RSM 용 메뉴 구조 (V7 기준)
  const rsmMenuItems = [
    {
      id: 'admin-dashboard',
      label: t('sidebar.rsm_menu.admin_dashboard'),
      icon: <OrderStatusOutlineIcon size={20} />,
      activeIcon: <SidebarColorIcon type="order-status" size={20} />
    },
    {
      id: 'admin-inquiries',
      label: t('sidebar.rsm_menu.inquiries', '영업 인콰이어리'),
      icon: <ClipboardList size={20} />,
      activeIcon: <SidebarColorIcon type="inquiries" size={20} />
    },
    {
      id: 'admin-inventory',
      label: t('sidebar.rsm_menu.inventory'),
      icon: <Package size={20} />,
      activeIcon: <SidebarColorIcon type="inventory" size={20} />
    },
    {
      id: 'admin-promotion',
      label: t('sidebar.rsm_menu.promotion'),
      icon: <PromotionOutlineIcon size={20} />,
      activeIcon: <SidebarColorIcon type="promotion" size={20} />
    },
    {
      id: 'admin-dispatch',
      label: t('sidebar.rsm_menu.dispatch', 'WIA 창고'),
      icon: <WarehouseOutlineIcon size={20} />,
      activeIcon: <SidebarColorIcon type="dispatch" size={20} />
    },
    {
      id: 'admin-sales-archive',
      label: t('sidebar.rsm_menu.sales_archive'),
      icon: <FileSpreadsheet size={20} />,
      activeIcon: <SidebarColorIcon type="sales-archive" size={20} />
    },
    {
      id: 'admin-tracking',
      label: t('sidebar.rsm_menu.tracking', '선적 트래킹'),
      icon: <TrackingOutlineIcon size={20} />,
      activeIcon: <SidebarColorIcon type="tracking" size={20} />
    },
    {
      id: 'admin-library',
      label: t('sidebar.rsm_menu.library'),
      icon: <FolderOpen size={20} />,
      activeIcon: <SidebarColorIcon type="library" size={20} />
    }
    // 임시 비활성화: RSM 영업통계 대시보드 (추후 개선 후 재활성화 예정)
    // {
    //   id: 'rsm-dashboard',
    //   label: t('sidebar.rsm_menu.dashboard'),
    //   icon: <LayoutDashboard size={20} />
    // }
  ];

  const menuItems = currentRole === 'DEALER' ? dealerMenuItems : (currentRole === 'RSM' ? rsmMenuItems : adminMenuItems);

  const handleMenuClick = (id) => {
    setActiveTab(id);
    if (onClose) onClose();
  };

  return (
    <>
      {/* 모바일 배경 오버레이 (클릭 시 닫힘) */}
      <div
        className={`sidebar-overlay ${isMobileOpen ? 'active' : ''}`}
        onClick={onClose}
      />

      <aside
        className={`sidebar ${isMobileOpen ? 'mobile-open' : ''}`}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        <div className="sidebar-header" style={{ width: '100%', justifyContent: 'space-between', height: '74px', padding: '12px 20px', borderBottom: '1px solid rgba(205, 170, 125)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
            <WiaLogo
              variant="vertical"
              size="small"
              style={{ maxWidth: '100%' }}
              onClick={() => {
                if (currentRole === 'DEALER') setActiveTab('dealer-dashboard');
                else setActiveTab('admin-dashboard');
                if (onClose) onClose();
              }}
            />
          </div>

          {/* 모바일에서만 표시되는 닫기 버튼 제거됨 (스와이프 닫기 적용) */}
        </div>

        <div className="sidebar-menu">
          <div style={{ fontSize: '1rem', fontWeight: 700, color: 'rgb(205, 170, 125)', padding: '0 16px', marginBottom: '8px', letterSpacing: '0.05em', lineHeight: '1.4' }}>
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <span>{currentUserId}</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginLeft: 'auto' }}>
                <button
                  className="sidebar-profile-btn"
                  onClick={onProfileClick}
                  title={t('profile.title')}
                >
                  <User size={20} />
                </button>
                <button
                  className="sidebar-profile-btn"
                  onClick={onLogout}
                  title={t('navbar.logout', '로그아웃')}
                >
                  <LogOut size={20} />
                </button>
              </div>
            </div>
            <div>({currentRole === 'DEALER' ? t('sidebar.dealer_portal') : (currentRole === 'RSM' ? t('sidebar.rsm_portal', 'RSM 포털') : t('sidebar.admin_portal'))})</div>
          </div>
          {menuItems.map(item => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => handleMenuClick(item.id)}
                className={`nav-item ${isActive ? 'active' : ''}`}
              >
                {isActive && item.activeIcon ? item.activeIcon : item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}

          <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ padding: '16px', background: 'rgba(6, 182, 212, 0.1)', borderRadius: '12px', border: '1px solid var(--wia-light-gold)', fontSize: '0.8rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--wia-light-gold)', fontWeight: 700, marginBottom: '6px' }}>
                <ShieldAlert size={16} />
                <span>{t('sidebar.data_isolation_title')}</span>
              </div>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.75rem', lineHeight: 1.4 }}>
                <Trans i18nKey="sidebar.data_isolation_desc" values={{ role: currentRole }}>
                  현재 접속하신 <strong>{currentRole}</strong> 권한에 맞춰 데이터가 안전하게 격리 조회됩니다. (V7 격리 모드 활성화)
                </Trans>
              </p>
            </div>

            {/* GDPR Art. 13 & German DDG § 5 Persistent Portal Footer Links */}
            <div style={{
              padding: '4px 8px 2px',
              textAlign: 'center',
              fontSize: '0.72rem',
              color: 'var(--text-secondary)',
              opacity: 0.85
            }}>
              <a
                href="/privacy"
                onClick={(e) => {
                  if (onOpenLegal && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    if (onClose) onClose();
                    onOpenLegal('/privacy');
                  }
                }}
                style={{ color: 'var(--text-secondary)', textDecoration: 'none', fontWeight: 600 }}
              >
                Privacy Policy
              </a>
              <span style={{ margin: '0 6px', opacity: 0.5 }}>|</span>
              <a
                href="/impressum"
                onClick={(e) => {
                  if (onOpenLegal && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    if (onClose) onClose();
                    onOpenLegal('/impressum');
                  }
                }}
                style={{ color: 'var(--text-secondary)', textDecoration: 'none', fontWeight: 600 }}
              >
                Imprint (Impressum)
              </a>
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
