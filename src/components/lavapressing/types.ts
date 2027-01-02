/**
 * ============================================================================
 * LAVA PRESSING — TYPES TYPESCRIPT COMPLETS (ADMIN + ESPACE CLIENT)
 * ============================================================================
 */

export interface LpPermissions {
  view_dashboard: boolean;
  manage_customers: boolean;
  manage_orders: boolean;
  cancel_orders: boolean;
  update_workflow: boolean;
  validate_quality: boolean;
  manage_pickups: boolean;
  manage_payments: boolean;
  manage_refunds: boolean;
  manage_cash: boolean;
  validate_cash_close: boolean;
  manage_boutique: boolean;
  manage_stock: boolean;
  manage_deliveries: boolean;
  manage_notifications: boolean;
  view_finances: boolean;
  manage_expenses: boolean;
  export_reports: boolean;
  manage_catalog: boolean;
  manage_employees: boolean;
  manage_settings: boolean;
  view_audit: boolean;
}

export interface LpTenant {
  id: string;
  owner_user_id?: string;
  slug: string;
  name: string;
  tagline: string;
  description: string;
  logo_url: string;
  cover_url: string;
  primary_color: string;
  secondary_color: string;
  accent_color: string;
  client_bg_color: string;
  phone: string;
  whatsapp: string;
  email: string;
  address: string;
  commune: string;
  opening_hours: string;
  currency: string;
  order_prefix: string;
  default_turnaround_hours: number;
  receipt_footer: string;
  settings: {
    allow_partial_payments: boolean;
    allow_deferred_payments: boolean;
    allow_partial_pickups: boolean;
    enable_garment_tags: boolean;
    enable_qr_codes: boolean;
    enable_delivery: boolean;
    enable_boutique: boolean;
    enable_cash_sessions: boolean;
    enable_email_notifications: boolean;
    enable_whatsapp_button: boolean;
    payment_methods: Array<{ key: string; label: string; is_digital: boolean; enabled: boolean }>;
    workflow_steps: Array<{ key: string; label: string; enabled: boolean }>;
    notification_templates: Record<string, string>;
    [key: string]: any;
  };
  status: string;
  suspension_reason?: string;
}

export interface LpActorInfo {
  kind: 'owner' | 'employee';
  id: string;
  role: 'owner' | 'admin' | 'receptionist' | 'technician' | 'cashier' | 'driver';
  display_name: string;
  email: string;
  permissions: LpPermissions;
}

export interface LpCustomer {
  id: string;
  customer_code: string;
  first_name: string;
  last_name: string;
  phone: string;
  phone_normalized: string;
  secondary_phone?: string;
  email?: string;
  commune?: string;
  quartier?: string;
  address?: string;
  birth_date?: string;
  notes?: string;
  notification_consent: number;
  registration_mode: 'assisted' | 'self';
  status: 'active' | 'inactive';
  account_status: 'pending_activation' | 'active';
  last_visit_at?: string;
  created_at: string;
  qr_token?: string;
  orders_count?: number;
  total_spent_xof?: number;
  debt_xof?: number;
}

export interface LpGarmentCategory {
  id: string;
  name: string;
  icon_key: string;
  sort_order: number;
  is_active: number;
}

export interface LpGarment {
  id: string;
  category_id: string;
  name: string;
  description: string;
  image_url?: string;
  default_price_xof: number;
  is_active: number;
}

export interface LpService {
  id: string;
  name: string;
  description: string;
  image_url?: string;
  default_price_xof: number;
  duration_hours: number;
  conditions_text: string;
  is_active: number;
}

export interface LpGarmentServicePrice {
  id: string;
  garment_id: string;
  service_id: string;
  price_xof: number;
}

export interface LpOrder {
  id: string;
  order_ref: string;
  customer_id: string;
  customer_first_name?: string;
  customer_last_name?: string;
  customer_phone?: string;
  customer_email?: string;
  customer_code?: string;
  customer_address?: string;
  status: string;
  priority: 'normal' | 'urgent' | 'express';
  fulfillment_mode: 'pickup' | 'delivery';
  deposited_at: string;
  expected_ready_at: string;
  ready_at?: string | null;
  picked_up_at?: string | null;
  subtotal_xof: number;
  extra_fees_xof: number;
  discount_xof: number;
  total_xof: number;
  paid_xof: number;
  refunded_xof: number;
  balance_xof: number;
  payment_status: 'unpaid' | 'partial' | 'paid';
  items_count: number;
  notes?: string;
  cancel_reason?: string;
  deposit_photos?: string[];
  created_by_name?: string;
  is_delayed?: boolean;
  created_at: string;
}

export interface LpOrderItem {
  id: string;
  order_id: string;
  item_tag_code: string;
  garment_id?: string;
  garment_name: string;
  service_id?: string;
  service_name: string;
  quantity: number;
  unit_price_xof: number;
  line_total_xof: number;
  color?: string;
  brand?: string;
  description?: string;
  defects?: string;
  stains?: string;
  accessories?: string;
  special_instructions?: string;
  item_status: string;
  picked_up_qty: number;
}

export interface LpPayment {
  id: string;
  payment_ref: string;
  order_id?: string;
  order_ref?: string;
  shop_sale_id?: string;
  source_type: 'pressing' | 'boutique';
  customer_id?: string;
  customer_first_name?: string;
  customer_last_name?: string;
  amount_xof: number;
  method: string;
  is_digital: number;
  external_ref?: string;
  status: string;
  cashier_name?: string;
  notes?: string;
  created_at: string;
}

export interface LpProduct {
  id: string;
  sku: string;
  name: string;
  category: string;
  item_kind: 'boutique' | 'consumable';
  image_url?: string;
  description?: string;
  purchase_price_xof: number;
  sale_price_xof: number;
  compare_at_price_xof?: number;
  stock_qty: number;
  alert_threshold: number;
  unit_label: string;
  supplier_id?: string;
  supplier_name?: string;
  is_active: number;
}

export interface LpCashSession {
  id: string;
  cashier_id: string;
  cashier_name: string;
  opening_float_xof: number;
  cash_in_xof: number;
  cash_out_xof: number;
  cash_payments_xof: number;
  digital_payments_xof: number;
  refunds_cash_xof: number;
  theoretical_cash_xof: number;
  counted_cash_xof: number | null;
  discrepancy_xof: number | null;
  discrepancy_note?: string;
  status: 'open' | 'closed' | 'validated';
  opened_at: string;
  closed_at?: string | null;
  validated_by?: string;
}

export interface LpDelivery {
  id: string;
  order_id: string;
  order_ref?: string;
  customer_id: string;
  customer_first_name?: string;
  customer_last_name?: string;
  address: string;
  phone: string;
  fee_xof: number;
  scheduled_at?: string;
  driver_employee_id?: string;
  driver_name?: string;
  status: string;
  proof_note?: string;
  delivered_at?: string | null;
  total_xof?: number;
  balance_xof?: number;
}

export interface LpEmployee {
  id: string;
  first_name: string;
  last_name: string;
  phone?: string;
  email?: string;
  job_title?: string;
  role: 'admin' | 'receptionist' | 'technician' | 'cashier' | 'driver';
  login_identifier: string;
  permissions_json?: string;
  status: 'active' | 'suspended' | 'inactive';
  hired_at?: string;
  last_login_at?: string;
}

export type LpNavTab =
  | 'dashboard'
  | 'customers'
  | 'garments'
  | 'orders'
  | 'workflow'
  | 'pickups'
  | 'payments'
  | 'cash'
  | 'boutique'
  | 'stock'
  | 'delivery'
  | 'notifications'
  | 'expenses'
  | 'reports'
  | 'employees'
  | 'storefront'
  | 'online_tracking'
  | 'messages'
  | 'settings'
  | 'support';
