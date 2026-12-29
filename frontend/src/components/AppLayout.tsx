import React, { useEffect, useMemo, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Droplet,
  GripVertical,
  Lock,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  Sun,
  Unlock,
} from 'lucide-react';
import { MENU_GROUP_ORDER, NAV_ITEMS, matchNavItem, renderMenuLabel } from '../config/navItems';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { recordMenuVisit, useFrequentMenus } from '../hooks/useFrequentMenus';

const TOP_SIDEBAR_COUNT = 6;

export const AppLayout: React.FC = () => {
  const { user, logout, isAdmin, can } = useAuth();
  const { theme, setTheme } = useTheme();
  const isBlue = theme === 'blue';
  const navigate = useNavigate();
  const location = useLocation();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [expandedGroup, setExpandedGroup] = useState<string | null>(null);
  const [isPinUnlocked, setIsPinUnlocked] = useState(false);
  const [draggingPath, setDraggingPath] = useState<string | null>(null);
  const [dragOverPath, setDragOverPath] = useState<string | null>(null);

  const visibleItems = useMemo(
    () =>
      NAV_ITEMS.filter((item) =>
        item.adminOnly ? isAdmin : can(item.menuKey, 'read')
      ),
    [isAdmin, can]
  );
  const homeItem = useMemo(
    () => visibleItems.find((i) => i.to === '/'),
    [visibleItems]
  );
  const allowedNonHome = useMemo(
    () => visibleItems.filter((i) => i.to !== '/'),
    [visibleItems]
  );

  const { rankedMenus, hasUsageHistory, togglePin, reorderPinned, movePinned } =
    useFrequentMenus(user?.username, allowedNonHome);

  const topMenus = useMemo(() => {
    const pinnedCount = rankedMenus.filter((m) => m.pinned).length;
    return rankedMenus.slice(0, Math.max(TOP_SIDEBAR_COUNT, pinnedCount));
  }, [rankedMenus]);
  const pinnedInTop = topMenus.filter((m) => m.pinned);
  const hasPinnedInTop = pinnedInTop.length > 0;

  const collapsibleGroups = useMemo(() => {
    const topPaths = new Set(topMenus.map((m) => m.to));
    return MENU_GROUP_ORDER.map((group) => ({
      group,
      items: allowedNonHome.filter(
        (item) => item.group === group && !topPaths.has(item.to)
      ),
    })).filter((g) => g.items.length > 0);
  }, [allowedNonHome, topMenus]);

  useEffect(() => {
    if (pinnedInTop.length < 2 && isPinUnlocked) {
      setIsPinUnlocked(false);
    }
  }, [pinnedInTop.length, isPinUnlocked]);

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

  const matchedNavItem = matchNavItem(location.pathname, visibleItems);
  const currentPage = matchedNavItem?.label || 'ระบบจัดการคลังสินค้า';
  const activeExtraItem =
    matchedNavItem &&
    matchedNavItem.to !== '/' &&
    !topMenus.some((m) => m.to === matchedNavItem.to)
      ? matchedNavItem
      : null;

  useEffect(() => {
    if (user?.username && matchedNavItem && matchedNavItem.to !== '/') {
      recordMenuVisit(user.username, matchedNavItem.to);
    }
  }, [location.pathname, user?.username, matchedNavItem]);

  useEffect(() => {
    if (!matchedNavItem || matchedNavItem.to === '/') return;
    const owner = collapsibleGroups.find((g) =>
      g.items.some((it) => it.to === matchedNavItem.to)
    );
    if (owner) {
      setExpandedGroup(owner.group);
    }
    // Auto-expand only on route change so manual collapse stays respected
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  const initials = (user?.full_name || user?.username || 'U')
    .slice(0, 2)
    .toUpperCase();

  const renderSidebarContent = (isMobile = false) => {
    const isCollapsed = isMobile ? false : collapsed;
    return (
      <div
        className={`flex flex-col h-full border-r select-none transition-colors ${
          isBlue
            ? 'bg-white border-slate-200/90'
            : 'bg-[#f9f9f9] dark:bg-[#0d0d0d] border-neutral-200/80 dark:border-white/[0.06]'
        }`}
      >
        {/* Open WebUI Top Brand & Collapse Bar */}
        <div
          className={`flex ${
            isCollapsed
              ? 'flex-col items-center gap-2 px-2 py-3'
              : 'items-center justify-between px-3 py-3'
          }`}
        >
          {isCollapsed ? (
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-white p-0.5 ring-1 ring-neutral-200/80 dark:ring-white/15 shadow-2xs shrink-0">
              <img
                src="/logo-rmk69.png"
                alt="WHRMK69"
                className="h-full w-full object-contain"
              />
            </div>
          ) : (
            <div className="flex items-center gap-2.5 px-1">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-white p-0.5 ring-1 ring-neutral-200/80 dark:ring-white/15 shadow-2xs shrink-0">
                <img
                  src="/logo-rmk69.png"
                  alt="WHRMK69"
                  className="h-full w-full object-contain"
                />
              </div>
              <div className="leading-tight">
                <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 tracking-tight">
                  WHRMK69
                </div>
                <div className="text-[11px] text-neutral-500 dark:text-neutral-500">
                  Warehouse OS
                </div>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={() => (isMobile ? setMobileOpen(false) : setCollapsed((c) => !c))}
            title={isCollapsed ? 'ขยายแถบเมนู' : 'พับแถบเมนู'}
            className="mx-auto md:mx-0 rounded-xl p-2 text-neutral-500 hover:text-neutral-900 hover:bg-neutral-200/70 dark:text-neutral-400 dark:hover:text-white dark:hover:bg-white/[0.07] transition-colors"
          >
            {isCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        {/* Smart Sidebar: Home Menu + Top 6 Frequent/Pinned + Active Extra */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-2 space-y-3">
          {homeItem && (
            <div className="space-y-0.5">
              {(() => {
                const HomeIcon = homeItem.icon;
                return (
                  <NavLink
                    to={homeItem.to}
                    end
                    onClick={() => isMobile && setMobileOpen(false)}
                    title={isCollapsed ? homeItem.label : undefined}
                    className={({ isActive }) =>
                      `flex items-center ${
                        isCollapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
                      } py-2 rounded-xl text-[13px] transition-colors ${
                        isActive
                          ? isBlue
                            ? 'bg-gradient-to-r from-[#1a73e8] to-[#2563eb] text-white font-semibold shadow-sm shadow-blue-500/25'
                            : 'bg-neutral-200/85 text-neutral-950 font-semibold dark:bg-[#262626] dark:text-white'
                          : isBlue
                          ? 'text-slate-600 hover:bg-blue-50/80 hover:text-blue-700'
                          : 'text-neutral-700 hover:bg-neutral-200/50 hover:text-neutral-950 dark:text-neutral-300 dark:hover:bg-white/[0.05] dark:hover:text-white'
                      }`
                    }
                  >
                    <HomeIcon className="w-4 h-4 shrink-0" />
                    {!isCollapsed && <span className="truncate">{homeItem.label}</span>}
                  </NavLink>
                );
              })()}
            </div>
          )}

          {topMenus.length > 0 && (
            <div>
              {!isCollapsed && (
                <div className="flex items-center justify-between px-2.5 pb-1">
                  <span className="text-[11px] font-medium text-neutral-400 dark:text-neutral-500">
                    {isPinUnlocked
                      ? 'ลากเพื่อจัดเรียง'
                      : hasPinnedInTop
                      ? 'ใช้บ่อย / ปักหมุด'
                      : hasUsageHistory
                      ? 'ใช้บ่อย'
                      : 'เมนูแนะนำ'}
                  </span>
                  {pinnedInTop.length >= 2 && (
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
                      aria-label={
                        isPinUnlocked ? 'ล็อกลำดับเมนู' : 'ปลดล็อกจัดเรียงเมนู'
                      }
                      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                        isPinUnlocked
                          ? 'bg-orange-500/15 text-orange-700 dark:text-orange-300 hover:bg-orange-500/25'
                          : 'text-neutral-400 hover:text-neutral-800 hover:bg-neutral-200/60 dark:hover:text-neutral-200 dark:hover:bg-white/[0.06]'
                      }`}
                    >
                      {isPinUnlocked ? (
                        <>
                          <Unlock className="w-3 h-3" />
                          <span>ล็อก</span>
                        </>
                      ) : (
                        <Lock className="w-3 h-3" />
                      )}
                    </button>
                  )}
                </div>
              )}
              <div className="space-y-0.5">
                {topMenus.map((item) => {
                  const Icon = item.icon;
                  if (isPinUnlocked && !isCollapsed && item.pinned) {
                    const pinIdx = pinnedInTop.findIndex((p) => p.to === item.to);
                    const isDragging = draggingPath === item.to;
                    const isDragOver =
                      dragOverPath === item.to && draggingPath !== item.to;

                    return (
                      <div
                        key={item.to}
                        draggable
                        onDragStart={(e) => {
                          setDraggingPath(item.to);
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', item.to);
                        }}
                        onDragOver={(e) => {
                          if (!draggingPath || draggingPath === item.to) return;
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'move';
                          setDragOverPath(item.to);
                        }}
                        onDragLeave={() => {
                          if (dragOverPath === item.to) setDragOverPath(null);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const from =
                            draggingPath || e.dataTransfer.getData('text/plain');
                          if (from && from !== item.to) {
                            reorderPinned(from, item.to);
                          }
                          setDraggingPath(null);
                          setDragOverPath(null);
                        }}
                        onDragEnd={() => {
                          setDraggingPath(null);
                          setDragOverPath(null);
                        }}
                        className={`flex items-center gap-1.5 px-2 py-1.5 rounded-xl text-[13px] cursor-grab active:cursor-grabbing border border-dashed transition-all select-none ${
                          isDragOver
                            ? 'border-orange-500 ring-2 ring-orange-500/40 bg-orange-500/10'
                            : 'border-orange-500/35 bg-orange-500/5 text-neutral-800 dark:text-neutral-200'
                        } ${isDragging ? 'opacity-45' : ''}`}
                      >
                        <GripVertical className="w-3.5 h-3.5 text-orange-600/70 dark:text-orange-400/70 shrink-0" />
                        <Icon className="w-3.5 h-3.5 shrink-0 opacity-80" />
                        <span className="truncate flex-1">{renderMenuLabel(item.label)}</span>
                        <div className="inline-flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            disabled={pinIdx <= 0}
                            onClick={(e) => {
                              e.stopPropagation();
                              movePinned(item.to, -1);
                            }}
                            title="เลื่อนขึ้น"
                            className="p-0.5 rounded hover:bg-orange-500/20 text-neutral-500 disabled:opacity-25 disabled:pointer-events-none"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={pinIdx >= pinnedInTop.length - 1}
                            onClick={(e) => {
                              e.stopPropagation();
                              movePinned(item.to, 1);
                            }}
                            title="เลื่อนลง"
                            className="p-0.5 rounded hover:bg-orange-500/20 text-neutral-500 disabled:opacity-25 disabled:pointer-events-none"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      onClick={() => isMobile && setMobileOpen(false)}
                      title={isCollapsed ? item.label : undefined}
                      className={({ isActive }) =>
                        `flex items-center ${
                          isCollapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
                        } py-1.5 rounded-xl text-[13px] transition-colors ${
                          isActive
                            ? isBlue
                              ? 'bg-gradient-to-r from-[#1a73e8] to-[#2563eb] text-white font-medium shadow-sm shadow-blue-500/25'
                              : 'bg-neutral-200/80 text-neutral-950 font-medium dark:bg-[#262626] dark:text-white'
                            : isBlue
                            ? 'text-slate-600 hover:bg-blue-50/80 hover:text-blue-700'
                            : 'text-neutral-600 hover:bg-neutral-200/50 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-white/[0.05] dark:hover:text-neutral-200'
                        }`
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <Icon className="w-4 h-4 shrink-0" />
                          {!isCollapsed && (
                            <>
                              <span className="truncate">{renderMenuLabel(item.label)}</span>
                              {item.pinned && (
                                <Pin
                                  className={`w-3 h-3 fill-current shrink-0 ml-auto ${
                                    isActive && isBlue
                                      ? 'text-orange-200'
                                      : 'text-orange-500'
                                  }`}
                                />
                              )}
                            </>
                          )}
                        </>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          )}

          {isCollapsed && activeExtraItem && (
            <div className="pt-2 border-t border-neutral-200/70 dark:border-white/[0.06]">
              {(() => {
                const ExtraIcon = activeExtraItem.icon;
                return (
                  <NavLink
                    to={activeExtraItem.to}
                    onClick={() => isMobile && setMobileOpen(false)}
                    title={activeExtraItem.label}
                    className={`flex items-center justify-center px-2 py-1.5 rounded-xl text-[13px] font-medium transition-colors ${
                      isBlue
                        ? 'bg-gradient-to-r from-[#1a73e8] to-[#2563eb] text-white shadow-sm shadow-blue-500/25'
                        : 'bg-neutral-200/80 text-neutral-950 dark:bg-[#262626] dark:text-white'
                    }`}
                  >
                    <ExtraIcon className="w-4 h-4 shrink-0" />
                  </NavLink>
                );
              })()}
            </div>
          )}

          {!isCollapsed && collapsibleGroups.length > 0 && (
            <div
              className={`pt-2 mt-1 border-t space-y-1 ${
                isBlue
                  ? 'border-slate-200/90'
                  : 'border-neutral-200/70 dark:border-white/[0.06]'
              }`}
            >
              {collapsibleGroups.map((sec) => {
                const isOpen = expandedGroup === sec.group;
                const hasActiveChild = Boolean(
                  matchedNavItem &&
                    sec.items.some((it) => it.to === matchedNavItem.to)
                );
                return (
                  <div key={sec.group} className="space-y-0.5">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() =>
                        setExpandedGroup((prev) =>
                          prev === sec.group ? null : sec.group
                        )
                      }
                      className={`w-full flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-medium transition-colors ${
                        hasActiveChild && !isOpen
                          ? isBlue
                            ? 'text-blue-700 bg-blue-50/70'
                            : 'text-neutral-900 bg-neutral-200/60 dark:text-white dark:bg-white/[0.07]'
                          : isBlue
                          ? 'text-slate-500 hover:bg-blue-50/60 hover:text-blue-700'
                          : 'text-neutral-500 hover:bg-neutral-200/50 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-white/[0.05] dark:hover:text-neutral-200'
                      }`}
                    >
                      {isOpen ? (
                        <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-75" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-75" />
                      )}
                      <span className="truncate">{sec.group}</span>
                      {hasActiveChild && !isOpen && (
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            isBlue
                              ? 'bg-[#1a73e8]'
                              : 'bg-neutral-800 dark:bg-neutral-200'
                          }`}
                        />
                      )}
                      <span className="ml-auto text-[10px] opacity-70 tabular-nums">
                        ({sec.items.length})
                      </span>
                    </button>

                    {isOpen && (
                      <div className="space-y-0.5 pl-2">
                        {sec.items.map((item) => {
                          const Icon = item.icon;
                          return (
                            <NavLink
                              key={item.to}
                              to={item.to}
                              onClick={() => isMobile && setMobileOpen(false)}
                              className={({ isActive }) =>
                                `group flex items-center gap-2.5 px-3 py-1.5 rounded-xl text-[13px] transition-colors ${
                                  isActive
                                    ? isBlue
                                      ? 'bg-gradient-to-r from-[#1a73e8] to-[#2563eb] text-white font-medium shadow-sm shadow-blue-500/25'
                                      : 'bg-neutral-200/80 text-neutral-950 font-medium dark:bg-[#262626] dark:text-white'
                                    : isBlue
                                    ? 'text-slate-600 hover:bg-blue-50/80 hover:text-blue-700'
                                    : 'text-neutral-600 hover:bg-neutral-200/50 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-white/[0.05] dark:hover:text-neutral-200'
                                }`
                              }
                            >
                              {({ isActive }) => (
                                <>
                                  <Icon className="w-4 h-4 shrink-0" />
                                  <span className="truncate">{renderMenuLabel(item.label)}</span>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      togglePin(item.to);
                                    }}
                                    title="ปักหมุดไว้ด้านบน"
                                    aria-label={`ปักหมุด ${item.label}`}
                                    className={`ml-auto p-0.5 rounded opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity ${
                                      isActive && isBlue
                                        ? 'text-white/80 hover:text-orange-200'
                                        : 'text-neutral-400 hover:text-orange-500'
                                    }`}
                                  >
                                    <Pin className="w-3 h-3" />
                                  </button>
                                </>
                              )}
                            </NavLink>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </nav>

        {/* Minimal Bottom User Dock */}
        <div
          className={`p-2.5 border-t ${
            isBlue
              ? 'border-slate-200/90'
              : 'border-neutral-200/80 dark:border-white/[0.06]'
          }`}
        >
          <div
            className={`flex items-center ${
              isCollapsed ? 'justify-center p-1.5' : 'justify-between px-2.5 py-2'
            } rounded-xl ${
              isBlue
                ? 'bg-slate-100/90'
                : 'bg-neutral-200/40 dark:bg-white/[0.03]'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                  isBlue
                    ? 'bg-[#1a73e8] text-white'
                    : 'bg-neutral-800 text-white dark:bg-neutral-200 dark:text-neutral-900'
                }`}
              >
                {initials}
              </div>
              {!isCollapsed && (
                <div className="min-w-0">
                  <div className="text-xs font-medium text-neutral-900 dark:text-neutral-100 truncate">
                    {user?.full_name}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-neutral-500 dark:text-neutral-400 font-mono">
                      @{user?.username}
                    </span>
                    <span
                      className={`text-[10px] px-1.5 py-0.2 rounded-full font-medium ${
                        isAdmin
                          ? isBlue
                            ? 'bg-[#1a73e8] text-white'
                            : 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950'
                          : 'bg-neutral-200 text-neutral-700 dark:bg-white/10 dark:text-neutral-300'
                      }`}
                    >
                      {isAdmin ? 'Admin' : 'Staff'}
                    </span>
                  </div>
                </div>
              )}
            </div>
            {!isCollapsed && (
              <button
                type="button"
                onClick={() => {
                  logout();
                  navigate('/login', { replace: true });
                }}
                title="ออกจากระบบ"
                className="rounded-lg p-1.5 text-neutral-500 hover:text-red-500 hover:bg-red-500/10 transition-colors"
              >
                <LogOut className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      className={`flex h-screen w-full overflow-hidden transition-colors ${
        isBlue ? 'bg-[#eef3f9]' : 'bg-white dark:bg-[#171717]'
      }`}
    >
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden md:block shrink-0 transition-all duration-200 ${
          collapsed ? 'w-[64px]' : 'w-[228px]'
        }`}
      >
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 w-[228px] h-full">
            {renderSidebarContent(true)}
          </div>
        </div>
      )}

      {/* Main Open WebUI Workspace */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Clean Minimal Top Header */}
        <header
          className={`h-14 shrink-0 flex items-center justify-between px-4 md:px-6 border-b backdrop-blur-md transition-colors ${
            isBlue
              ? 'border-slate-200/90 bg-white/90'
              : 'border-neutral-200/70 dark:border-white/[0.06] bg-white/80 dark:bg-[#171717]/80'
          }`}
        >
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="md:hidden rounded-xl p-2 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-white/[0.07]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-sm md:text-base font-semibold text-neutral-900 dark:text-neutral-100 tracking-tight">
              {renderMenuLabel(currentPage)}
            </h1>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('/products', { state: { focusSearch: Date.now() } })}
              className="hidden sm:inline-flex items-center gap-2 rounded-full bg-neutral-100 dark:bg-[#212121] border border-neutral-200/80 dark:border-white/[0.08] px-3.5 py-1.5 text-xs text-neutral-500 dark:text-neutral-400 hover:border-neutral-300 dark:hover:border-white/20 transition-colors"
            >
              <span>ค้นหา SKU / ชื่อย่อ / บาร์โค้ด</span>
              <kbd className="rounded bg-white dark:bg-white/10 px-1.5 py-0.5 font-mono text-[10px]">
                SKU
              </kbd>
            </button>
            <div
              className={`inline-flex items-center rounded-xl p-0.5 border ${
                isBlue
                  ? 'bg-slate-100 border-slate-200'
                  : 'bg-neutral-100 border-neutral-200/80 dark:bg-[#212121] dark:border-white/[0.08]'
              }`}
              role="group"
              aria-label="เลือกธีมหน้าจอ"
            >
              <button
                type="button"
                onClick={() => setTheme('light')}
                title="Light Mode"
                aria-label="Light Mode"
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition-all ${
                  theme === 'light'
                    ? 'bg-white text-neutral-900 shadow-2xs'
                    : 'text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">Light</span>
              </button>
              <button
                type="button"
                onClick={() => setTheme('blue')}
                title="Blue Theme"
                aria-label="Blue Theme"
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition-all ${
                  theme === 'blue'
                    ? 'bg-[#1a73e8] text-white shadow-2xs'
                    : 'text-neutral-500 hover:text-blue-600 dark:text-neutral-400 dark:hover:text-blue-300'
                }`}
              >
                <Droplet className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">Blue</span>
              </button>
              <button
                type="button"
                onClick={() => setTheme('dark')}
                title="Dark Mode"
                aria-label="Dark Mode"
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition-all ${
                  theme === 'dark'
                    ? 'bg-[#333] text-white shadow-2xs'
                    : 'text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">Dark</span>
              </button>
            </div>
          </div>
        </header>

        {/* Scrollable Content Workspace */}
        <main className="flex-1 overflow-y-auto p-4 md:p-6">
          <div className="mx-auto max-w-7xl">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
};
