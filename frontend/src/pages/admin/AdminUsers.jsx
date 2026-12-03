import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { ShieldAlert, Users, Key, Activity, UserPlus, Search, Edit2, Trash2, CheckCircle2, XCircle, Clock, Send } from 'lucide-react';
import { getAuditLogs } from '../../utils/auditLogger';
import CopyableField from '../../components/CopyableField';

export default function AdminUsers({ isMobileView }) {
  const { t, i18n } = useTranslation();
  const isKo = i18n.language.startsWith('ko');
  const [activeTab, setActiveTab] = useState('users'); // 'users' or 'logs'
  const [logs, setLogs] = useState([]);
  const [users, setUsers] = useState([]);
  const [dealers, setDealers] = useState([]);
  
  // 신규 사용자 등록 상태
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newUserForm, setNewUserForm] = useState({
    username: '',
    email: '',
    role: 'RSM',
    department: '',
    dealer_company_id: ''
  });
  const [creatingUser, setCreatingUser] = useState(false);
  
  // 사용자 수정 상태
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingUserId, setEditingUserId] = useState(null);
  const [editUserForm, setEditUserForm] = useState({
    username: '',
    email: '',
    role: 'RSM',
    department: '',
    dealer_company_id: '',
    is_active: true,
    reset_passkey: false
  });
  const [updatingUser, setUpdatingUser] = useState(false);
  const [resendingUserId, setResendingUserId] = useState(null);
  const [userSearch, setUserSearch] = useState('');
  const [logSearch, setLogSearch] = useState('');

  // GDPR 퇴사자 익명화 2차 확인 모달 상태
  const [anonymizeTarget, setAnonymizeTarget] = useState(null);
  const [anonymizeConfirmEmail, setAnonymizeConfirmEmail] = useState('');
  const [anonymizing, setAnonymizing] = useState(false);

  const formatDateTimeStr = (rawDate) => {
    if (!rawDate) return null;
    const str = String(rawDate).trim();
    const isoStr = str.endsWith('Z') || /[+-]\d{2}:?\d{2}$/.test(str) ? str : `${str.replace(' ', 'T')}Z`;
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return null;
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const formatLastLogin = (u, onboardingStatus, auditLogs = logs) => {
    const fromBackend = formatDateTimeStr(u.last_login_at);
    if (fromBackend) return fromBackend;

    if (Array.isArray(auditLogs) && auditLogs.length > 0) {
      const emailLower = (u.email || '').toLowerCase();
      const nameLower = (u.username || '').toLowerCase();
      const matchLog = auditLogs.find(l => {
        if (l.status !== 'Success' || !l.time) return false;
        const logUser = (l.user || '').toLowerCase();
        const isLoginAction = l.action && (l.action.includes('Login') || l.action.includes('Verified'));
        return isLoginAction && ((emailLower && logUser === emailLower) || (nameLower && logUser === nameLower));
      });
      if (matchLog && matchLog.time) {
        return matchLog.time.slice(0, 16);
      }
    }

    if (onboardingStatus === 'ACTIVE_AAL2' && u.created_at) {
      const fromCreated = formatDateTimeStr(u.created_at);
      if (fromCreated) return fromCreated;
    }

    return '-';
  };

  const mapUserToRow = (u, auditLogs = logs) => {
    const isAnonymized = Boolean(u.is_anonymized || u.anonymized_at || u.onboarding_status === 'ANONYMIZED');
    const isActive = !isAnonymized && u.is_active !== false;
    const hasPassword = u.has_password !== undefined ? Boolean(u.has_password) : true;
    const hasPasskey = Boolean(u.supabase_uid);
    const onboardingStatus = isAnonymized
      ? 'ANONYMIZED'
      : (u.onboarding_status || (
        !isActive ? 'INACTIVE' : (!hasPassword ? 'INVITE_PENDING' : (!hasPasskey ? 'PASSKEY_PENDING' : 'ACTIVE_AAL2'))
      ));
    return {
      id: u.id,
      name: u.username || (isKo ? '(미설정)' : '(Not set)'),
      rawUsername: u.username || '',
      email: u.email,
      role: u.role,
      is_active: isActive,
      is_anonymized: isAnonymized,
      anonymized_at: u.anonymized_at || null,
      hasPassword,
      hasPasskey,
      onboardingStatus,
      status: isAnonymized ? 'Anonymized' : (isActive ? 'Active' : 'Inactive'),
      lastLogin: formatLastLogin(u, onboardingStatus, auditLogs),
      company: u.dealer_company ? u.dealer_company.name : (u.department || (isAnonymized ? '-' : 'WIA HQ'))
    };
  };

  useEffect(() => {
    // Fetch logs always so KPIs work
    const allLogs = getAuditLogs();
    setLogs(allLogs);

    // Fetch users
    const fetchUsers = async () => {
      try {
        const token = localStorage.getItem('wme_access_token');
        const headers = token ? { Authorization: `Bearer ${token}` } : {};
        const res = await fetch('/api/users', { headers });
        if (res.ok) {
          const data = await res.json();
          setUsers(data.map(u => mapUserToRow(u, allLogs)));
        }
      } catch (err) {
        console.error("Failed to fetch users", err);
      }
    };
    
    const fetchDealers = async () => {
      try {
        const res = await fetch('/api/dealers');
        if (res.ok) setDealers(await res.json());
      } catch (err) {
        console.error("Failed to fetch dealers", err);
      }
    };

    fetchUsers();
    fetchDealers();
  }, []);

  const closeCreateModal = () => {
    setShowCreateModal(false);
    setNewUserForm({ username: '', email: '', role: 'RSM', department: '', dealer_company_id: '' });
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    setCreatingUser(true);
    
    const payload = {
      username: newUserForm.username ? newUserForm.username.trim() : "",
      email: newUserForm.email.trim(),
      role: newUserForm.role,
      department: ['SCM_ADMIN', 'RSM'].includes(newUserForm.role) ? newUserForm.department : null,
      dealer_company_id: newUserForm.role === 'DEALER' ? (newUserForm.dealer_company_id ? Number(newUserForm.dealer_company_id) : null) : null
    };

    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        const created = await res.json();
        setUsers([...users, mapUserToRow(created)]);
        setShowCreateModal(false);
        setNewUserForm({ username: '', email: '', role: 'RSM', department: '', dealer_company_id: '' });
        alert(created.message || (isKo ? `${created.email} 주소로 초기 비밀번호 설정 초대 링크가 발송되었습니다.` : `An initial password setup invitation link has been sent to ${created.email}.`));
      } else {
        const err = await res.json();
        alert(isKo ? `생성 실패: ${err.detail || '알 수 없는 오류'}` : `Registration failed: ${err.detail || 'Unknown error'}`);
      }
    } catch (err) {
      alert(isKo ? '서버 통신 오류가 발생했습니다.' : 'A server communication error occurred.');
    } finally {
      setCreatingUser(false);
    }
  };

  const handleResendInvite = async (user) => {
    setResendingUserId(user.id);
    try {
      const res = await fetch(`/api/users/${user.id}/resend-invite`, {
        method: 'POST'
      });
      const data = await res.json();
      if (res.ok) {
        alert(data.message || (isKo ? `${user.email} 주소로 초대 링크를 재발송했습니다.` : `Invitation link resent to ${user.email}.`));
      } else {
        alert(isKo ? `재발송 실패: ${data.detail || '알 수 없는 오류'}` : `Resend failed: ${data.detail || 'Unknown error'}`);
      }
    } catch (err) {
      alert(isKo ? '서버 통신 오류가 발생했습니다.' : 'A server communication error occurred.');
    } finally {
      setResendingUserId(null);
    }
  };

  const openEditModal = (user) => {
    setEditingUserId(user.id);
    setEditUserForm({
      username: user.rawUsername !== undefined ? user.rawUsername : (user.name === '(미설정)' || user.name === '(Not set)' ? '' : user.name),
      email: user.email,
      role: user.role,
      department: user.company !== 'WIA HQ' && !dealers.find(d => d.name === user.company) ? user.company : '',
      dealer_company_id: dealers.find(d => d.name === user.company)?.id || '',
      is_active: user.is_active !== false,
      reset_passkey: false
    });
    setShowEditModal(true);
  };

  const handleUpdateUser = async (e) => {
    e.preventDefault();
    setUpdatingUser(true);
    
    const payload = {
      username: editUserForm.username ? editUserForm.username.trim() : null,
      email: editUserForm.email.trim(),
      role: editUserForm.role,
      department: ['SCM_ADMIN', 'RSM'].includes(editUserForm.role) ? editUserForm.department : null,
      dealer_company_id: editUserForm.role === 'DEALER' ? (editUserForm.dealer_company_id ? Number(editUserForm.dealer_company_id) : null) : null,
      is_active: Boolean(editUserForm.is_active),
      reset_passkey: Boolean(editUserForm.reset_passkey)
    };

    try {
      const res = await fetch(`/api/users/${editingUserId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        const updated = await res.json();
        // UI에 새 유저 업데이트
        setUsers(users.map(u => u.id === editingUserId ? {
          ...mapUserToRow(updated),
          lastLogin: u.lastLogin
        } : u));
        setShowEditModal(false);
      } else {
        const err = await res.json();
        alert(isKo ? `수정 실패: ${err.detail || '알 수 없는 오류'}` : `Update failed: ${err.detail || 'Unknown error'}`);
      }
    } catch (err) {
      alert(isKo ? '서버 통신 오류가 발생했습니다.' : 'A server communication error occurred.');
    } finally {
      setUpdatingUser(false);
    }
  };

  const handleDeleteUser = async (userId) => {
    if (!window.confirm(isKo ? '정말 이 사용자를 삭제하시겠습니까?' : 'Are you sure you want to delete this user?')) return;
    try {
      const res = await fetch(`/api/users/${userId}`, { method: 'DELETE' });
      if (res.ok) {
        setUsers(users.filter(u => u.id !== userId));
        alert(isKo ? '사용자가 삭제되었습니다.' : 'User has been deleted.');
      } else {
        const err = await res.json();
        alert(isKo ? `삭제 실패: ${err.detail || '알 수 없는 오류'}` : `Delete failed: ${err.detail || 'Unknown error'}`);
      }
    } catch (err) {
      alert(isKo ? '서버 통신 오류가 발생했습니다.' : 'A server communication error occurred.');
    }
  };

  const openAnonymizeModal = (user) => {
    setAnonymizeTarget(user);
    setAnonymizeConfirmEmail('');
  };

  const closeAnonymizeModal = () => {
    if (anonymizing) return;
    setAnonymizeTarget(null);
    setAnonymizeConfirmEmail('');
  };

  const handleAnonymizeUser = async (e) => {
    e.preventDefault();
    if (!anonymizeTarget) return;
    if (anonymizeConfirmEmail.trim().toLowerCase() !== String(anonymizeTarget.email || '').trim().toLowerCase()) {
      alert(isKo ? '입력하신 이메일 주소가 대상 계정의 이메일과 일치하지 않습니다.' : 'Entered email does not match the target user email.');
      return;
    }

    setAnonymizing(true);
    try {
      const token = localStorage.getItem('wme_access_token');
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch(`/api/users/${anonymizeTarget.id}/anonymize`, {
        method: 'POST',
        headers
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setUsers(users.map(u => u.id === anonymizeTarget.id ? {
          ...mapUserToRow(data),
          lastLogin: u.lastLogin
        } : u));
        setAnonymizeTarget(null);
        setAnonymizeConfirmEmail('');
        alert(isKo
          ? 'GDPR 계정 익명화가 완료되었습니다. (발주 및 상태 변경 이력의 외래키 무결성은 보존됩니다.)'
          : 'GDPR account anonymization completed. (Commercial order & history records remain intact.)'
        );
      } else {
        alert(isKo
          ? `익명화 실패: ${data.detail || '알 수 없는 오류'}`
          : `Anonymization failed: ${data.detail || 'Unknown error'}`
        );
      }
    } catch (_err) {
      alert(isKo ? '서버 통신 오류가 발생했습니다.' : 'A server communication error occurred.');
    } finally {
      setAnonymizing(false);
    }
  };

  // Compute KPI values
  const activeUsersCount = users.filter(u => u.is_active !== false).length;
  const pendingUsersCount = users.filter(u => u.onboardingStatus === 'INVITE_PENDING').length;
  
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const dailyLoginsCount = logs.filter(log => log.action && log.action.includes('Login') && log.time && log.time.startsWith(todayStr)).length;
  
  const sevenDaysAgo = new Date();
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
  const securityAlertsCount = logs.filter(log => {
    if (!log.time) return false;
    const logDate = new Date(log.time.replace(' ', 'T'));
    return (log.status === 'Warning' || log.status === 'Failed') && logDate >= sevenDaysAgo;
  }).length;

  const getStatusBadge = (user) => {
    if (user.is_anonymized || user.onboardingStatus === 'ANONYMIZED') {
      const anonDate = formatDateTimeStr(user.anonymized_at);
      return (
        <span
          title={anonDate ? `Anonymized at ${anonDate} UTC` : 'GDPR Anonymized'}
          style={{
            padding: '4px 8px',
            borderRadius: '4px',
            background: 'rgba(100, 116, 139, 0.16)',
            color: '#475569',
            border: '1px solid rgba(100, 116, 139, 0.35)',
            fontSize: '0.8rem',
            fontWeight: 700
          }}
        >
          {isKo ? '익명화 완료 (GDPR)' : 'Anonymized (GDPR)'}
        </span>
      );
    }
    if (user.onboardingStatus === 'INACTIVE' || user.is_active === false) {
      return (
        <span style={{ padding: '4px 8px', borderRadius: '4px', background: 'rgba(128, 130, 133, 0.12)', color: '#808285', fontSize: '0.8rem', fontWeight: 600 }}>
          {isKo ? '비활성 (퇴사/정지)' : 'Inactive'}
        </span>
      );
    }
    if (user.onboardingStatus === 'INVITE_PENDING') {
      return (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span style={{ padding: '4px 8px', borderRadius: '4px', background: 'rgba(245, 158, 11, 0.14)', color: '#D97706', fontSize: '0.8rem', fontWeight: 600 }}>
            {isKo ? '초대 발송됨' : 'Invite Sent'}
          </span>
          <button
            type="button"
            onClick={() => handleResendInvite(user)}
            disabled={resendingUserId === user.id}
            style={{
              padding: '3px 8px',
              borderRadius: '4px',
              border: '1px solid rgba(10, 28, 143, 0.3)',
              background: '#fff',
              color: 'var(--wia-blue)',
              fontSize: '0.75rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px'
            }}
          >
            <Send size={11} />
            {resendingUserId === user.id ? (isKo ? '발송 중...' : 'Sending...') : (isKo ? '초대 재발송' : 'Resend Invite')}
          </button>
        </div>
      );
    }
    if (user.onboardingStatus === 'PASSKEY_PENDING') {
      return (
        <span style={{ padding: '4px 8px', borderRadius: '4px', background: 'rgba(59, 130, 246, 0.12)', color: '#2563EB', fontSize: '0.8rem', fontWeight: 600 }}>
          {isKo ? '패스키 등록 대기' : 'Passkey Pending'}
        </span>
      );
    }
    return (
      <span style={{ padding: '4px 8px', borderRadius: '4px', background: 'rgba(22, 196, 127, 0.1)', color: '#16C47F', fontSize: '0.8rem', fontWeight: 600 }}>
        {isKo ? '정상 활성 (AAL2)' : 'Active (AAL2)'}
      </span>
    );
  };

  const getLogStatusBadge = (status) => {
    switch (status) {
      case 'Success': return <span style={{ padding: '4px 8px', borderRadius: '4px', background: 'rgba(22, 196, 127, 0.1)', color: '#16C47F', fontSize: '0.8rem', fontWeight: 600 }}><CheckCircle2 size={12} style={{display:'inline', marginRight:'4px'}}/>{t('menu6.badge_success')}</span>;
      case 'Failed': return <span style={{ padding: '4px 8px', borderRadius: '4px', background: 'rgba(230, 0, 18, 0.1)', color: '#E60012', fontSize: '0.8rem', fontWeight: 600 }}><XCircle size={12} style={{display:'inline', marginRight:'4px'}}/>{t('menu6.badge_failed')}</span>;
      case 'Warning': return <span style={{ padding: '4px 8px', borderRadius: '4px', background: 'rgba(205, 170, 125, 0.1)', color: '#CDAA7D', fontSize: '0.8rem', fontWeight: 600 }}><ShieldAlert size={12} style={{display:'inline', marginRight:'4px'}}/>{t('menu6.badge_warning')}</span>;
      default: return null;
    }
  };

  return (
    <div className="page-body" style={{ animation: 'fadeIn 0.5s ease-out' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', paddingTop: '4px', paddingLeft: '28px' }}>
        <h1 style={{ fontSize: '1.75rem', color: 'var(--wia-blue)', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <ShieldAlert size={28} />
          {t('menu6.page_title')}
        </h1>
        <button 
          onClick={() => setShowCreateModal(true)}
          style={{ 
          background: 'var(--wia-blue)', 
          color: 'white', 
          border: 'none', 
          padding: '8px 16px', 
          borderRadius: '8px',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          cursor: 'pointer',
          fontWeight: 600
        }}>
          <UserPlus size={18} />
          <span>{t('menu6.btn_invite')}</span>
        </button>
      </div>

      {/* KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px', marginBottom: '32px' }}>
        <div className="clean-card" style={{ padding: '20px', display: 'flex', alignItems: 'center', gap: '16px', borderLeft: '4px solid #16C47F' }}>
          <div style={{ background: 'rgba(22, 196, 127, 0.1)', padding: '12px', borderRadius: '12px', color: '#16C47F' }}><Users size={24} /></div>
          <div>
            <div style={{ fontSize: '0.9rem', color: 'var(--text-muted)' }}>{t('menu6.kpi_active')}</div>
            <div style={{ fontSize: '1.5rem', fontWeight: 700 }}>{activeUsersCount}{i18n.language === 'ko' ? ' 명' : ''}</div>
          </div>
        </div>
        <div className="clean-card" style={{ padding: '20px', display: 'flex', alignItems: 'center', gap: '16px', borderLeft: '4px solid var(--wia-light-gold)' }}>
          <div style={{ background: 'rgba(205, 170, 125, 0.1)', padding: '12px', borderRadius: '12px', color: 'var(--wia-light-gold)' }}><Key size={24} /></div>
          <div>
            <div style={{ fontSize: '0.9rem', color: 'var(--text-muted)' }}>{t('menu6.kpi_pending')}</div>
            <div style={{ fontSize: '1.5rem', fontWeight: 700 }}>{pendingUsersCount}{i18n.language === 'ko' ? ' 명' : ''}</div>
          </div>
        </div>
        <div className="clean-card" style={{ padding: '20px', display: 'flex', alignItems: 'center', gap: '16px', borderLeft: '4px solid var(--wia-red)' }}>
          <div style={{ background: 'rgba(230, 0, 18, 0.1)', padding: '12px', borderRadius: '12px', color: 'var(--wia-red)' }}><ShieldAlert size={24} /></div>
          <div>
            <div style={{ fontSize: '0.9rem', color: 'var(--text-muted)' }}>{t('menu6.kpi_security')}</div>
            <div style={{ fontSize: '1.5rem', fontWeight: 700 }}>{securityAlertsCount}{i18n.language === 'ko' ? ' 건' : ''}</div>
          </div>
        </div>
        <div className="clean-card" style={{ padding: '20px', display: 'flex', alignItems: 'center', gap: '16px', borderLeft: '4px solid var(--wia-blue)' }}>
          <div style={{ background: 'rgba(10, 28, 143, 0.1)', padding: '12px', borderRadius: '12px', color: 'var(--wia-blue)' }}><Activity size={24} /></div>
          <div>
            <div style={{ fontSize: '0.9rem', color: 'var(--text-muted)' }}>{t('menu6.kpi_daily')}</div>
            <div style={{ fontSize: '1.5rem', fontWeight: 700 }}>{dailyLoginsCount}{i18n.language === 'ko' ? ' 회' : ''}</div>
          </div>
        </div>
      </div>

      {/* Main Content Tabs */}
      <div className="clean-card" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
        <div style={{ display: 'flex', borderBottom: '1px solid var(--border-color)', gap: '24px' }}>
          <button 
            onClick={() => setActiveTab('users')}
            style={{
              background: 'none', border: 'none', padding: '12px 0', fontSize: '1rem', fontWeight: 600,
              cursor: 'pointer',
              color: activeTab === 'users' ? 'var(--wia-blue)' : 'var(--text-muted)',
              borderBottom: activeTab === 'users' ? '2px solid var(--wia-blue)' : '2px solid transparent',
              transition: 'all 0.2s'
            }}
          >
            {t('menu6.tab_users')}
          </button>
          <button 
            onClick={() => setActiveTab('logs')}
            style={{
              background: 'none', border: 'none', padding: '12px 0', fontSize: '1rem', fontWeight: 600,
              cursor: 'pointer',
              color: activeTab === 'logs' ? 'var(--wia-blue)' : 'var(--text-muted)',
              borderBottom: activeTab === 'logs' ? '2px solid var(--wia-blue)' : '2px solid transparent',
              transition: 'all 0.2s'
            }}
          >
            {t('menu6.tab_logs')}
          </button>
        </div>

        {activeTab === 'users' && (
          <div style={{ overflowX: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '16px' }}>
              <div style={{ position: 'relative', width: '250px' }}>
                <Search size={16} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                <input 
                  type="text" 
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder={t('menu6.search_users')} 
                  style={{ width: '100%', padding: '8px 12px 8px 36px', borderRadius: '8px', border: '1px solid var(--border-color)', outline: 'none' }}
                />
              </div>
            </div>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
              <thead>
                <tr style={{ background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-color)' }}>
                  <th style={{ padding: '12px 16px', color: 'var(--text-muted)', fontWeight: 600 }}>{t('menu6.header_user_email')}</th>
                  <th style={{ padding: '12px 16px', color: 'var(--text-muted)', fontWeight: 600 }}>{t('menu6.header_role')}</th>
                  <th style={{ padding: '12px 16px', color: 'var(--text-muted)', fontWeight: 600 }}>{t('menu6.header_department')}</th>
                  <th style={{ padding: '12px 16px', color: 'var(--text-muted)', fontWeight: 600 }}>{t('menu6.header_state')}</th>
                  <th style={{ padding: '12px 16px', color: 'var(--text-muted)', fontWeight: 600 }}>{t('menu6.header_log')}</th>
                  <th style={{ padding: '12px 16px', color: 'var(--text-muted)', fontWeight: 600, textAlign: 'center' }}>{t('menu6.header_edit')}</th>
                </tr>
              </thead>
              <tbody>
                {users
                  .filter((user) => {
                    const q = userSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      String(user.name || '').toLowerCase().includes(q) ||
                      String(user.email || '').toLowerCase().includes(q) ||
                      String(user.role || '').toLowerCase().includes(q) ||
                      String(user.company || '').toLowerCase().includes(q)
                    );
                  })
                  .map(user => (
                  <tr key={user.id} style={{ borderBottom: '1px solid var(--border-color)', opacity: user.is_anonymized ? 0.72 : 1 }}>
                    <td style={{ padding: '16px' }}>
                      <div style={{ fontWeight: 600 }}>{user.name}</div>
                      <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{user.email}</div>
                    </td>
                    <td style={{ padding: '16px' }}>
                      <span style={{ background: 'var(--bg-secondary)', padding: '4px 8px', borderRadius: '4px', fontSize: '0.85rem', fontWeight: 600 }}>{user.role}</span>
                    </td>
                    <td style={{ padding: '16px', fontSize: '0.9rem' }}>{user.company}</td>
                    <td style={{ padding: '16px' }}>{getStatusBadge(user)}</td>
                    <td style={{ padding: '16px', fontSize: '0.9rem', color: 'var(--text-muted)' }}><Clock size={14} style={{display:'inline', marginRight:'4px'}}/>{user.lastLogin}</td>
                    <td style={{ padding: '16px', textAlign: 'center' }}>
                      {user.is_anonymized ? (
                        <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                          {isKo ? '변경 불가 (보존됨)' : 'Locked (Archived)'}
                        </span>
                      ) : (
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', justifyContent: 'center' }}>
                          {user.is_active === false && (
                            <button
                              type="button"
                              onClick={() => openAnonymizeModal(user)}
                              style={{
                                padding: '4px 9px',
                                borderRadius: '6px',
                                border: '1px solid rgba(185, 28, 28, 0.45)',
                                backgroundColor: 'rgba(220, 38, 38, 0.08)',
                                color: '#b91c1c',
                                fontSize: '0.75rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                                whiteSpace: 'nowrap'
                              }}
                            >
                              {isKo ? 'GDPR 익명화' : 'GDPR Anonymize'}
                            </button>
                          )}
                          <button onClick={() => openEditModal(user)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }} title={isKo ? '계정 수정' : 'Edit User'}><Edit2 size={16} /></button>
                          <button onClick={() => handleDeleteUser(user.id)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--wia-red)' }} title={isKo ? '계정 삭제' : 'Delete User'}><Trash2 size={16} /></button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {activeTab === 'logs' && (
          <div style={{ overflowX: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '16px' }}>
              <div style={{ position: 'relative', width: '250px' }}>
                <Search size={16} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                <input 
                  type="text" 
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  placeholder={t('menu6.search_logs')} 
                  style={{ width: '100%', padding: '8px 12px 8px 36px', borderRadius: '8px', border: '1px solid var(--border-color)', outline: 'none' }}
                />
              </div>
            </div>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
              <thead>
                <tr style={{ background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-color)' }}>
                  <th style={{ padding: '12px 16px', color: 'var(--text-muted)', fontWeight: 600 }}>{t('menu6.header_date')}</th>
                  <th style={{ padding: '12px 16px', color: 'var(--text-muted)', fontWeight: 600 }}>{t('menu6.header_action')}</th>
                  <th style={{ padding: '12px 16px', color: 'var(--text-muted)', fontWeight: 600 }}>{t('menu6.header_user')}</th>
                  <th style={{ padding: '12px 16px', color: 'var(--text-muted)', fontWeight: 600 }}>{t('menu6.header_ip')}</th>
                  <th style={{ padding: '12px 16px', color: 'var(--text-muted)', fontWeight: 600 }}>{t('menu6.header_state')}</th>
                </tr>
              </thead>
              <tbody>
                {logs
                  .filter((log) => {
                    const q = logSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      String(log.action || '').toLowerCase().includes(q) ||
                      String(log.user || '').toLowerCase().includes(q) ||
                      String(log.status || '').toLowerCase().includes(q)
                    );
                  })
                  .map(log => (
                  <tr key={log.id} style={{ borderBottom: '1px solid var(--border-color)' }}>
                    <td style={{ padding: '16px', fontSize: '0.9rem', color: 'var(--text-muted)' }}>{log.time}</td>
                    <td style={{ padding: '16px', fontWeight: 600 }}>{log.action}</td>
                    <td style={{ padding: '16px', fontSize: '0.9rem' }}>{log.user}</td>
                    <td style={{ padding: '16px', fontSize: '0.9rem', fontFamily: 'monospace' }}>{log.ip}</td>
                    <td style={{ padding: '16px' }}>{getLogStatusBadge(log.status)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 신규 사용자 등록 모달 */}
      {showCreateModal && (
        <div className="modal-overlay" onClick={closeCreateModal}>
          <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: '500px' }}>
            <div className="modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ fontSize: '1.4rem', margin: 0, color: 'var(--text-primary)' }}>{t('menu6.modal_title')}</h2>
              <button
                type="button"
                onClick={closeCreateModal}
                style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: '4px' }}
              >
                <XCircle size={24} />
              </button>
            </div>

            <form onSubmit={handleCreateUser} style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' }}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{
                padding: '12px 14px',
                borderRadius: '8px',
                backgroundColor: 'rgba(10, 28, 143, 0.06)',
                border: '1px solid rgba(10, 28, 143, 0.18)',
                fontSize: '0.83rem',
                color: 'var(--text-primary)',
                lineHeight: 1.5
              }}>
                {isKo ? (
                  <>
                    <strong>제로터치 온보딩(Zero-Touch Onboarding) 안내:</strong><br />
                    보안을 위해 관리자는 초기 비밀번호를 지정하지 않습니다. 계정 생성 즉시 대상 이메일로 <strong>48시간 유효한 1회용 초기 비밀번호 설정 초대 링크</strong>가 자동 발송되며, 성명(Username)은 첫 로그인 후 개인정보 설정에서 본인이 직접 입력합니다.
                  </>
                ) : (
                  <>
                    <strong>Zero-Touch Onboarding Guide:</strong><br />
                    For security, administrators do not set an initial password. Upon account creation, a <strong>single-use invitation link (valid for 48 hours)</strong> is automatically sent to the user's email, and the user sets their display name in Profile settings after first login.
                  </>
                )}
              </div>

              <div>
                <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>{t('menu6.label_email')} ({isKo ? '로그인 ID' : 'Login ID'}) *</label>
                <CopyableField value={newUserForm.email}>
                  <input
                    type="email"
                    required
                    value={newUserForm.email}
                    onChange={e => setNewUserForm({ ...newUserForm, email: e.target.value })}
                    placeholder="user@company.com"
                    style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }}
                  />
                </CopyableField>
              </div>

              <div>
                <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>{t('menu6.label_role')} *</label>
                <select
                  required
                  value={newUserForm.role}
                  onChange={e => setNewUserForm({ ...newUserForm, role: e.target.value, dealer_company_id: '', department: '' })}
                  style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }}
                >
                  <option value="SCM_ADMIN">SCM_ADMIN</option>
                  <option value="RSM">RSM</option>
                  <option value="DEALER">DEALER</option>
                </select>
              </div>

              {newUserForm.role === 'DEALER' && (
                <div>
                  <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>{t('menu6.label_dealer')} *</label>
                  <select
                    required
                    value={newUserForm.dealer_company_id}
                    onChange={e => setNewUserForm({ ...newUserForm, dealer_company_id: e.target.value })}
                    style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }}
                  >
                    <option value="">-- {t('menu6.label_dealer')} --</option>
                    {dealers.map(d => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </select>
                </div>
              )}

              {['SCM_ADMIN', 'RSM'].includes(newUserForm.role) && (
                <div>
                  <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>{t('menu6.label_department')}</label>
                  <CopyableField value={newUserForm.department}>
                    <input
                      type="text"
                      value={newUserForm.department}
                      onChange={e => setNewUserForm({ ...newUserForm, department: e.target.value })}
                      style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }}
                    />
                  </CopyableField>
                </div>
              )}

              </div>

              <div className="modal-footer" style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
                <button type="button" onClick={closeCreateModal} className="btn btn-outline">{t('menu6.btn_cancel')}</button>
                <button type="submit" disabled={creatingUser} className="btn btn-primary">
                  {creatingUser ? '...' : t('menu6.btn_register')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 사용자 정보 수정 모달 */}
      {showEditModal && (
        <div className="modal-overlay" onClick={() => setShowEditModal(false)}>
          <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: '500px' }}>
            <div className="modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ fontSize: '1.4rem', margin: 0, color: 'var(--text-primary)' }}>{t('menu6.edit_modal_title')}</h2>
              <button
                type="button"
                onClick={() => setShowEditModal(false)}
                style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: '4px' }}
              >
                <XCircle size={24} />
              </button>
            </div>

            <form onSubmit={handleUpdateUser} style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' }}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div>
                <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>{t('menu6.label_email')} ({isKo ? '로그인 ID' : 'Login ID'}) *</label>
                <CopyableField value={editUserForm.email}>
                  <input
                    type="email"
                    required
                    value={editUserForm.email}
                    onChange={e => setEditUserForm({ ...editUserForm, email: e.target.value })}
                    style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }}
                  />
                </CopyableField>
              </div>

              <div>
                <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>{t('menu6.label_username')} ({isKo ? '표시 이름/성명' : 'Display Name'})</label>
                <CopyableField value={editUserForm.username}>
                  <input
                    type="text"
                    value={editUserForm.username}
                    onChange={e => setEditUserForm({ ...editUserForm, username: e.target.value })}
                    placeholder={isKo ? '표시 이름(성명) 입력' : 'Enter display name'}
                    style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }}
                  />
                </CopyableField>
              </div>

              <div>
                <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>{t('menu6.label_role')} *</label>
                <select
                  required
                  value={editUserForm.role}
                  onChange={e => setEditUserForm({ ...editUserForm, role: e.target.value, dealer_company_id: '', department: '' })}
                  style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }}
                >
                  <option value="SCM_ADMIN">SCM_ADMIN</option>
                  <option value="RSM">RSM</option>
                  <option value="DEALER">DEALER</option>
                </select>
              </div>

              {editUserForm.role === 'DEALER' && (
                <div>
                  <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>{t('menu6.label_dealer')} *</label>
                  <select
                    required
                    value={editUserForm.dealer_company_id}
                    onChange={e => setEditUserForm({ ...editUserForm, dealer_company_id: e.target.value })}
                    style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }}
                  >
                    <option value="">-- {t('menu6.label_dealer')} --</option>
                    {dealers.map(d => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </select>
                </div>
              )}

              {['SCM_ADMIN', 'RSM'].includes(editUserForm.role) && (
                <div>
                  <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>{t('menu6.label_department')}</label>
                  <CopyableField value={editUserForm.department}>
                    <input
                      type="text"
                      value={editUserForm.department}
                      onChange={e => setEditUserForm({ ...editUserForm, department: e.target.value })}
                      style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }}
                    />
                  </CopyableField>
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', paddingTop: '8px', borderTop: '1px solid var(--border-color)' }}>
                <div>
                  <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{isKo ? '계정 상태' : 'Account Status'}</label>
                  <select
                    value={editUserForm.is_active ? 'active' : 'inactive'}
                    onChange={e => setEditUserForm({ ...editUserForm, is_active: e.target.value === 'active' })}
                    style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)' }}
                  >
                    <option value="active">{isKo ? 'Active (정상 활성)' : 'Active'}</option>
                    <option value="inactive">{isKo ? 'Inactive (로그인 차단)' : 'Inactive (Blocked)'}</option>
                  </select>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '9px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', fontSize: '0.83rem', cursor: 'pointer', fontWeight: 600 }}>
                    <input
                      type="checkbox"
                      checked={Boolean(editUserForm.reset_passkey)}
                      onChange={e => setEditUserForm({ ...editUserForm, reset_passkey: e.target.checked })}
                    />
                    <span>{isKo ? '패스키(2FA) 등록 초기화' : 'Reset Passkey (2FA)'}</span>
                  </label>
                </div>
              </div>

              </div>

              <div className="modal-footer" style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
                <button type="button" onClick={() => setShowEditModal(false)} className="btn btn-outline">{t('menu6.btn_cancel')}</button>
                <button type="submit" disabled={updatingUser} className="btn btn-primary">
                  {updatingUser ? '...' : t('menu6.btn_save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* GDPR Art. 17 계정 익명화 2차 이메일 확인 모달 */}
      {anonymizeTarget && (
        <div className="modal-overlay" onClick={closeAnonymizeModal}>
          <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: '520px' }}>
            <div className="modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ fontSize: '1.25rem', margin: 0, color: '#b91c1c', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <ShieldAlert size={22} />
                {isKo ? 'GDPR 퇴사자 계정 영구 익명화 (Art. 17)' : 'GDPR Permanent Account Anonymization (Art. 17)'}
              </h2>
              <button
                type="button"
                onClick={closeAnonymizeModal}
                style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: '4px' }}
              >
                <XCircle size={24} />
              </button>
            </div>

            <form onSubmit={handleAnonymizeUser} style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' }}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{
                  padding: '14px 16px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(220, 38, 38, 0.08)',
                  border: '1px solid rgba(220, 38, 38, 0.3)',
                  fontSize: '0.84rem',
                  color: '#7f1d1d',
                  lineHeight: 1.55
                }}>
                  {isKo ? (
                    <>
                      <strong>주의: 이 작업은 되돌릴 수 없습니다.</strong><br />
                      대상 계정의 이메일, 성명, 암호 해시, 패스키 식별자, 부서/권역 정보가 비식별 플레이스홀더(<code>anonymized_{anonymizeTarget.id}@deleted.invalid</code>, <code>Deleted User #{anonymizeTarget.id}</code>)로 영구 덮어쓰기됩니다.<br />
                      독일 상법(HGB § 257) 및 세법(AO § 147) 준수를 위해 발주(Order) 및 상태 이력(OrderStatusHistory) 레코드는 삭제되지 않고 안전하게 보존됩니다.
                    </>
                  ) : (
                    <>
                      <strong>Warning: This action is irreversible.</strong><br />
                      The target user&apos;s email, display name, password hash, passkey binding, department, and region will be permanently overwritten with non-identifiable placeholders (<code>anonymized_{anonymizeTarget.id}@deleted.invalid</code>, <code>Deleted User #{anonymizeTarget.id}</code>).<br />
                      Commercial order and status history records remain intact in accordance with HGB § 257 and AO § 147.
                    </>
                  )}
                </div>

                <div>
                  <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.88rem', color: 'var(--text-primary)', fontWeight: 600 }}>
                    {isKo
                      ? <>실수 방지를 위해 대상 이메일 주소(<strong>{anonymizeTarget.email}</strong>)를 정확히 입력해 주세요:</>
                      : <>Please type the exact email address (<strong>{anonymizeTarget.email}</strong>) to confirm:</>
                    }
                  </label>
                  <input
                    type="email"
                    required
                    value={anonymizeConfirmEmail}
                    onChange={(e) => setAnonymizeConfirmEmail(e.target.value)}
                    placeholder={anonymizeTarget.email}
                    autoComplete="off"
                    style={{
                      width: '100%',
                      padding: '10px 14px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-color)',
                      background: 'var(--bg-input)',
                      color: 'var(--text-primary)'
                    }}
                  />
                </div>
              </div>

              <div className="modal-footer" style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
                <button type="button" onClick={closeAnonymizeModal} className="btn btn-outline">
                  {t('menu6.btn_cancel')}
                </button>
                <button
                  type="submit"
                  disabled={
                    anonymizing ||
                    anonymizeConfirmEmail.trim().toLowerCase() !== String(anonymizeTarget.email || '').trim().toLowerCase()
                  }
                  style={{
                    padding: '9px 18px',
                    borderRadius: '8px',
                    border: 'none',
                    backgroundColor:
                      anonymizeConfirmEmail.trim().toLowerCase() === String(anonymizeTarget.email || '').trim().toLowerCase()
                        ? '#b91c1c'
                        : '#cbd5e1',
                    color: '#ffffff',
                    fontWeight: 700,
                    cursor:
                      anonymizeConfirmEmail.trim().toLowerCase() === String(anonymizeTarget.email || '').trim().toLowerCase()
                        ? 'pointer'
                        : 'not-allowed'
                  }}
                >
                  {anonymizing
                    ? (isKo ? '익명화 처리 중...' : 'Anonymizing...')
                    : (isKo ? '영구 GDPR 익명화 실행' : 'Confirm GDPR Anonymize')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
