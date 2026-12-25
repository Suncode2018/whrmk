export type UserRole = 'admin' | 'staff';

export interface User {
  id: number;
  username: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  user: User;
}

export interface Warehouse {
  id: number;
  code: string;
  name: string;
  address: string | null;
  is_active: boolean;
  location_count: number;
  total_units: number;
}

export interface Location {
  id: number;
  warehouse_id: number;
  warehouse_code: string;
  warehouse_name: string;
  zone: string;
  bin_code: string;
  description: string | null;
  is_active: boolean;
  total_units: number;
}

export interface Supplier {
  id: number;
  code: string;
  name: string;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  is_active: boolean;
}

export interface Category {
  id: number;
  name: string;
  description: string | null;
  product_count: number;
}

export interface Product {
  id: number;
  sku: string;
  barcode: string | null;
  name: string;
  category_id: number | null;
  category_name: string | null;
  default_supplier_id: number | null;
  supplier_name: string | null;
  unit: string;
  cost_price: number;
  selling_price: number;
  min_stock_level: number;
  track_lot_expiry: boolean;
  is_active: boolean;
  total_stock: number;
  is_low_stock: boolean;
}

export type ExpiryStatus = 'NORMAL' | 'NEAR_EXPIRY' | 'EXPIRED' | 'NO_EXPIRY';

export interface StockBalance {
  id: number;
  product_id: number;
  sku: string;
  barcode: string | null;
  product_name: string;
  category_name: string | null;
  unit: string;
  cost_price: number;
  min_stock_level: number;
  track_lot_expiry: boolean;
  location_id: number;
  warehouse_id: number;
  warehouse_code: string;
  warehouse_name: string;
  zone: string;
  bin_code: string;
  lot_number: string;
  expiry_date: string | null;
  quantity: number;
  days_until_expiry: number | null;
  expiry_status: ExpiryStatus;
  updated_at: string;
}

export type TransactionType = 'INBOUND' | 'OUTBOUND' | 'TRANSFER' | 'ADJUSTMENT';

export interface StockOperationItemInput {
  product_id: number;
  from_location_id?: number | null;
  to_location_id?: number | null;
  lot_number?: string;
  expiry_date?: string | null;
  quantity?: number;
  counted_quantity?: number | null;
  unit_cost?: number | null;
}

export interface StockTransactionCreate {
  tx_type: TransactionType;
  supplier_id?: number | null;
  reference_no?: string | null;
  note?: string | null;
  items: StockOperationItemInput[];
}

export interface StockTransactionItem {
  id: number;
  product_id: number;
  sku: string;
  product_name: string;
  unit: string;
  from_location_id: number | null;
  from_location_label: string | null;
  to_location_id: number | null;
  to_location_label: string | null;
  lot_number: string;
  expiry_date: string | null;
  quantity: number;
  unit_cost: number;
}

export interface StockTransaction {
  id: number;
  doc_no: string;
  tx_type: TransactionType;
  supplier_id: number | null;
  supplier_name: string | null;
  reference_no: string | null;
  note: string | null;
  created_by: number;
  created_by_name: string;
  created_at: string;
  items: StockTransactionItem[];
}

export interface FefoSuggestionItem {
  balance_id: number;
  product_id: number;
  location_id: number;
  warehouse_code: string;
  warehouse_name: string;
  zone: string;
  bin_code: string;
  lot_number: string;
  expiry_date: string | null;
  available_qty: number;
  suggested_qty: number;
}

export interface DashboardSummary {
  total_products: number;
  total_units_in_stock: number;
  total_inventory_value: number;
  low_stock_count: number;
  near_expiry_count: number;
  expired_count: number;
  warehouse_count: number;
  low_stock_items: Product[];
  near_expiry_items: StockBalance[];
  recent_transactions: StockTransaction[];
}
