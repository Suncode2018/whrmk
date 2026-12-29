import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  GripVertical,
  Lock,
  Pin,
  RotateCcw,
  Unlock,
} from 'lucide-react';
import { MENU_GROUP_ORDER, NAV_ITEMS, renderMenuLabel } from '../config/navItems';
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

  const [isPinUnlocked, setIsPinUnlocked] = useState(false);
  const [draggingPath, setDraggingPath] = useState<string | null>(null);
  const [dragOverPath, setDragOverPath] = useState<string | null>(null);

  const { rankedMenus, togglePin, reorderPinned, movePinned, clearPins } =
    useFrequentMenus(user?.username, allowedMenus);

  const pinnedMenus = useMemo(
    () => rankedMenus.filter((m) => m.pinned),
    [rankedMenus]
  );

  useEffect(() => {
    if (pinnedMenus.length < 2 && isPinUnlocked) {
      setIsPinUnlocked(false);
    }
  }, [pinnedMenus.length, isPinUnlocked]);

  useEffect(() => {
    if (!isPinUnlocked) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsPinUnlocked(false);
        setDraggingPath(null);
        setDragOverPath(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPinUnlocked]);

  if (rankedMenus.length === 0) {
    return (
      <div className="owui-card p-10 text-center text-xs text-neutral-500">
        ยังไม่มีเมนูที่ได้รับสิทธิ์เข้าใช้งาน
      </div>
    );
  }

  const rankedByPath = new Map(rankedMenus.map((m) => [m.to, m]));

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

  const renderTile = (item: RankedNavItem, isPinnedSection = false) => {
    const Icon = item.icon;
    const badge = getContextBadge(item.to);
    const relVisit = formatRelativeVisit(item.lastUsedAt);
    const tooltip =
      item.count > 0
        ? `${item.label} — ${item.shortDesc} · ใช้ ${formatNumber(item.count)} ครั้ง${
            relVisit ? ` (${relVisit})` : ''
          }`
        : `${item.label} — ${item.shortDesc}`;

    const isDraggable = isPinnedSection && isPinUnlocked;
    const isDragging = draggingPath === item.to;
    const isDragOver = dragOverPath === item.to && draggingPath !== item.to;
    const pinIdx = isPinnedSection
      ? pinnedMenus.findIndex((p) => p.to === item.to)
      : -1;

    return (
      <div
        key={item.to}
        draggable={isDraggable}
        onDragStart={
          isDraggable
            ? (e) => {
                setDraggingPath(item.to);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', item.to);
              }
            : undefined
        }
        onDragOver={
          isDraggable
            ? (e) => {
                if (!draggingPath || draggingPath === item.to) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                setDragOverPath(item.to);
              }
            : undefined
        }
        onDragLeave={
          isDraggable
            ? () => {
                if (dragOverPath === item.to) setDragOverPath(null);
              }
            : undefined
        }
        onDrop={
          isDraggable
            ? (e) => {
                e.preventDefault();
                const from =
                  draggingPath || e.dataTransfer.getData('text/plain');
                if (from && from !== item.to) {
                  reorderPinned(from, item.to);
                }
                setDraggingPath(null);
                setDragOverPath(null);
              }
            : undefined
        }
        onDragEnd={
          isDraggable
            ? () => {
                setDraggingPath(null);
                setDragOverPath(null);
              }
            : undefined
        }
        className={`group relative owui-card transition-all ${
          isDraggable
            ? `cursor-grab active:cursor-grabbing border-dashed select-none ${
                isDragOver
                  ? 'border-orange-500 ring-2 ring-orange-500/45 bg-orange-500/10'
                  : 'border-orange-500/45 bg-orange-500/[0.03]'
              } ${isDragging ? 'opacity-45' : ''}`
            : 'hover:border-neutral-300 dark:hover:border-white/20 hover:shadow-xs'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            if (isDraggable) return;
            navigate(item.to);
          }}
          title={isDraggable ? 'ลากเพื่อสลับลำดับเมนู' : tooltip}
          className={`w-full h-full p-5 flex flex-col items-center justify-center text-center min-h-[126px] rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/20 dark:focus-visible:ring-white/25 ${
            isDraggable ? 'cursor-grab active:cursor-grabbing pb-8' : ''
          }`}
        >
          <div
            className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 transition-transform duration-150 ${
              isDraggable ? '' : 'group-hover:scale-105'
            } ${item.iconBg}`}
          >
            <Icon className="w-6 h-6" />
          </div>
          <div className="mt-3 text-[13px] font-semibold text-neutral-900 dark:text-neutral-100 leading-snug line-clamp-1">
            {renderMenuLabel(item.label)}
          </div>
          <div className="mt-0.5 text-[11px] text-neutral-400 dark:text-neutral-500 line-clamp-1">
            {item.shortDesc}
          </div>
        </button>

        {isDraggable ? (
          <span
            className="pointer-events-none absolute top-2.5 left-2.5 p-1 text-orange-600/80 dark:text-orange-400/80"
            aria-hidden="true"
          >
            <GripVertical className="w-3.5 h-3.5" />
          </span>
        ) : (
          badge && (
            <span
              className={`pointer-events-none absolute top-2.5 left-2.5 px-2 py-0.5 rounded-full text-[10px] font-medium tabular-nums ${badge.cls}`}
            >
              {badge.label}
            </span>
          )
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
              ? 'px-1.5 py-1 text-orange-600 dark:text-orange-400 bg-orange-500/10 opacity-100'
              : 'p-1.5 text-neutral-400 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-orange-500 hover:bg-orange-500/10 dark:hover:text-orange-400'
          }`}
        >
          <Pin className={`w-3 h-3 ${item.pinned ? 'fill-current' : ''}`} />
          {item.pinned && item.pinOrder !== null && (
            <span className="text-[10px] font-mono font-semibold tabular-nums leading-none">
              {item.pinOrder}
            </span>
          )}
        </button>

        {isDraggable && (
          <div className="absolute inset-x-0 bottom-2 flex items-center justify-center gap-2">
            <button
              type="button"
              disabled={pinIdx <= 0}
              onClick={(e) => {
                e.stopPropagation();
                movePinned(item.to, -1);
              }}
              title="เลื่อนไปทางซ้าย"
              className="rounded-md bg-white/90 dark:bg-[#2a2a2a] border border-orange-500/30 p-1 text-neutral-600 dark:text-neutral-300 hover:text-orange-700 disabled:opacity-30 disabled:pointer-events-none"
            >
              <ArrowLeft className="w-3 h-3" />
            </button>
            <button
              type="button"
              disabled={pinIdx >= pinnedMenus.length - 1}
              onClick={(e) => {
                e.stopPropagation();
                movePinned(item.to, 1);
              }}
              title="เลื่อนไปทางขวา"
              className="rounded-md bg-white/90 dark:bg-[#2a2a2a] border border-orange-500/30 p-1 text-neutral-600 dark:text-neutral-300 hover:text-orange-700 disabled:opacity-30 disabled:pointer-events-none"
            >
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        )}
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
              <Pin className="w-3.5 h-3.5 text-orange-500 fill-current" />
              <h3 className="text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                ปักหมุด
              </h3>
              <span className="text-[11px] font-mono tabular-nums text-neutral-400">
                ({pinnedMenus.length})
              </span>
            </div>
            <div className="flex items-center gap-2">
              {pinnedMenus.length >= 2 && (
                <button
                  type="button"
                  onClick={() => {
                    setIsPinUnlocked((prev) => !prev);
                    setDraggingPath(null);
                    setDragOverPath(null);
                  }}
                  title={
                    isPinUnlocked
                      ? 'ล็อกลำดับเมนู (หรือกด Esc)'
                      : 'ปลดล็อกเพื่อลากจัดเรียงลำดับเมนูที่ปักหมุด'
                  }
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium border transition-colors ${
                    isPinUnlocked
                      ? 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/35 hover:bg-orange-500/25'
                      : 'border-neutral-200/80 dark:border-white/10 text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
                  }`}
                >
                  {isPinUnlocked ? (
                    <>
                      <Unlock className="w-3 h-3" />
                      <span>ล็อกลำดับ</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-3 h-3" />
                      <span>จัดเรียง</span>
                    </>
                  )}
                </button>
              )}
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
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
            {pinnedMenus.map((item) => renderTile(item, true))}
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
            {sec.items.map((item) => renderTile(item, false))}
          </div>
        </section>
      ))}
    </div>
  );
};

export const FrequentMenusStrip = MenuLauncherGrid;
