import { z } from "zod";

export const areaInput = z.object({
  name: z.string().min(1),
  nameUr: z.string().nullish(),
  deliveryFee: z.coerce.number().int().min(0).default(0),
  deliveryDays: z.array(z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"])).default([]),
  riderUserId: z.string().uuid().nullish(),
});
