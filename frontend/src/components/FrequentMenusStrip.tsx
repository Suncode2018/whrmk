import React, { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Pin, RotateCcw } from 'lucide-react';
import { MENU_GROUP_ORDER, NAV_ITEMS } from '../config/navItems';
import { useAuth } from '../context/AuthContext';
import {
  formatRelativeVisit,
  useFrequentMenus,
  type RankedNavItem,
} from '../hooks/useFrequentMenus';
import type { DashboardSummary } from '../types';
import { formatNumber } from '../utils/format';

interface MenuLauncherGridProps {
  summary?: DashboardSummary;
}

export const MenuLauncherGrid: React.FC<MenuLauncherGridProps> = ({ summary }) => {
  const navigate = useNavigate();
  const { user, isAdmin, can } = useAuth();

  const allowedMenus = useMemo(
    () =>
      NAV_ITEMS.filter(
        (item) =>
          item.to !== '/' && (item.adminOnly ? isAdmin : can(item.menuKey, 'read'))
      ),
    [isAdmin, can]
  );

  const { rankedMenus, togglePin, clearPins } = useFrequentMenus(
    user?.username,
    allowedMenus
  );

  if (rankedMenus.length === 0) {
    return (
      <div className="owui-card p-10 text-center text-xs text-neutral-500">
        ยังไม่มีเมนูที่ได้รับสิทธิ์เข้าใช้งาน
      </div>
    );
  }

  const rankedByPath = new Map(rankedMenus.map((m) => [m.to, m]));
  const pinnedMenus = rankedMenus.filter((m) => m.pinned);

  const groupedSections = MENU_GROUP_ORDER.map((group) => ({
    group,
    items: allowedMenus
      .filter((m) => m.group === group)
      .map((m) => rankedByPath.get(m.to))
      .filter((m): m is RankedNavItem => Boolean(m && !m.pinned)),
  })).filter((sec) => sec.items.length > 0);

  const getContextBadge = (to: string): { label: string; cls: string } | null => {
    if (!summary) return null;
    if (to === '/orders' && summary.urgent_backlog_count > 0) {
      return {
        label: `ด่วน ${formatNumber(summary.urgent_backlog_count)}`,
        cls: 'bg-red-500/15 text-red-700 dark:text-red-400',
      };
    }
    if (to === '/inventory') {
      const expiryAlerts = summary.near_expiry_count + summary.expired_count;
      if (expiryAlerts > 0) {
        return {
          label: `เตือน ${formatNumber(expiryAlerts)}`,
          cls:
            summary.expired_count > 0
              ? 'bg-red-500/15 text-red-700 dark:text-red-400'
              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
        };
      }
    }
    if (to === '/summary') {
      const totalAlerts =
        summary.near_expiry_count +
        summary.expired_count +
        summary.urgent_backlog_count;
      if (totalAlerts > 0) {
        return {
          label: `เตือน ${formatNumber(totalAlerts)}`,
          cls:
            summary.expired_count > 0 || summary.urgent_backlog_count > 0
              ? 'bg-red-500/15 text-red-700 dark:text-red-400'
              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
        };
      }
    }
    if (to === '/products' && summary.low_stock_count > 0) {
      return {
        label: `ต่ำ ${formatNumber(summary.low_stock_count)}`,
        cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
      };
    }
    return null;
  };

  const renderTile = (item: RankedNavItem) => {
    const Icon = item.icon;
    const badge = getContextBadge(item.to);
    const relVisit = formatRelativeVisit(item.lastUsedAt);
    const tooltip =
      item.count > 0
        ? `${item.label} — ${item.shortDesc} · ใช้ ${formatNumber(item.count)} ครั้ง${
            relVisit ? ` (${relVisit})` : ''
          }`
        : `${item.label} — ${item.shortDesc}`;

    return (
      <div
        key={item.to}
        className="group relative owui-card hover:border-neutral-300 dark:hover:border-white/20 hover:shadow-xs transition-all"
      >
        <button
          type="button"
          onClick={() => navigate(item.to)}
          title={tooltip}
          className="w-full h-full p-5 flex flex-col items-center justify-center text-center min-h-[126px] rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/20 dark:focus-visible:ring-white/25"
        >
          <div
            className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105 ${item.iconBg}`}
          >
            <Icon className="w-6 h-6" />
          </div>
          <div className="mt-3 text-[13px] font-semibold text-neutral-900 dark:text-neutral-100 leading-snug line-clamp-1">
            {item.label}
          </div>
          <div className="mt-0.5 text-[11px] text-neutral-400 dark:text-neutral-500 line-clamp-1">
            {item.shortDesc}
          </div>
        </button>

        {badge && (
          <span
            className={`pointer-events-none absolute top-2.5 left-2.5 px-2 py-0.5 rounded-full text-[10px] font-medium tabular-nums ${badge.cls}`}
          >
            {badge.label}
          </span>
        )}

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            togglePin(item.to);
          }}
          aria-label={
            item.pinned
              ? `ยกเลิกปักหมุด ${item.label}`
              : `ปักหมุด ${item.label}`
          }
          title={
            item.pinned
              ? `ปักหมุดลำดับที่ #${item.pinOrder ?? ''} — คลิกเพื่อยกเลิก`
              : 'ปักหมุดเมนูนี้ไว้ด้านบนสุด'
          }
          className={`absolute top-2.5 right-2.5 inline-flex items-center gap-0.5 rounded-lg transition-all ${
            item.pinned
              ? 'px-1.5 py-1 text-amber-600 dark:text-amber-400 bg-amber-500/10 opacity-100'
              : 'p-1.5 text-neutral-400 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-amber-500 hover:bg-amber-500/10 dark:hover:text-amber-400'
          }`}
        >
          <Pin className={`w-3 h-3 ${item.pinned ? 'fill-current' : ''}`} />
          {item.pinned && item.pinOrder !== null && (
            <span className="text-[10px] font-mono font-semibold tabular-nums leading-none">
              {item.pinOrder}
            </span>
          )}
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {pinnedMenus.length === 0 ? (
        <p className="text-xs text-neutral-400 dark:text-neutral-500 px-0.5">
          กดไอคอนเข็มหมุดบนการ์ดเพื่อปักเมนูที่ใช้ประจำไว้ด้านบนสุด (เรียงตามลำดับที่ปักก่อน → หลัง)
        </p>
      ) : (
        <section className="space-y-2.5" aria-label="ปักหมุด">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <div className="flex items-center gap-1.5">
              <Pin className="w-3.5 h-3.5 text-amber-500 fill-current" />
              <h3 className="text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                ปักหมุด
              </h3>
              <span className="text-[11px] font-mono tabular-nums text-neutral-400">
                ({pinnedMenus.length})
              </span>
            </div>
            <button
              type="button"
              onClick={clearPins}
              title="ล้างเมนูที่ปักหมุดทั้งหมด (คืนกลับเข้าหมวดเดิม)"
              className="inline-flex items-center gap-1 text-xs text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200 transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              <span>ล้างปักหมุด</span>
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
            {pinnedMenus.map(renderTile)}
          </div>
        </section>
      )}

      {groupedSections.map((sec) => (
        <section key={sec.group} className="space-y-2.5" aria-label={sec.group}>
          <div className="flex items-center gap-1.5 px-0.5">
            <h3 className="text-xs font-semibold text-neutral-600 dark:text-neutral-300">
              {sec.group}
            </h3>
            <span className="text-[11px] font-mono tabular-nums text-neutral-400">
              ({sec.items.length})
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
            {sec.items.map(renderTile)}
          </div>
        </section>
      ))}
    </div>
  );
};

export const FrequentMenusStrip = MenuLauncherGrid;
