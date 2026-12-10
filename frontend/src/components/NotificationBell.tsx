import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, Clock, ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getStoredToken, notificationsApi } from '../services/api';
import type { AppNotification } from '../types/api';
import { formatDateTime } from '../utils/format';

export const NotificationBell: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [checkingSla, setCheckingSla] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const isStaff = ['HOSPITAL_DESK', 'CLAIMS_REVIEWER', 'ADMIN'].includes(user?.role || '');

  const loadNotifications = useCallback(async () => {
    try {
      const res = await notificationsApi.list(25);
      setItems(res.items);
      setUnreadCount(res.unread_count);
    } catch {
      // Non-blocking header poll
    }
  }, []);

  useEffect(() => {
    loadNotifications();
    const token = getStoredToken();
    if (!token) return;

    const es = new EventSource(notificationsApi.getStreamUrl(token));
    es.addEventListener('notification', (event: MessageEvent) => {
      try {
        const incoming = JSON.parse(event.data) as AppNotification;
        setItems((prev) => [incoming, ...prev.filter((item) => item.id !== incoming.id)].slice(0, 25));
        setUnreadCount((count) => count + (incoming.is_read ? 0 : 1));
      } catch {
        loadNotifications();
      }
    });

    const interval = window.setInterval(loadNotifications, 45000);
    return () => {
      es.close();
      window.clearInterval(interval);
    };
  }, [loadNotifications]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleOpenItem = async (item: AppNotification) => {
    if (!item.is_read) {
      try {
        await notificationsApi.markRead(item.id);
        setItems((prev) => prev.map((n) => (n.id === item.id ? { ...n, is_read: true } : n)));
        setUnreadCount((count) => Math.max(0, count - 1));
      } catch {
        // Navigate regardless
      }
    }
    setOpen(false);
    if (item.claim_number) {
      navigate(`/claims/${encodeURIComponent(item.claim_number)}`);
    }
  };

  const handleMarkAllRead = async () => {
    await notificationsApi.markAllRead();
    setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
    setUnreadCount(0);
  };

  const handleCheckSla = async () => {
    setCheckingSla(true);
    try {
      await notificationsApi.checkSla();
      await loadNotifications();
    } finally {
      setCheckingSla(false);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={`Notifications (${unreadCount} unread)`}
        aria-expanded={open}
        className="relative rounded-xl border border-slate-200 bg-white p-2.5 text-slate-700 shadow-sm transition hover:border-sky-200 hover:bg-sky-50 hover:text-brand-ink"
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-50 mt-2 w-80 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:w-96">
          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3">
            <div>
              <p className="text-xs font-extrabold uppercase tracking-wider text-slate-900">
                Notifications
              </p>
              <p className="text-[11px] text-slate-600">{unreadCount} unread</p>
            </div>
            <div className="flex items-center gap-2">
              {isStaff && (
                <button
                  type="button"
                  onClick={handleCheckSla}
                  disabled={checkingSla}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                  title="Scan open claims for SLA breaches"
                >
                  <ShieldAlert className="h-3 w-3" />
                  {checkingSla ? 'Checking…' : 'Check SLA'}
                </button>
              )}
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                >
                  <CheckCheck className="h-3 w-3" />
                  Mark all
                </button>
              )}
            </div>
          </div>

          <div className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
            {items.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No notifications yet. Stage updates, queries, comments, and SLA alerts appear here in real time.
              </div>
            ) : (
              items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleOpenItem(item)}
                  className={`block w-full px-4 py-3 text-left transition hover:bg-sky-50 ${
                    item.is_read ? 'bg-white' : 'bg-sky-50/60'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-bold text-slate-900">{item.title}</p>
                    {!item.is_read && <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-blue-600" />}
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-slate-700">{item.message}</p>
                  <div className="mt-1.5 flex items-center gap-2 text-[10px] font-semibold text-slate-500">
                    <Clock className="h-3 w-3" />
                    <span>{formatDateTime(item.created_at)}</span>
                    {item.category === 'SLA_ESCALATION' && (
                      <span className="rounded bg-rose-100 px-1.5 py-0.5 text-rose-800">SLA Escalation</span>
                    )}
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
