export type UserRole = 'admin' | 'staff';
export type ApprovalStatus = 'APPROVED' | 'PENDING' | 'REJECTED';

export type MenuKey =
  | 'dashboard'
  | 'receiving'
  | 'putaway'
  | 'production_issue'
  | 'outsource_issue'
  | 'dispatch'
  | 'transfer'
  | 'returns'
  | 'cycle_count'
  | 'summary'
  | 'orders'
  | 'inventory'
  | 'ledger'
  | 'clients'
  | 'products'
  | 'product_config'
  | 'product_images'
  | 'warehouses'
  | 'suppliers'
  | 'users';

export type PermissionAction = 'read' | 'create' | 'update';

export interface MenuPermissionFlags {
  read: boolean;
  create: boolean;
  update: boolean;
}

export interface MenuDefinition {
  key: MenuKey;
  label: string;
  group: string;
  supports_create: boolean;
  supports_update: boolean;
  admin_only: boolean;
}

export type UiTheme = 'light' | 'blue' | 'dark';

export type SearchHistoryScope =
  | 'products'
  | 'inventory'
  | 'suppliers'
  | 'clients'
  | 'receiving'
  | 'ledger'
  | 'orders';

export interface SearchHistoryEntry {
  query: string;
  resultCount?: number;
  pinned: boolean;
  lastUsedAt: number;
}

export interface UserUiPreferences {
  pinned_menus?: string[] | null;
  theme?: UiTheme | null;
  search_history?: Partial<Record<SearchHistoryScope, SearchHistoryEntry[]>> | null;
}

export interface User {
  id: number;
  username: string;
  email: string | null;
  full_name: string;
  role: UserRole;
  approval_status: ApprovalStatus;
  is_active: boolean;
  created_at: string;
  permissions: Partial<Record<MenuKey, MenuPermissionFlags>>;
  ui_preferences?: UserUiPreferences;
}

export interface GoogleAuthConfig {
  enabled: boolean;
  client_id: string | null;
  dev_test_enabled: boolean;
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
  legacy_code: string | null;
  name: string;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  is_active: boolean;
  product_count?: number;
  inbound_count?: number;
}

export interface Category {
  id: number;
  name: string;
  description: string | null;
  product_count: number;
}

export type ItemType = 'RM' | 'PKG' | 'FG' | 'SEMI' | 'BULK';
export type ProductStatus = 'ACTIVE' | 'DRAFT' | 'INACTIVE';

export interface Client {
  id: number;
  code: string;
  name: string;
  contact_name: string | null;
  phone: string | null;
  channels: string | null;
  note: string | null;
  is_active: boolean;
  product_count: number;
  fg_units: number;
  active_order_count: number;
  created_at: string;
}

export type ProductImageTag = 'PRODUCT' | 'CARTON_LABEL' | 'DETAIL';

export interface ProductImage {
  id: number;
  product_id: number;
  url: string;
  thumb_url: string;
  tag: ProductImageTag;
  caption: string | null;
  is_primary: boolean;
  sort_order: number;
  file_size: number;
  width: number;
  height: number;
  uploaded_by: number | null;
  created_at: string;
}

export interface Product {
  id: number;
  sku: string;
  source_product_id: number | null;
  alt_codes: string | null;
  barcode: string | null;
  name: string;
  nickname: string | null;
  thai_name: string | null;
  category_id: number | null;
  category_name: string | null;
  default_supplier_id: number | null;
  supplier_name: string | null;
  client_id: number | null;
  client_code: string | null;
  client_name: string | null;
  item_type: ItemType;
  product_status: ProductStatus;
  sales_channel: string | null;
  pack_size_label: string | null;
  units_per_box: number | null;
  boxes_per_carton: number | null;
  box_unit_name: string;
  carton_unit_name: string;
  cartons_per_pallet?: number | null;
  pallet_ti?: number | null;
  pallet_hi?: number | null;
  pallet_unit_name?: string;
  image_url: string | null;
  thumb_url?: string | null;
  image_count?: number;
  unit: string;
  qty_decimals?: number | null;
  effective_qty_decimals?: number;
  cost_price: number;
  selling_price: number;
  min_stock_level: number;
  track_lot_expiry: boolean;
  is_active: boolean;
  total_stock: number;
  is_low_stock: boolean;
  component_count: number;
  linked_from_skus: string[];
  component_type_counts?: Record<string, number>;
  used_in_fg_skus?: string[];
  active_lot_count?: number;
}

export interface ProductTreeChild {
  link_id: number;
  fg_product_id: number;
  qty_per_fg: number;
  note: string | null;
  product: Product;
}

export type ExpiryStatus = 'NORMAL' | 'NEAR_EXPIRY' | 'EXPIRED' | 'NO_EXPIRY';

export interface StockBalance {
  id: number;
  product_id: number;
  sku: string;
  barcode: string | null;
  product_name: string;
  product_nickname: string | null;
  product_thai_name: string | null;
  category_name: string | null;
  client_id: number | null;
  client_name: string | null;
  item_type: ItemType;
  units_per_box: number | null;
  boxes_per_carton: number | null;
  box_unit_name: string;
  carton_unit_name: string;
  cartons_per_pallet?: number | null;
  pallet_ti?: number | null;
  pallet_hi?: number | null;
  pallet_unit_name?: string;
  image_url: string | null;
  thumb_url?: string | null;
  image_count?: number;
  unit: string;
  qty_decimals?: number | null;
  effective_qty_decimals?: number;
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
  mfg_date?: string | null;
  expiry_date: string | null;
  received_at?: string | null;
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
  input_qty?: number | null;
  input_unit?: string | null;
  units_per_input?: number | null;
  calc_note?: string | null;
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
  mfg_date?: string | null;
  expiry_date: string | null;
  received_at?: string | null;
  quantity: number;
  unit_cost: number;
  input_qty?: number | null;
  input_unit?: string | null;
  units_per_input?: number | null;
  calc_note?: string | null;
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

export type OrderStage =
  | 'BACKLOG'
  | 'RM_WAIT'
  | 'PM_WAIT'
  | 'WEIGHING'
  | 'MIXING'
  | 'MICRO_QC'
  | 'PACKING'
  | 'READY_TO_SHIP'
  | 'PARTIAL_SHIPPED'
  | 'COMPLETED';

export type OrderPriority = 'URGENT' | 'HIGH' | 'NORMAL';

export interface ProductionMilestone {
  id: number;
  order_id: number;
  title: string;
  stage: OrderStage | null;
  milestone_date: string | null;
  qty: number | null;
  note: string | null;
  created_by: number;
  created_by_name: string;
  created_at: string;
}

export interface ProductionOrder {
  id: number;
  order_no: string;
  client_id: number;
  is_dummy_client?: boolean;
  client_code: string;
  client_name: string;
  product_id: number;
  product_sku: string;
  product_name: string;
  product_unit: string;
  product_image_url: string | null;
  units_per_box: number | null;
  boxes_per_carton: number | null;
  po_reference: string | null;
  is_dummy_po?: boolean;
  dummy_po_reference?: string | null;
  sales_channel: string | null;
  target_qty: number;
  delivered_qty: number;
  remaining_qty: number;
  stage: OrderStage;
  priority: OrderPriority;
  packaging_spec: string | null;
  subcontractor: string | null;
  rm_ready_date: string | null;
  pm_ready_date: string | null;
  due_date: string | null;
  note: string | null;
  created_by: number;
  created_by_name: string;
  created_at: string;
  updated_at: string;
  milestones: ProductionMilestone[];
}

export type ProductionPlanReadiness = 'READY' | 'INCOMING' | 'SHORT' | 'NO_BOM';

export interface ProductionPlanMaterial {
  id: number | null;
  material_product_id: number;
  sku: string;
  name: string;
  item_type: ItemType | string;
  unit: string;
  qty_decimals: number | null;
  effective_qty_decimals: number;
  qty_per_fg: number;
  waste_pct: number;
  required_qty: number;
  on_hand_qty: number;
  incoming_po_qty: number;
  shortage_qty: number;
  net_shortage_qty: number;
  status: 'READY' | 'INCOMING' | 'SHORT';
  note: string | null;
}

export interface ProductionPlan {
  id: number;
  order_no: string;
  client_id: number;
  is_dummy_client?: boolean;
  client_code: string;
  client_name: string;
  product_id: number;
  product_sku: string;
  product_name: string;
  product_unit: string;
  product_image_url: string | null;
  po_reference: string | null;
  is_dummy_po: boolean;
  dummy_po_reference: string | null;
  sales_channel: string | null;
  target_qty: number;
  delivered_qty: number;
  fg_received_qty: number;
  fg_remaining_qty: number;
  over_received_qty: number;
  over_received_pct: number;
  over_receive_pct: number;
  stage: OrderStage;
  progress_pct: number;
  priority: OrderPriority;
  planned_start_date: string | null;
  due_date: string | null;
  note: string | null;
  has_materials: boolean;
  is_bom_fallback: boolean;
  rm_ready: boolean;
  pk_ready: boolean;
  readiness_status: ProductionPlanReadiness;
  rm_total_count: number;
  rm_ready_count: number;
  pk_total_count: number;
  pk_ready_count: number;
  shortage_count: number;
  linked_fg_order_count: number;
  linked_po_count: number;
  materials: ProductionPlanMaterial[];
  milestones: ProductionMilestone[];
  created_by: number;
  created_by_name: string;
  created_at: string;
  updated_at: string;
}

export interface DashboardSummary {
  total_products: number;
  total_units_in_stock: number;
  total_inventory_value: number;
  low_stock_count: number;
  near_expiry_count: number;
  expired_count: number;
  warehouse_count: number;
  client_count: number;
  active_orders_count: number;
  urgent_backlog_count: number;
  fg_units: number;
  rm_units: number;
  pkg_units: number;
  low_stock_items: Product[];
  near_expiry_items: StockBalance[];
  recent_transactions: StockTransaction[];
  urgent_orders: ProductionOrder[];
}

export interface ProductComponent {
  id: number;
  fg_product_id: number;
  component_product_id: number;
  component_sku: string;
  component_name: string;
  component_nickname: string | null;
  component_item_type: ItemType;
  component_unit: string;
  component_total_stock: number;
  component_units_per_box: number | null;
  component_box_unit_name: string;
  component_boxes_per_carton: number | null;
  component_carton_unit_name: string;
  component_cartons_per_pallet?: number | null;
  component_pallet_ti?: number | null;
  component_pallet_hi?: number | null;
  component_pallet_unit_name?: string;
  qty_per_fg: number;
  note: string | null;
  updated_at: string;
}

export type LotImageTag = 'LOT_LABEL' | 'PALLET' | 'COA';

export interface LotImage {
  id: number;
  product_id: number;
  lot_number: string;
  url: string;
  thumb_url: string;
  tag: LotImageTag;
  caption: string | null;
  file_size: number;
  width: number;
  height: number;
  uploaded_by: number | null;
  created_at: string;
}

export interface LotQueueItem {
  balance_id: number;
  product_id: number;
  location_id: number;
  warehouse_id: number;
  warehouse_code: string;
  warehouse_name: string;
  zone: string;
  bin_code: string;
  lot_number: string;
  mfg_date: string | null;
  expiry_date: string | null;
  received_at: string | null;
  updated_at: string;
  quantity: number;
  days_until_expiry: number | null;
  expiry_status: ExpiryStatus;
  queue_rank: number | null;
  is_pickable: boolean;
  images: LotImage[];
}

export type InboundReceiveType = 'RM' | 'PKG' | 'SEMI' | 'FG';
export type InboundSourceMode = 'EXISTING_PO' | 'NEW_PO' | 'PRODUCTION';
export type InboundStatus = 'OPEN' | 'PARTIAL' | 'COMPLETED' | 'CANCELLED';

export interface InboundOrderLine {
  id: number;
  inbound_order_id: number;
  product_id: number;
  sku: string;
  product_name: string;
  product_nickname: string | null;
  item_type: string;
  unit: string;
  qty_decimals?: number | null;
  effective_qty_decimals?: number;
  barcode: string | null;
  track_lot_expiry: boolean;
  units_per_box: number | null;
  boxes_per_carton: number | null;
  box_unit_name: string;
  carton_unit_name: string;
  cartons_per_pallet: number | null;
  pallet_ti: number | null;
  pallet_hi: number | null;
  pallet_unit_name: string;
  supplier_product_code: string | null;
  ordered_qty: number;
  received_qty: number;
  remaining_qty: number;
  over_qty?: number;
  unit_price: number;
  line_total: number;
  ana_no: string | null;
  production_lot_no: string | null;
  calc_note: string | null;
}

export interface InboundReceiptRecord {
  id: number;
  inbound_order_id: number;
  line_id: number;
  request_id: string;
  stock_transaction_id: number;
  doc_no: string;
  product_id: number;
  sku: string;
  product_name: string;
  unit: string;
  location_id: number;
  warehouse_code: string;
  zone: string;
  bin_code: string;
  quantity: number;
  lot_number: string;
  mfg_date: string | null;
  expiry_date: string | null;
  receive_channel?: 'DESKTOP' | 'EOB' | string;
  received_by: number;
  received_by_name: string;
  received_at: string;
}

export interface InboundStagingLocation {
  id: number;
  warehouse_id: number;
  zone: string;
  bin_code: string;
  description: string | null;
}

export interface InboundOrderListItem {
  id: number;
  receive_no: string;
  receive_type: InboundReceiveType;
  source_mode: InboundSourceMode;
  warehouse_id: number;
  warehouse_code: string;
  warehouse_name: string;
  supplier_id: number | null;
  supplier_name: string;
  production_order_id?: number | null;
  job_no?: string | null;
  job_client_name?: string | null;
  reference_no: string;
  supplier_doc_no: string | null;
  document_date: string;
  vat_percent: number;
  subtotal: number;
  vat_amount: number;
  grand_total: number;
  total_lines: number;
  total_ordered_qty: number;
  total_received_qty: number;
  status: InboundStatus;
  is_closed?: boolean;
  over_receive_pct?: number;
  is_cancelled: boolean;
  can_cancel: boolean;
  cancel_block_reason: string | null;
  created_by: number;
  created_by_name: string;
  created_at: string;
  updated_at: string;
}

export interface InboundOrderListResponse {
  total: number;
  page: number;
  page_size: number;
  counts: Record<InboundReceiveType, number>;
  tab_counts: { today: number; open: number };
  data: InboundOrderListItem[];
}

export interface InboundOrderDetail extends InboundOrderListItem {
  formula_code: string | null;
  formula_name: string | null;
  production_sender: string | null;
  remark: string | null;
  cancel_reason: string | null;
  cancelled_at: string | null;
  lines: InboundOrderLine[];
  receipts: InboundReceiptRecord[];
  staging_locations: InboundStagingLocation[];
}

export interface InboundJobOption {
  id: number;
  order_no: string;
  po_reference: string | null;
  client_name: string;
  product_id: number;
  product_sku: string;
  product_name: string;
  target_qty: number;
  delivered_qty: number;
  stage: string;
  priority: string;
}

export type InboundScanMatchType = 'ORDER' | 'LOCATION' | 'PRODUCT' | 'JOB' | 'NOT_FOUND';

export interface InboundScanResolveResponse {
  match_type: InboundScanMatchType;
  normalized_code: string;
  order_id: number | null;
  receive_no: string | null;
  receive_type: InboundReceiveType | null;
  order_status: InboundStatus | null;
  production_order_id: number | null;
  job_no: string | null;
  location_id: number | null;
  bin_code: string | null;
  zone: string | null;
  warehouse_id: number | null;
  product: Product | null;
  matched_line_id: number | null;
  remaining_qty: number | null;
  category_mismatch: boolean;
  message: string;
}
