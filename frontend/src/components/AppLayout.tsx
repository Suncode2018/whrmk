import React, { useEffect, useMemo, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  Sun,
} from 'lucide-react';
import { NAV_ITEMS, matchNavItem } from '../config/navItems';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { recordMenuVisit, useFrequentMenus } from '../hooks/useFrequentMenus';

const TOP_SIDEBAR_COUNT = 6;

export const AppLayout: React.FC = () => {
  const { user, logout, isAdmin, can } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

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

  const { rankedMenus, hasUsageHistory } = useFrequentMenus(
    user?.username,
    allowedNonHome
  );

  const topMenus = rankedMenus.slice(0, TOP_SIDEBAR_COUNT);
  const hasPinnedInTop = topMenus.some((m) => m.pinned);
  const hiddenCount = Math.max(0, rankedMenus.length - topMenus.length);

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

  const initials = (user?.full_name || user?.username || 'U')
    .slice(0, 2)
    .toUpperCase();

  const renderSidebarContent = (isMobile = false) => {
    const isCollapsed = isMobile ? false : collapsed;
    return (
      <div className="flex flex-col h-full bg-[#f9f9f9] dark:bg-[#0d0d0d] border-r border-neutral-200/80 dark:border-white/[0.06] select-none">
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
                          ? 'bg-neutral-200/85 text-neutral-950 font-semibold dark:bg-[#262626] dark:text-white'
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
                <div className="px-2.5 pb-1 text-[11px] font-medium text-neutral-400 dark:text-neutral-500">
                  {hasPinnedInTop
                    ? 'ใช้บ่อย / ปักหมุด'
                    : hasUsageHistory
                    ? 'ใช้บ่อย'
                    : 'เมนูแนะนำ'}
                </div>
              )}
              <div className="space-y-0.5">
                {topMenus.map((item) => {
                  const Icon = item.icon;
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
                            ? 'bg-neutral-200/80 text-neutral-950 font-medium dark:bg-[#262626] dark:text-white'
                            : 'text-neutral-600 hover:bg-neutral-200/50 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-white/[0.05] dark:hover:text-neutral-200'
                        }`
                      }
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      {!isCollapsed && (
                        <>
                          <span className="truncate">{item.label}</span>
                          {item.pinned && (
                            <Pin className="w-3 h-3 text-amber-500 fill-current shrink-0 ml-auto" />
                          )}
                        </>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          )}

          {activeExtraItem && (
            <div className="pt-2 border-t border-neutral-200/70 dark:border-white/[0.06]">
              {!isCollapsed && (
                <div className="px-2.5 pb-1 text-[11px] font-medium text-neutral-400 dark:text-neutral-500">
                  กำลังใช้งาน
                </div>
              )}
              {(() => {
                const ExtraIcon = activeExtraItem.icon;
                return (
                  <NavLink
                    to={activeExtraItem.to}
                    onClick={() => isMobile && setMobileOpen(false)}
                    title={isCollapsed ? activeExtraItem.label : undefined}
                    className={`flex items-center ${
                      isCollapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
                    } py-1.5 rounded-xl text-[13px] bg-neutral-200/80 text-neutral-950 font-medium dark:bg-[#262626] dark:text-white transition-colors`}
                  >
                    <ExtraIcon className="w-4 h-4 shrink-0" />
                    {!isCollapsed && (
                      <span className="truncate">{activeExtraItem.label}</span>
                    )}
                  </NavLink>
                );
              })()}
            </div>
          )}

          {!isCollapsed && hiddenCount > 0 && homeItem && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => {
                  if (isMobile) setMobileOpen(false);
                  navigate(homeItem.to);
                }}
                className="w-full text-left px-3 py-1.5 rounded-xl text-[11px] font-medium text-neutral-400 hover:text-neutral-900 hover:bg-neutral-200/50 dark:text-neutral-500 dark:hover:text-neutral-200 dark:hover:bg-white/[0.05] transition-colors"
              >
                ดูเมนูทั้งหมด ({rankedMenus.length}) →
              </button>
            </div>
          )}
        </nav>

        {/* Minimal Bottom User Dock */}
        <div className="p-2.5 border-t border-neutral-200/80 dark:border-white/[0.06]">
          <div
            className={`flex items-center ${
              isCollapsed ? 'justify-center p-1.5' : 'justify-between px-2.5 py-2'
            } rounded-xl bg-neutral-200/40 dark:bg-white/[0.03]`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-neutral-800 text-white dark:bg-neutral-200 dark:text-neutral-900 text-xs font-semibold">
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
                          ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950'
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
                onClick={logout}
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
    <div className="flex h-screen w-full overflow-hidden bg-white dark:bg-[#171717]">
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
        <header className="h-14 shrink-0 flex items-center justify-between px-4 md:px-6 border-b border-neutral-200/70 dark:border-white/[0.06] bg-white/80 dark:bg-[#171717]/80 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="md:hidden rounded-xl p-2 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-white/[0.07]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-sm md:text-base font-semibold text-neutral-900 dark:text-neutral-100 tracking-tight">
              {currentPage}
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
            <button
              type="button"
              onClick={toggleTheme}
              title={theme === 'dark' ? 'สลับเป็นโหมดสว่าง' : 'สลับเป็นโหมดมืด'}
              className="rounded-xl p-2 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-white/[0.07] transition-colors"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>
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
