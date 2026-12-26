export function formatCurrency(value: number): string {
  return new Intl.NumberFormat('th-TH', {
    style: 'currency',
    currency: 'THB',
    minimumFractionDigits: 2,
  }).format(value);
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('th-TH', { maximumFractionDigits: 2 }).format(value);
}

export function formatPackBreakdown(
  qty: number,
  baseUnit: string,
  unitsPerBox: number | null | undefined,
  boxUnitName = 'กล่อง',
  boxesPerCarton: number | null | undefined = null,
  cartonUnitName = 'ลัง'
): string | null {
  if (!unitsPerBox || unitsPerBox <= 0 || qty <= 0) return null;
  const boxLabel = (boxUnitName || 'กล่อง').trim() || 'กล่อง';
  const cartonLabel = (cartonUnitName || 'ลัง').trim() || 'ลัง';
  const round4 = (n: number) => Math.round(n * 10000) / 10000;

  const totalBoxes = Math.floor((qty + 1e-9) / unitsPerBox);
  const remBase = round4(qty - totalBoxes * unitsPerBox);

  if (boxesPerCarton && boxesPerCarton > 0) {
    const cartons = Math.floor(totalBoxes / boxesPerCarton);
    const remBoxes = totalBoxes - cartons * boxesPerCarton;
    const parts: string[] = [];
    if (cartons > 0) parts.push(`${formatNumber(cartons)} ${cartonLabel}`);
    if (remBoxes > 0) parts.push(`${formatNumber(remBoxes)} ${boxLabel}`);
    if (parts.length === 0) return null;
    if (remBase > 0) return `${parts.join(' ')} + ${formatNumber(remBase)} ${baseUnit}`;
    return parts.join(' ');
  }

  if (totalBoxes === 0) return null;
  if (remBase > 0) {
    return `${formatNumber(totalBoxes)} ${boxLabel} + ${formatNumber(remBase)} ${baseUnit}`;
  }
  return `${formatNumber(totalBoxes)} ${boxLabel}`;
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
