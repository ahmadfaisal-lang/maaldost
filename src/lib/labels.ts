import type { Species, Stage } from "@/db/schema";

export const speciesUr: Record<Species, { one: string; many: string }> = {
  buffalo: { one: "bhains", many: "bhainsein" },
  cow: { one: "gaye", many: "gayein" },
  goat: { one: "bakri", many: "bakriyan" },
  sheep: { one: "bheer", many: "bheren" },
};

export const stageUr: Record<Stage, string> = {
  milking: "doodh wali",
  dry: "soki (khushk)",
  heifer: "jawan wachhi",
  calf: "bachha/katta",
  fattening: "fattening (mota karna)",
};

export const speciesEn: Record<Species, string> = { buffalo: "Buffalo", cow: "Cow", goat: "Goat", sheep: "Sheep" };
export const stageEn: Record<Stage, string> = {
  milking: "Milking",
  dry: "Dry",
  heifer: "Heifer",
  calf: "Calf",
  fattening: "Fattening",
};

export const SPECIES: Species[] = ["buffalo", "cow", "goat", "sheep"];
export const STAGES: Stage[] = ["milking", "dry", "heifer", "calf", "fattening"];

export function rs(amount: number): string {
  return `Rs ${Math.round(amount).toLocaleString("en-PK")}`;
}
