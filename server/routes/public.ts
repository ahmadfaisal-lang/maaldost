/** /api/public/*: landing page, catalog and order tracking (no login). */
import { Router } from "express";
import { AreaModel, DealerModel, OrderModel, ProductModel, type Area, type Dealer, type Order, type Product } from "../db/models";
import { HttpError, withPublic } from "./http";

export const publicRouter = Router();

publicRouter.get(
  "/landing",
  withPublic(async () => {
    const d = await DealerModel.findOne({}, { name: 1, slug: 1, whatsappNumber: 1 }).sort({ createdAt: 1 }).lean<Dealer>().catch(() => null);
    return { dealer: d ? { name: d.name, slug: d.slug, whatsappNumber: d.whatsappNumber } : null };
  }),
);

publicRouter.get(
  "/catalog/:slug",
  withPublic(async (_req, params) => {
    const d = await DealerModel.findOne({ slug: params.slug }).lean<Dealer>();
    if (!d) throw new HttpError(404, "Catalog not found");
    const products = await ProductModel.find({ dealerId: d.id, active: true }, { embedding: 0 }).sort({ category: 1, name: 1 }).lean<Product[]>();
    return {
      dealer: { name: d.name, city: d.city, number: d.whatsappNumber ?? d.phone },
      products: products.map((p) => ({
        id: p.id,
        name: p.name,
        nameUr: p.nameUr,
        category: p.category,
        description: p.description,
        pricePerBag: p.pricePerBag,
        bagKg: p.bagKg,
        proteinPct: p.proteinPct,
        stockBags: p.stockBags,
        isSample: p.isSample,
      })),
    };
  }),
);

publicRouter.get(
  "/track/:token",
  withPublic(async (_req, params) => {
    const o = await OrderModel.findOne({ publicToken: params.token }).lean<Order>();
    if (!o || o.status === "draft") throw new HttpError(404, "Order not found");
    const [d, area] = await Promise.all([DealerModel.findById(o.dealerId, { name: 1 }).lean(), o.areaId ? AreaModel.findById(o.areaId).lean<Area>() : null]);
    return {
      dealerName: d?.name ?? null,
      areaName: area?.name ?? null,
      order: {
        code: o.code,
        status: o.status,
        confirmedAt: o.confirmedAt,
        dispatchedAt: o.dispatchedAt,
        deliveredAt: o.deliveredAt,
        deliveryDate: o.deliveryDate,
        deliveryFee: o.deliveryFee,
        total: o.total,
        paymentMethod: o.paymentMethod,
        paymentStatus: o.paymentStatus,
        items: o.items.map((i) => ({ id: i.id, qtyBags: i.qtyBags, productName: i.productName, lineTotal: i.lineTotal })),
      },
    };
  }),
);
