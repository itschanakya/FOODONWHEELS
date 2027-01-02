import { apiFetch } from './api';

export interface ClientErrorLog {
  id: string;
  timestamp: string;
  source: 'react' | 'window' | 'promise' | 'manual';
  message: string;
  stack?: string;
  componentStack?: string;
  url?: string;
  userAgent?: string;
}

const LOCAL_ERROR_KEY = 'fow_client_error_logs';
const MAX_LOCAL_LOGS = 50;
let handlersInstalled = false;
let lastSentKey = '';
let lastSentAt = 0;

export function getLocalErrorLogs(): ClientErrorLog[] {
  try {
    const raw = localStorage.getItem(LOCAL_ERROR_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function clearLocalErrorLogs(): void {
  try {
    localStorage.removeItem(LOCAL_ERROR_KEY);
  } catch {
    // ignore
  }
}

export function logClientError(
  input: Omit<ClientErrorLog, 'id' | 'timestamp' | 'url' | 'userAgent'>
): void {
  const now = Date.now();
  const dedupKey = `${input.source}:${input.message}`;
  if (dedupKey === lastSentKey && now - lastSentAt < 3000) {
    return;
  }
  lastSentKey = dedupKey;
  lastSentAt = now;

  const entry: ClientErrorLog = {
    id: `err-${now}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date(now).toISOString(),
    source: input.source,
    message: String(input.message || 'Unknown error').slice(0, 500),
    stack: input.stack ? String(input.stack).slice(0, 2000) : undefined,
    componentStack: input.componentStack
      ? String(input.componentStack).slice(0, 1500)
      : undefined,
    url: typeof window !== 'undefined' ? window.location.href : undefined,
    userAgent:
      typeof navigator !== 'undefined'
        ? navigator.userAgent.slice(0, 180)
        : undefined,
  };

  try {
    const prev = getLocalErrorLogs();
    const next = [entry, ...prev].slice(0, MAX_LOCAL_LOGS);
    localStorage.setItem(LOCAL_ERROR_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }

  try {
    apiFetch('/api/client-errors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry),
    }).catch(() => {});
  } catch {
    // ignore network errors
  }
}

export function installGlobalErrorHandlers(): void {
  if (handlersInstalled || typeof window === 'undefined') return;
  handlersInstalled = true;

  window.addEventListener('error', (event) => {
    logClientError({
      source: 'window',
      message: event.message || 'Uncaught window error',
      stack: event.error?.stack || `${event.filename || ''}:${event.lineno || 0}:${event.colno || 0}`,
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const message =
      reason instanceof Error
        ? reason.message
        : typeof reason === 'string'
          ? reason
          : 'Unhandled promise rejection';
    logClientError({
      source: 'promise',
      message,
      stack: reason instanceof Error ? reason.stack : undefined,
    });
  });
}
