import React, { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Shield, RefreshCw, CheckCircle, AlertTriangle, Menu, Smartphone, Monitor, Globe, User, Clock } from 'lucide-react';
import WiaLogo from './WiaLogo';

export default function Navbar({ currentRole, currentUserId, isMobileView, setCurrentRole, onOpenMobileSidebar, onLogout, onHomeClick, onProfileClick }) {
  const { t, i18n } = useTranslation();
  const [notification, setNotification] = useState(null);
  const [lastUpdatedDate, setLastUpdatedDate] = useState(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState(null);

  const fetchLastUpdated = useCallback(async () => {
    try {
      const res = await fetch('/api/system/last-updated');
      if (!res.ok) return;
      const data = await res.json();
      if (data && typeof data === 'object') {
        setLastUpdatedDate(data.updated_date || null);
        setLastUpdatedAt(data.updated_at || null);
      }
    } catch (e) {
      // Ignore transient network errors
    }
  }, []);

  useEffect(() => {
    fetchLastUpdated();

    let timerId = null;
    const handleDataUpdated = () => {
      if (timerId) clearTimeout(timerId);
      timerId = setTimeout(() => {
        fetchLastUpdated();
      }, 200);
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        fetchLastUpdated();
      }
    };

    window.addEventListener('wme-data-updated', handleDataUpdated);
    window.addEventListener('focus', fetchLastUpdated);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      if (timerId) clearTimeout(timerId);
      window.removeEventListener('wme-data-updated', handleDataUpdated);
      window.removeEventListener('focus', fetchLastUpdated);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [fetchLastUpdated]);

  const toggleLanguage = () => {
    const newLang = i18n.language.startsWith('ko') ? 'en' : 'ko';
    i18n.changeLanguage(newLang);
  };

  const handleRoleChange = (role) => {
    setCurrentRole(role);
    showNotice(t('navbar.role_change_msg', { role }));
  };

  const showNotice = (msg) => {
    setNotification(msg);
    setTimeout(() => setNotification(null), 3500);
  };

  return (
    <header className="top-navbar" style={{ borderBottom: '1px solid rgba(205, 170, 125)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: isMobileView ? '8px' : '16px', flexWrap: 'nowrap', whiteSpace: 'nowrap' }}>
        {/* 모바일 환경 전용 햄버거 메뉴 버튼 */}
        <button
          onClick={onOpenMobileSidebar}
          className="mobile-hamburger-btn"
          title="사이드바 메뉴 열기 (모바일 드로어)"
        >
          <Menu size={22} />
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <WiaLogo variant="compact" size="medium" onClick={onHomeClick} />
          <div>
            <h2 className="navbar-title">
              <span>
                {isMobileView ? 'WMEINS' : t('navbar.title')}
              </span>
            </h2>
          </div>
        </div>

        {notification && (
          <div style={{
            display: 'flex', alignItems: 'center', gap: '8px',
            background: 'var(--wia-blue)', border: '1px solid var(--border-color)',
            padding: '4px 14px', borderRadius: '8px', fontSize: '0.8rem', color: '#FFFFFF', boxShadow: 'var(--glass-shadow)'
          }}>
            <CheckCircle size={14} color="var(--wia-light-gold)" />
            <span>{notification}</span>
          </div>
        )}
      </div>

      <div className="navbar-actions">
        <div
          className="navbar-timestamp"
          data-testid="navbar-timestamp"
          title={
            lastUpdatedAt
              ? `Timestamp: ${lastUpdatedDate} (${new Date(lastUpdatedAt).toLocaleString()})`
              : 'System data last updated date'
          }
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: isMobileView ? '4px 8px' : '6px 12px',
            borderRadius: '10px',
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border-color)',
            fontSize: isMobileView ? '0.7rem' : '0.8rem',
            color: 'var(--text-secondary)',
            whiteSpace: 'nowrap',
            lineHeight: 1.2,
            userSelect: 'none'
          }}
        >
          {!isMobileView && <Clock size={14} style={{ color: 'var(--wia-blue)', flexShrink: 0 }} />}
          <span>
            <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>Timestamp:&nbsp;&nbsp;</span>
            <strong style={{ color: 'var(--text-primary)', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
              {lastUpdatedDate || '-'}
            </strong>
            {lastUpdatedDate ? (
              <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}> updated</span>
            ) : null}
          </span>
        </div>

        <button
          onClick={toggleLanguage}
          className="btn btn-outline"
          style={{ padding: '6px 10px', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '4px' }}
          title="Toggle Language (KR/EN)"
        >
          <Globe size={14} />
          <span style={{ fontWeight: 700 }}>{i18n.language.startsWith('ko') ? 'KR' : 'EN'}</span>
        </button>

        {!isMobileView && onLogout && (
          <button
            className="btn btn-outline"
            onClick={onLogout}
            style={{
              padding: '6px 11px', fontSize: '0.8rem',
              minWidth: '85px', justifyContent: 'center'
            }}
            title={t('navbar.logout')}
          >
            <span style={{ fontWeight: 700 }}>{t('navbar.logout')}</span>
          </button>
        )}
      </div>
    </header>
  );
}
