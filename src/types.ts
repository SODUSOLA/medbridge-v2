export type RoleId = 'admin' | 'pharmacist' | 'procurement' | 'inventory' | 'network';

export type FacilityType =
  | 'General Hospital'
  | 'Specialist Hospital'
  | 'Teaching Hospital'
  | 'Primary Health Centre'
  | 'Private Hospital';

export interface Facility {
  id: string;
  name: string;
  short: string;
  type: FacilityType;
  lga: string;
  state: string;
  address: string;
  lat: number;
  lon: number;
  phone: string;
  email: string;
  verified: 'Verified' | 'Pending verification';
  participating: boolean;
  /** Demonstration catchment population (illustrative, not WorldPop output). */
  catchment: number;
  scenario?: string;
  hasInventory: boolean;
  /** Pharmacy opening hours (demo). */
  open24h: boolean;
  hours: [number, number];
  /** Direct pharmacy/emergency line for urgent resource calls (demo number). */
  emergencyLine: string;
  /** Typical time to respond to a network request, in minutes (demo). */
  avgResponseMins: number;
}

export interface Product {
  id: string;
  name: string;
  category: string;
  strength: string;
  unit: string;
  unitPrice: number; // NGN reference price (demo)
  coldChain: boolean;
  tags: string[]; // clinical commodity groups used by signal mapping
}

export interface Batch {
  id: string;
  batchNo: string;
  qty: number;
  expiry: string; // ISO date
  received: string; // ISO date
  supplierId: string;
  recalled?: boolean;
}

export interface StockItem {
  productId: string;
  minLevel: number;
  supplierId: string;
  batches: Batch[];
  updatedAt: string;
}

export type MovementType = 'receive' | 'issue' | 'adjust' | 'transfer-in' | 'transfer-out' | 'write-off';

export interface Movement {
  id: string;
  facilityId: string;
  productId: string;
  type: MovementType;
  qty: number; // positive number; type tells direction
  batchNo: string;
  date: string;
  by: string;
  note?: string;
}

export interface CatalogueItem {
  productId: string;
  price: number;
  moq: number;
  leadDays: number;
  availability: 'In stock' | 'Limited' | 'Out of stock';
}

export interface Supplier {
  id: string;
  name: string;
  location: string;
  phone: string;
  email: string;
  rating: number;
  nafdacListed: boolean;
  catalogue: CatalogueItem[];
}

export type POStatus = 'Draft' | 'Submitted' | 'Confirmed' | 'Delivered' | 'Cancelled';

export interface PurchaseOrder {
  id: string;
  number: string;
  facilityId: string;
  supplierId: string;
  lines: { productId: string; qty: number; unitPrice: number }[];
  status: POStatus;
  createdAt: string;
  expectedAt: string;
  createdBy: string;
  fromRecommendation?: boolean;
  /** Reference (highest catalogue) price total, used to estimate savings. */
  benchmarkTotal?: number;
  history: { status: POStatus; at: string; by: string }[];
}

export interface RecDecision {
  status: 'approved' | 'dismissed' | 'review';
  at: string;
  by: string;
  note?: string;
}

export interface Listing {
  id: string;
  facilityId: string;
  productId: string;
  qty: number;
  batchNo: string;
  expiry: string;
  status: 'Available' | 'Reserved' | 'Withdrawn';
  confirmedAt: string;
  note?: string;
}

export type TransferStatus =
  | 'Submitted'
  | 'Receiver approved'
  | 'Supplier approved'
  | 'Verified'
  | 'In transit'
  | 'Completed'
  | 'Declined'
  | 'Cancelled';

export interface TransferRequest {
  id: string;
  ref: string;
  requestingFacilityId: string;
  supplyingFacilityId: string;
  listingId?: string;
  productId: string;
  qty: number;
  urgency: 'Routine' | 'Urgent' | 'Critical';
  status: TransferStatus;
  batchNo?: string;
  expiry?: string;
  createdAt: string;
  note?: string;
  /** Sent as part of an SOS emergency broadcast. */
  sos?: boolean;
  history: { status: TransferStatus; at: string; by: string; note?: string }[];
}

export interface Signal {
  id: string;
  disease: string;
  state: string;
  lat: number;
  lon: number;
  current: number;
  previous: number;
  period: string;
  prevPeriod: string;
  reportDate: string;
  source: string;
  origin: 'demo' | 'imported';
  severity: 'High' | 'Moderate' | 'Low';
  measure: string;
}

export interface Activity {
  id: string;
  facilityId: string;
  at: string;
  kind: 'inventory' | 'procurement' | 'network' | 'intelligence' | 'system';
  text: string;
  by: string;
}

export interface FacilitySettings {
  serviceLevel: 0.9 | 0.95 | 0.99;
  reviewDays: number;
  horizonWeeks: number;
  shareSurplus: boolean;
  nearExpiryDays: number;
}

export interface DataSourceInfo {
  id: string;
  name: string;
  provides: string;
  status: 'Demo values' | 'Imported' | 'Not connected' | 'Synthetic' | 'Live';
  publisher: string;
  period: string;
  lastUpdated: string;
  url: string;
}

export interface DB {
  version: number;
  createdAt: string;
  /** Monday of the first week in the consumption series. */
  weekStart: string;
  facilities: Facility[];
  products: Product[];
  stock: Record<string, StockItem[]>; // facilityId -> items
  /** facilityId -> productId -> weekly consumption. Last element = current (partial) week. */
  consumption: Record<string, Record<string, number[]>>;
  movements: Movement[];
  suppliers: Supplier[];
  pos: PurchaseOrder[];
  decisions: Record<string, RecDecision>; // `${facilityId}:${productId}`
  listings: Listing[];
  transfers: TransferRequest[];
  signals: Signal[];
  activity: Activity[];
  settings: Record<string, FacilitySettings>;
  sources: DataSourceInfo[];
}

export interface Session {
  name: string;
  role: RoleId;
  facilityId: string;
  email: string;
}
