export function formatCurrency(value: number): string {
  return new Intl.NumberFormat('th-TH', {
    style: 'currency',
    currency: 'THB',
    minimumFractionDigits: 2,
  }).format(value);
}

export function formatUnitPrice(value: number): string {
  return new Intl.NumberFormat('th-TH', {
    style: 'currency',
    currency: 'THB',
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(value);
}

export function formatNumber(value: number, maxDecimals = 4): string {
  return new Intl.NumberFormat('th-TH', {
    maximumFractionDigits: maxDecimals,
  }).format(value);
}

const WEIGHT_VOLUME_UNITS_UPPER = new Set([
  'KG',
  'G',
  'MG',
  'L',
  'ML',
  'CC',
  'กก.',
  'กก',
  'ก.ก.',
  'ก.ก',
  'กรัม',
  'ลิตร',
  'มล.',
  'มล',
]);

export function getEffectiveQtyDecimals(
  product?: {
    item_type?: string | null;
    unit?: string | null;
    qty_decimals?: number | null;
    effective_qty_decimals?: number | null;
  } | null
): number {
  if (!product) return 0;
  if (product.qty_decimals !== null && product.qty_decimals !== undefined) {
    return Math.max(0, Math.min(4, Math.trunc(product.qty_decimals)));
  }
  const itype = (product.item_type || '').trim().toUpperCase();
  if (itype === 'RM' || itype === 'BULK') return 4;
  if (itype === 'SEMI') {
    const unitNorm = (product.unit || '').trim().toUpperCase();
    if (WEIGHT_VOLUME_UNITS_UPPER.has(unitNorm)) return 4;
  }
  if (
    typeof product.effective_qty_decimals === 'number' &&
    Number.isFinite(product.effective_qty_decimals)
  ) {
    return Math.max(0, Math.min(4, Math.trunc(product.effective_qty_decimals)));
  }
  return 0;
}

export function qtyStepForDecimals(decimals: number): string {
  const clamped = Math.max(0, Math.min(4, Math.trunc(decimals)));
  if (clamped === 0) return '1';
  return (1 / Math.pow(10, clamped)).toFixed(clamped);
}

export function isValidQtyDecimals(value: number, decimals: number): boolean {
  if (!Number.isFinite(value)) return false;
  const clamped = Math.max(0, Math.min(4, Math.trunc(decimals)));
  const rounded = Number(value.toFixed(clamped));
  return Math.abs(value - rounded) < 1e-7;
}

export function formatQtyPrecisionError(
  value: number,
  decimals: number,
  label = 'จำนวน'
): string {
  const clamped = Math.max(0, Math.min(4, Math.trunc(decimals)));
  const valText = value.toFixed(6).replace(/0+$/, '').replace(/\.$/, '') || '0';
  if (clamped === 0) {
    return `${label}ต้องเป็นจำนวนเต็ม (ทศนิยม 0 ตำแหน่ง) แต่ได้รับ ${valText}`;
  }
  return `${label}รองรับทศนิยมได้ไม่เกิน ${clamped} ตำแหน่ง (ได้รับ ${valText})`;
}

export function formatPackBreakdown(
  qty: number,
  baseUnit: string,
  unitsPerBox: number | null | undefined,
  boxUnitName = 'กล่อง',
  boxesPerCarton: number | null | undefined = null,
  cartonUnitName = 'ลัง',
  cartonsPerPallet: number | null | undefined = null,
  palletUnitName = 'เลท'
): string | null {
  if (!unitsPerBox || unitsPerBox <= 0 || qty <= 0) return null;
  const boxLabel = (boxUnitName || 'กล่อง').trim() || 'กล่อง';
  const cartonLabel = (cartonUnitName || 'ลัง').trim() || 'ลัง';
  const palletLabel = (palletUnitName || 'เลท').trim() || 'เลท';
  const round4 = (n: number) => Math.round(n * 10000) / 10000;

  const perBox = unitsPerBox;
  const perCarton =
    boxesPerCarton && boxesPerCarton > 0 ? perBox * boxesPerCarton : null;
  const perPallet =
    perCarton && cartonsPerPallet && cartonsPerPallet > 0
      ? perCarton * cartonsPerPallet
      : null;

  // Case 1: 4-tier (has pallet & qty >= 1 full pallet) — show total cartons before pallets
  if (perPallet && perCarton && qty + 1e-9 >= perPallet) {
    const totalCartons = Math.floor((qty + 1e-9) / perCarton);
    const remAfterCarton = round4(qty - totalCartons * perCarton);
    const remBoxes = Math.floor((remAfterCarton + 1e-9) / perBox);
    const remBase = round4(remAfterCarton - remBoxes * perBox);

    const pallets = Math.floor(totalCartons / cartonsPerPallet!);
    const looseCartons = totalCartons - pallets * cartonsPerPallet!;

    const leadParts = [`${formatNumber(totalCartons)} ${cartonLabel}`];
    if (remBoxes > 0) leadParts.push(`${formatNumber(remBoxes)} ${boxLabel}`);
    const leadText =
      remBase > 0
        ? `${leadParts.join(' ')} + ${formatNumber(remBase)} ${baseUnit}`
        : leadParts.join(' ');
    const palletDetail =
      looseCartons > 0
        ? `${formatNumber(pallets)} ${palletLabel} ${formatNumber(looseCartons)} ${cartonLabel}`
        : `${formatNumber(pallets)} ${palletLabel}`;
    return `${leadText} (${palletDetail})`;
  }

  // Case 2: 3-tier (has carton & qty >= 1 full carton) — show total boxes before cartons
  if (perCarton && qty + 1e-9 >= perCarton) {
    const totalBoxes = Math.floor((qty + 1e-9) / perBox);
    const remBase = round4(qty - totalBoxes * perBox);
    const cartons = Math.floor(totalBoxes / boxesPerCarton!);
    const looseBoxes = totalBoxes - cartons * boxesPerCarton!;

    const leadText =
      remBase > 0
        ? `${formatNumber(totalBoxes)} ${boxLabel} + ${formatNumber(remBase)} ${baseUnit}`
        : `${formatNumber(totalBoxes)} ${boxLabel}`;
    const cartonDetail =
      looseBoxes > 0
        ? `${formatNumber(cartons)} ${cartonLabel} ${formatNumber(looseBoxes)} ${boxLabel}`
        : `${formatNumber(cartons)} ${cartonLabel}`;
    return `${leadText} (${cartonDetail})`;
  }

  // Case 3: 2-tier (only box or qty < 1 full carton)
  const totalBoxes = Math.floor((qty + 1e-9) / perBox);
  const remBase = round4(qty - totalBoxes * perBox);
  if (totalBoxes === 0) return null;
  if (remBase > 0) {
    return `${formatNumber(totalBoxes)} ${boxLabel} + ${formatNumber(remBase)} ${baseUnit}`;
  }
  return `${formatNumber(totalBoxes)} ${boxLabel}`;
}

export function formatPackTooltip(
  qty: number,
  baseUnit: string,
  unitsPerBox: number | null | undefined,
  boxUnitName = 'กล่อง',
  boxesPerCarton: number | null | undefined = null,
  cartonUnitName = 'ลัง',
  cartonsPerPallet: number | null | undefined = null,
  palletUnitName = 'เลท',
  palletTi: number | null | undefined = null,
  palletHi: number | null | undefined = null
): string | undefined {
  if (!unitsPerBox || unitsPerBox <= 0 || qty <= 0) return undefined;
  const boxLabel = (boxUnitName || 'กล่อง').trim() || 'กล่อง';
  const cartonLabel = (cartonUnitName || 'ลัง').trim() || 'ลัง';
  const palletLabel = (palletUnitName || 'เลท').trim() || 'เลท';

  const totalBoxes = Math.floor((qty + 1e-9) / unitsPerBox);
  const perCarton =
    boxesPerCarton && boxesPerCarton > 0 ? unitsPerBox * boxesPerCarton : null;
  const perPallet =
    perCarton && cartonsPerPallet && cartonsPerPallet > 0
      ? perCarton * cartonsPerPallet
      : null;

  const summaryParts: string[] = [];
  if (perPallet) {
    const totalCartons = Math.floor((qty + 1e-9) / perCarton!);
    const pallets = Math.floor((qty + 1e-9) / perPallet);
    const remCartons = totalCartons - pallets * cartonsPerPallet!;
    summaryParts.push(
      `รวม ${formatNumber(totalBoxes)} ${boxLabel} · ${formatNumber(totalCartons)} ${cartonLabel}`
    );
    if (palletTi && palletTi > 0 && palletHi && palletHi > 0) {
      const layers = Math.floor(remCartons / palletTi);
      const looseCartons = remCartons - layers * palletTi;
      const bits: string[] = [];
      if (looseCartons > 0) bits.push(`${formatNumber(looseCartons)} ${cartonLabel}`);
      if (layers > 0) bits.push(`${formatNumber(layers)} ชั้น`);
      if (pallets > 0) bits.push(`${formatNumber(pallets)} ${palletLabel}`);
      if (bits.length > 0) {
        summaryParts.push(`${bits.join(' · ')} (TiHi ${palletTi}×${palletHi})`);
      }
    }
    summaryParts.push(`1 ${palletLabel} = ${formatNumber(perPallet)} ${baseUnit}`);
  } else if (perCarton) {
    const totalCartons = Math.floor((qty + 1e-9) / perCarton);
    summaryParts.push(
      `รวม ${formatNumber(totalBoxes)} ${boxLabel} · ${formatNumber(totalCartons)} ${cartonLabel} · 1 ${cartonLabel} = ${formatNumber(perCarton)} ${baseUnit}`
    );
  } else {
    summaryParts.push(`1 ${boxLabel} = ${formatNumber(unitsPerBox)} ${baseUnit}`);
  }
  return summaryParts.join(' | ');
}

export function formatPackSpecSummary(p: {
  units_per_box?: number | null;
  box_unit_name?: string | null;
  boxes_per_carton?: number | null;
  carton_unit_name?: string | null;
  cartons_per_pallet?: number | null;
  pallet_ti?: number | null;
  pallet_hi?: number | null;
  pallet_unit_name?: string | null;
}): string {
  const parts: string[] = [];
  const boxLabel = (p.box_unit_name || 'กล่อง').trim() || 'กล่อง';
  const cartonLabel = (p.carton_unit_name || 'ลัง').trim() || 'ลัง';
  const palletLabel = (p.pallet_unit_name || 'เลท').trim() || 'เลท';
  if (p.units_per_box && p.units_per_box > 0) {
    parts.push(`${formatNumber(p.units_per_box)}/${boxLabel}`);
  }
  if (p.boxes_per_carton && p.boxes_per_carton > 0) {
    parts.push(`${formatNumber(p.boxes_per_carton)} ${boxLabel}/${cartonLabel}`);
  }
  if (p.pallet_ti && p.pallet_ti > 0 && p.pallet_hi && p.pallet_hi > 0) {
    const cpp = p.cartons_per_pallet || p.pallet_ti * p.pallet_hi;
    parts.push(`TiHi ${p.pallet_ti}×${p.pallet_hi} (${formatNumber(cpp)} ${cartonLabel}/${palletLabel})`);
  } else if (p.cartons_per_pallet && p.cartons_per_pallet > 0) {
    parts.push(`${formatNumber(p.cartons_per_pallet)} ${cartonLabel}/${palletLabel}`);
  }
  return parts.join(' • ');
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('th-TH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDate(dateStr: string | null): string {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('th-TH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function sanitizeCsvFormula(raw: string): string {
  // Prevent Excel CSV Formula Injection (=, +, -, @, tab, CR) while keeping real negative numbers like -15 or -12.50
  if (/^[=+\-@\t\r]/.test(raw) && !/^-\d+(\.\d+)?$/.test(raw)) {
    return `'${raw}`;
  }
  return raw;
}

export function exportToCsv(filename: string, headers: string[], rows: (string | number | null | undefined)[][]): void {
  const escapeCell = (val: string | number | null | undefined): string => {
    const raw = val === null || val === undefined ? '' : String(val);
    const str = sanitizeCsvFormula(raw);
    if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const csvContent =
    '\uFEFF' + // UTF-8 BOM for Thai Excel support
    [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function formatItemTypeLabel(code?: string | null): string {
  if (!code) return '';
  return code.trim().toUpperCase() === 'PKG' ? 'PK' : code;
}
