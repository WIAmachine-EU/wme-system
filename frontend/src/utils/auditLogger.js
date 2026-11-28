// BDSG § 26 / GDPR Art. 5 (1) (e) — 90-day security log retention & PII minimization
const AUDIT_RETENTION_DAYS = 90;
const AUDIT_RETENTION_MS = AUDIT_RETENTION_DAYS * 24 * 60 * 60 * 1000;
const MAX_LOCAL_AUDIT_LOGS = 100;

function maskIdentifier(user) {
  const raw = String(user || 'unknown').trim();
  if (!raw || raw.toLowerCase() === 'unknown') return 'unknown';
  const atIdx = raw.indexOf('@');
  if (atIdx > 0) {
    const local = raw.slice(0, atIdx);
    const domain = raw.slice(atIdx + 1);
    const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
    return `${visible}***@${domain}`;
  }
  return raw;
}

function pruneExpiredLogs(logs, nowMs = Date.now()) {
  if (!Array.isArray(logs)) return [];
  return logs.filter((entry) => {
    if (!entry) return false;
    const ts = entry.ts
      ? Number(entry.ts)
      : (entry.time ? Date.parse(String(entry.time).replace(' ', 'T')) : NaN);
    if (Number.isNaN(ts)) return true;
    return nowMs - ts <= AUDIT_RETENTION_MS;
  });
}

export const addAuditLog = (action, user, status) => {
  try {
    const now = new Date();
    const nowMs = now.getTime();
    const existing = JSON.parse(localStorage.getItem('auditLogs') || '[]');
    const logs = pruneExpiredLogs(existing, nowMs);

    const pad = (n) => n.toString().padStart(2, '0');
    const time = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;

    const newLog = {
      id: nowMs + Math.floor(Math.random() * 1000),
      ts: nowMs,
      action,
      user: maskIdentifier(user),
      ip: 'Server-Logged',
      time,
      status
    };

    logs.unshift(newLog);
    if (logs.length > MAX_LOCAL_AUDIT_LOGS) {
      logs.length = MAX_LOCAL_AUDIT_LOGS;
    }

    localStorage.setItem('auditLogs', JSON.stringify(logs));
  } catch (_err) {
    // Ignore storage quota / private mode failures safely
  }
};

export const getAuditLogs = () => {
  try {
    const raw = JSON.parse(localStorage.getItem('auditLogs') || '[]');
    const pruned = pruneExpiredLogs(raw);
    if (pruned.length !== raw.length) {
      localStorage.setItem('auditLogs', JSON.stringify(pruned));
    }
    return pruned;
  } catch (_err) {
    return [];
  }
};
