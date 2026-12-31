import React from 'react';
import {
  ArrowDownToLine,
  ArrowLeftRight,
  BarChart3,
  Boxes,
  Building2,
  CalendarRange,
  ClipboardCheck,
  ClipboardList,
  Factory,
  History,
  LayoutGrid,
  Link2,
  Package,
  PackageCheck,
  PackageOpen,
  Send,
  Store,
  Truck,
  Undo2,
  Users,
} from 'lucide-react';
import type { MenuKey } from '../types';

export interface NavItem {
  menuKey: MenuKey;
  to: string;
  label: string;
  shortDesc: string;
  icon: React.FC<{ className?: string }>;
  iconBg: string;
  adminOnly?: boolean;
  group: string;
  defaultRank: number;
}

export const MENU_GROUP_ORDER = ['งานคลัง', 'รายงาน', 'ข้อมูลหลัก'] as const;

export const NAV_ITEMS: NavItem[] = [
  // งานคลัง (Flow: เข้า → จัดเก็บ → ออก → โอนย้าย → คืน/กักกัน → นับสต็อก)
  {
    menuKey: 'dashboard',
    to: '/',
    label: 'เมนู',
    shortDesc: 'ศูนย์รวมเมนูคลังสินค้า',
    icon: LayoutGrid,
    iconBg: 'bg-neutral-200/70 text-neutral-700 dark:bg-white/10 dark:text-neutral-300',
    group: 'งานคลัง',
    defaultRank: 99,
  },
  {
    menuKey: 'receiving',
    to: '/receiving',
    label: 'รับเข้า',
    shortDesc: 'รับ RM/PK/FG ลง Lot · MFG · EXP',
    icon: ArrowDownToLine,
    iconBg: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    group: 'งานคลัง',
    defaultRank: 1,
  },
  {
    menuKey: 'putaway',
    to: '/putaway',
    label: 'จัดเก็บ',
    shortDesc: 'ย้ายของจากจุดรับเข้าขึ้นชั้นวาง',
    icon: PackageCheck,
    iconBg: 'bg-teal-500/10 text-teal-600 dark:text-teal-400',
    group: 'งานคลัง',
    defaultRank: 2,
  },
  {
    menuKey: 'orders',
    to: '/production-plans',
    label: 'แผนการผลิต',
    shortDesc: 'วางแผน RM/PK/FG · เช็กสต็อกพร้อมผลิต',
    icon: CalendarRange,
    iconBg: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400',
    group: 'งานคลัง',
    defaultRank: 3,
  },
  {
    menuKey: 'production_issue',
    to: '/production-issue',
    label: 'เบิกผลิต',
    shortDesc: 'เบิก RM/PK เข้าไลน์ผลิตตาม FEFO',
    icon: Factory,
    iconBg: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
    group: 'งานคลัง',
    defaultRank: 3,
  },
  {
    menuKey: 'outsource_issue',
    to: '/outsource-issue',
    label: 'เบิกจ้างผลิต',
    shortDesc: 'เบิก RM/PK ส่งบริษัทข้างนอกผลิต',
    icon: PackageOpen,
    iconBg: 'bg-orange-500/10 text-orange-600 dark:text-orange-400',
    group: 'งานคลัง',
    defaultRank: 4,
  },
  {
    menuKey: 'dispatch',
    to: '/dispatch',
    label: 'จัดส่ง',
    shortDesc: 'จ่าย FG ส่งลูกค้าตาม FIFO / FEFO',
    icon: Send,
    iconBg: 'bg-sky-500/10 text-sky-600 dark:text-sky-400',
    group: 'งานคลัง',
    defaultRank: 5,
  },
  {
    menuKey: 'transfer',
    to: '/transfer',
    label: 'โอนย้าย',
    shortDesc: 'ย้ายชั้นวาง · ย้ายคลัง · รวมพาเลท',
    icon: ArrowLeftRight,
    iconBg: 'bg-sky-500/10 text-sky-600 dark:text-sky-400',
    group: 'งานคลัง',
    defaultRank: 6,
  },
  {
    menuKey: 'returns',
    to: '/returns',
    label: 'รับคืน / กักกัน',
    shortDesc: 'รับคืนจากไลน์ผลิต · ย้ายเข้ากักกัน',
    icon: Undo2,
    iconBg: 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
    group: 'งานคลัง',
    defaultRank: 8,
  },
  {
    menuKey: 'cycle_count',
    to: '/cycle-count',
    label: 'นับสต็อก / ปรับยอด',
    shortDesc: 'ตรวจนับจริง · ปรับยอดสต็อก',
    icon: ClipboardCheck,
    iconBg: 'bg-purple-500/10 text-purple-600 dark:text-purple-400',
    adminOnly: true,
    group: 'งานคลัง',
    defaultRank: 9,
  },

  // รายงาน
  {
    menuKey: 'summary',
    to: '/summary',
    label: 'สรุปสถานะคลัง',
    shortDesc: 'KPI · สต็อกต่ำ · Lot ใกล้หมดอายุ',
    icon: BarChart3,
    iconBg: 'bg-neutral-200/70 text-neutral-700 dark:bg-white/10 dark:text-neutral-300',
    group: 'รายงาน',
    defaultRank: 7,
  },
  {
    menuKey: 'orders',
    to: '/orders',
    label: 'งานค้างส่ง',
    shortDesc: 'ติดตามแผนผลิต & งานด่วน',
    icon: ClipboardList,
    iconBg: 'bg-red-500/10 text-red-600 dark:text-red-400',
    group: 'รายงาน',
    defaultRank: 10,
  },
  {
    menuKey: 'inventory',
    to: '/inventory',
    label: 'ยอดสต็อก',
    shortDesc: 'คงเหลือแยกคลัง / ชั้นวาง / Lot',
    icon: Boxes,
    iconBg: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
    group: 'รายงาน',
    defaultRank: 5,
  },
  {
    menuKey: 'ledger',
    to: '/ledger',
    label: 'ประวัติสต็อก',
    shortDesc: 'เอกสารรับ-จ่ายและปรับยอด',
    icon: History,
    iconBg: 'bg-neutral-200/70 text-neutral-700 dark:bg-white/10 dark:text-neutral-300',
    group: 'รายงาน',
    defaultRank: 11,
  },

  // ข้อมูลหลัก
  {
    menuKey: 'products',
    to: '/products',
    label: 'ข้อมูลสินค้า',
    shortDesc: 'ค้นหา SKU · รูป · คิว Lot',
    icon: Package,
    iconBg: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    group: 'ข้อมูลหลัก',
    defaultRank: 4,
  },
  {
    menuKey: 'products',
    to: '/linked-products',
    label: 'ข้อมูลสินค้า ผูก RM/PK',
    shortDesc: 'เฉพาะ FG ที่ผูกสูตร PK/RM',
    icon: Link2,
    iconBg: 'bg-purple-500/10 text-purple-600 dark:text-purple-400',
    group: 'ข้อมูลหลัก',
    defaultRank: 12,
  },
  {
    menuKey: 'warehouses',
    to: '/warehouses',
    label: 'คลัง & ชั้นวาง',
    shortDesc: 'จัดการคลังและตำแหน่ง Bin',
    icon: Building2,
    iconBg: 'bg-neutral-200/70 text-neutral-700 dark:bg-white/10 dark:text-neutral-300',
    group: 'ข้อมูลหลัก',
    defaultRank: 13,
  },
  {
    menuKey: 'suppliers',
    to: '/suppliers',
    label: 'คู่ค้า',
    shortDesc: 'รายชื่อผู้จำหน่ายวัตถุดิบ',
    icon: Truck,
    iconBg: 'bg-neutral-200/70 text-neutral-700 dark:bg-white/10 dark:text-neutral-300',
    group: 'ข้อมูลหลัก',
    defaultRank: 14,
  },
  {
    menuKey: 'clients',
    to: '/clients',
    label: 'ลูกค้า',
    shortDesc: 'แบรนด์ OEM และข้อมูลลูกค้า',
    icon: Store,
    iconBg: 'bg-neutral-200/70 text-neutral-700 dark:bg-white/10 dark:text-neutral-300',
    group: 'ข้อมูลหลัก',
    defaultRank: 15,
  },
  {
    menuKey: 'users',
    to: '/users',
    label: 'ผู้ใช้งาน',
    shortDesc: 'สิทธิ์เมนู CRU & อนุมัติบัญชี',
    icon: Users,
    iconBg: 'bg-neutral-200/70 text-neutral-700 dark:bg-white/10 dark:text-neutral-300',
    adminOnly: true,
    group: 'ข้อมูลหลัก',
    defaultRank: 16,
  },
];

export function matchNavItem(
  pathname: string,
  items: NavItem[] = NAV_ITEMS
): NavItem | undefined {
  if (pathname === '/') {
    return items.find((i) => i.to === '/');
  }
  const matches = items.filter(
    (i) => i.to !== '/' && (pathname === i.to || pathname.startsWith(`${i.to}/`))
  );
  if (matches.length === 0) return undefined;
  return matches.sort((a, b) => b.to.length - a.to.length)[0];
}

export function renderMenuLabel(label: string): React.ReactNode {
  if (!label.includes('RM/PK')) return label;
  const parts = label.split(/(RM\/PK)/g);
  return parts.map((part, idx) =>
    part === 'RM/PK'
      ? React.createElement('span', { key: idx, className: 'text-[0.8em]' }, part)
      : part
  );
}
