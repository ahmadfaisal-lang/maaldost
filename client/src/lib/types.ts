/** Shapes of the API responses the pages render (dates arrive as ISO strings). */
import type { AnimalType, HandoffReason, OrderSource, OrderStatus, PaymentMethod, PaymentStatus, ProductCategory, Purpose, Role } from "@shared/types";

type D = string;

export interface Area {
  id: string;
  name: string;
  nameUr: string | null;
  deliveryFee: number;
  deliveryDays: string[];
  riderUserId: string | null;
}

export interface Product {
  id: string;
  name: string;
  nameUr: string | null;
  brand: string | null;
  category: ProductCategory;
  animalTypes: AnimalType[];
  purpose: Purpose[];
  proteinPct: number | null;
  bagKg: number;
  pricePerBag: number;
  priceUpdatedAt: D | null;
  stockBags: number;
  active: boolean;
  description: string;
  descriptionUr: string | null;
  embeddingModel: string | null;
  isSample: boolean;
}

export interface Farmer {
  id: string;
  phone: string;
  name: string | null;
  village: string | null;
  areaId: string | null;
  creditLimit: number;
  optInReminders: boolean;
  optInPriceUpdates: boolean;
  optedOutAt: D | null;
  lastMessageAt: D | null;
  lastConversationId: number | null;
  notes: string | null;
  isSample: boolean;
}

export interface OrderItem {
  id: string;
  productId: string;
  productName: string;
  bagKg: number;
  qtyBags: number;
  unitPrice: number;
  lineTotal: number;
}

export interface Order {
  id: string;
  code: string;
  farmerId: string;
  status: OrderStatus;
  source: OrderSource;
  areaId: string | null;
  address: string | null;
  deliveryDate: string | null;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  subtotal: number;
  deliveryFee: number;
  total: number;
  items: OrderItem[];
  createdAt: D;
  confirmedAt: D | null;
  dispatchedAt: D | null;
  deliveredAt: D | null;
  cancelledAt: D | null;
}

export interface OrderRow extends Order {
  farmerName: string | null;
  farmerPhone: string | null;
  areaName: string | null;
  bags: number;
  paid: number;
}

export interface Payment {
  id: string;
  farmerId: string;
  orderId: string | null;
  amount: number;
  method: PaymentMethod;
  txnId: string | null;
  proofUrl: string | null;
  extracted: unknown;
  status: "claimed" | "verified" | "rejected";
  verifiedAt: D | null;
  createdAt: D;
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  phone: string | null;
  chatwootAgentId: number | null;
}

export interface ServiceHealth {
  ok: boolean;
  dryRun: boolean;
  services: Record<string, { ok: boolean; label: string }>;
}

export interface Kpis {
  orders: number;
  revenue: number;
  bags: number;
  pendingPayments: number;
  pendingAmount: number;
  chats: number;
  handoffs: number;
  aiHandledPct: number | null;
  avgAiReplySec: number | null;
  avgHumanReplyMin: number | null;
}

export interface AiInteraction {
  id: string;
  at: D;
  inputType: string;
  intent: string | null;
  handoff: boolean;
  handoffReason: HandoffReason | null;
  toolsUsed: string[];
  dryRun: boolean;
  transcript: string | null;
  inputText: string | null;
  replyText: string | null;
}

export interface CapStatus {
  limit: number;
  sentToday: number;
  remaining: number;
  minGapSeconds: number;
  maxGapSeconds: number;
}

export type { RationResult } from "@shared/ration";
