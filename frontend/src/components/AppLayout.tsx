import React, { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeftRight,
  Boxes,
  Building2,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Sun,
  Truck,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

interface NavItem {
  to: string;
  label: string;
  icon: React.FC<{ className?: string }>;
  adminOnly?: boolean;
  group: string;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'ภาพรวมคลังสินค้า', icon: LayoutDashboard, group: 'ปฏิบัติการ (Operations)' },
  { to: '/operations', label: 'รับเข้า / เบิกออก / โอนย้าย', icon: ArrowLeftRight, group: 'ปฏิบัติการ (Operations)' },
  { to: '/inventory', label: 'ยอดสต็อกตามคลัง & ล็อต', icon: Boxes, group: 'ปฏิบัติการ (Operations)' },
  { to: '/ledger', label: 'ประวัติความเคลื่อนไหว', icon: History, group: 'ปฏิบัติการ (Operations)' },
  { to: '/products', label: 'สินค้า & บาร์โค้ด', icon: Package, group: 'ข้อมูลหลัก (Master Data)' },
  { to: '/warehouses', label: 'คลัง & โซนชั้นวาง', icon: Building2, group: 'ข้อมูลหลัก (Master Data)' },
  { to: '/suppliers', label: 'คู่ค้า (Suppliers)', icon: Truck, group: 'ข้อมูลหลัก (Master Data)' },
  { to: '/users', label: 'ผู้ใช้งานระบบ', icon: Users, adminOnly: true, group: 'ระบบ (System)' },
];

export const AppLayout: React.FC = () => {
  const { user, logout, isAdmin } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const visibleItems = NAV_ITEMS.filter((item) => !item.adminOnly || isAdmin);
  const groups = Array.from(new Set(visibleItems.map((i) => i.group)));

  const currentPage =
    visibleItems.find((i) =>
      i.to === '/' ? location.pathname === '/' : location.pathname.startsWith(i.to)
    )?.label || 'ระบบจัดการคลังสินค้า';

  const initials = (user?.full_name || user?.username || 'U')
    .slice(0, 2)
    .toUpperCase();

  const renderSidebarContent = (isMobile = false) => {
    const isCollapsed = isMobile ? false : collapsed;
    return (
      <div className="flex flex-col h-full bg-[#f9f9f9] dark:bg-[#0d0d0d] border-r border-neutral-200/80 dark:border-white/[0.06] select-none">
        {/* Open WebUI Top Brand & Collapse Bar */}
        <div className="flex items-center justify-between px-3 py-3">
          {!isCollapsed && (
            <div className="flex items-center gap-2.5 px-1.5">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-neutral-900 text-white dark:bg-white dark:text-neutral-950 font-bold text-xs tracking-tight">
                WH
              </div>
              <div className="leading-tight">
                <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                  WHRMK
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

        {/* Open WebUI "New Chat"-style Quick Stock Operation Pill */}
        <div className="px-2.5 pb-2">
          <button
            type="button"
            onClick={() => {
              navigate('/operations');
              if (isMobile) setMobileOpen(false);
            }}
            className={`w-full flex items-center ${
              isCollapsed ? 'justify-center px-2' : 'justify-between px-3'
            } py-2.5 rounded-xl bg-white dark:bg-[#1a1a1a] hover:bg-neutral-200/60 dark:hover:bg-[#242424] border border-neutral-200/80 dark:border-white/[0.08] text-sm font-medium text-neutral-900 dark:text-neutral-100 transition-colors shadow-2xs`}
            title="ทำรายการสต็อกใหม่"
          >
            <span className="flex items-center gap-2.5">
              <Plus className="w-4 h-4 shrink-0" />
              {!isCollapsed && <span>ทำรายการสต็อกใหม่</span>}
            </span>
            {!isCollapsed && (
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-md bg-neutral-100 dark:bg-white/[0.07] text-neutral-500 dark:text-neutral-400">
                IN/OUT
              </span>
            )}
          </button>
        </div>

        {/* Grouped Navigation Items */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-2 space-y-4">
          {groups.map((group) => (
            <div key={group}>
              {!isCollapsed && (
                <div className="px-2.5 pb-1.5 text-[11px] font-medium text-neutral-400 dark:text-neutral-500">
                  {group}
                </div>
              )}
              <div className="space-y-0.5">
                {visibleItems
                  .filter((i) => i.group === group)
                  .map((item) => {
                    const Icon = item.icon;
                    return (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        end={item.to === '/'}
                        onClick={() => isMobile && setMobileOpen(false)}
                        title={isCollapsed ? item.label : undefined}
                        className={({ isActive }) =>
                          `flex items-center ${
                            isCollapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
                          } py-2 rounded-xl text-sm transition-colors ${
                            isActive
                              ? 'bg-neutral-200/80 text-neutral-950 font-medium dark:bg-[#262626] dark:text-white'
                              : 'text-neutral-600 hover:bg-neutral-200/50 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-white/[0.05] dark:hover:text-neutral-200'
                          }`
                        }
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        {!isCollapsed && <span className="truncate">{item.label}</span>}
                      </NavLink>
                    );
                  })}
              </div>
            </div>
          ))}
        </nav>

        {/* Open WebUI Bottom User Profile & Theme Dock */}
        <div className="p-2.5 border-t border-neutral-200/80 dark:border-white/[0.06] space-y-1">
          <button
            type="button"
            onClick={toggleTheme}
            title={theme === 'dark' ? 'สลับเป็นโหมดสว่าง' : 'สลับเป็นโหมดมืด'}
            className={`w-full flex items-center ${
              isCollapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
            } py-2 rounded-xl text-xs text-neutral-600 hover:bg-neutral-200/60 dark:text-neutral-400 dark:hover:bg-white/[0.06] transition-colors`}
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 shrink-0 text-amber-400" />
            ) : (
              <Moon className="w-4 h-4 shrink-0 text-neutral-700" />
            )}
            {!isCollapsed && (
              <span>{theme === 'dark' ? 'โหมดสว่าง (Light Theme)' : 'โหมดมืด (Open WebUI Dark)'}</span>
            )}
          </button>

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
          collapsed ? 'w-[68px]' : 'w-[260px]'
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
          <div className="relative z-10 w-[260px] h-full">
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
              onClick={() => navigate('/products')}
              className="hidden sm:inline-flex items-center gap-2 rounded-full bg-neutral-100 dark:bg-[#212121] border border-neutral-200/80 dark:border-white/[0.08] px-3.5 py-1.5 text-xs text-neutral-500 dark:text-neutral-400 hover:border-neutral-300 dark:hover:border-white/20 transition-colors"
            >
              <span>ค้นหา SKU / สแกนบาร์โค้ด</span>
              <kbd className="rounded bg-white dark:bg-white/10 px-1.5 py-0.5 font-mono text-[10px]">
                SKU
              </kbd>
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
