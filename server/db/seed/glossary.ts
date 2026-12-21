/**
 * Global farmer-word glossary (plan Section 6.1). Used for query expansion and filter extraction.
 * Dealers can add their own terms from the Knowledge page.
 */
import type { GlossaryEntry } from "@shared/search-core";

export const GLOSSARY: GlossaryEntry[] = [
  // feeds
  { term: "wanda", variants: ["vanda", "wnda", "ونڈا", "ونڈہ", "concentrate"], meaningEn: "concentrate feed cattle feed", category: "feed", filter: { category: "wanda" } },
  { term: "khal", variants: ["khall", "کھل", "oil cake", "khal binola"], meaningEn: "oil cake", category: "feed", filter: { category: "khal" } },
  { term: "binola", variants: ["binaula", "benola", "بنولہ", "بنولا", "cottonseed"], meaningEn: "cottonseed cottonseed cake", category: "feed", filter: { category: "binola" } },
  { term: "sarson khal", variants: ["sarson", "سرسوں", "سرسوں کھل", "mustard"], meaningEn: "mustard cake mustard oil cake", category: "feed", filter: { category: "khal" } },
  { term: "chokar", variants: ["choker", "چوکر", "bran"], meaningEn: "wheat bran", category: "feed", filter: { category: "chokar" } },
  { term: "bhoosa", variants: ["bhusa", "toori", "turi", "توڑی", "بھوسہ", "bhusa toori"], meaningEn: "wheat straw dry fodder", category: "feed", filter: { category: "fodder" } },
  { term: "chara", variants: ["sabz chara", "charah", "چارہ", "سبز چارہ", "barseem", "jowar", "makai chara"], meaningEn: "green fodder", category: "feed", filter: { category: "fodder" } },
  { term: "silage", variants: ["achaar", "achar", "سائیلج", "اچار", "silaj"], meaningEn: "silage fermented maize fodder", category: "feed", filter: { category: "silage" } },
  { term: "mineral", variants: ["mineral mix", "namak", "minral", "معدنیات", "پھکی", "phakki"], meaningEn: "mineral mixture salts vitamins", category: "feed", filter: { category: "mineral_mix" } },
  { term: "calf starter", variants: ["starter", "katta feed", "bachha feed"], meaningEn: "calf starter feed for young calves", category: "feed", filter: { category: "wanda", animal: "calf", purpose: "growth" } },
  // purpose
  { term: "doodh", variants: ["dudh", "milk", "دودھ", "doodh barhane", "doodh wali"], meaningEn: "milk milk production dairy", category: "purpose", filter: { purpose: "milk" } },
  { term: "barhane", variants: ["barhaye", "barhawa", "zyada", "ziada", "increase", "بڑھانے", "بڑھانے والا"], meaningEn: "increase boost booster high yield more", category: "purpose" },
  { term: "mota", variants: ["mota karna", "fattening", "gosht", "wazan", "موٹا", "گوشت", "وزن"], meaningEn: "fattening weight gain meat", category: "purpose", filter: { purpose: "fattening" } },
  { term: "growth", variants: ["barhotri", "nashonuma", "jawan", "نشوونما"], meaningEn: "growth young stock", category: "purpose", filter: { purpose: "growth" } },
  { term: "protein", variants: ["protin", "proteen", "پروٹین"], meaningEn: "protein", category: "nutrition" },
  { term: "chiknai", variants: ["fat", "fat wala", "چکنائی", "phat"], meaningEn: "fat butterfat", category: "nutrition" },
  // animals
  { term: "bhains", variants: ["majh", "mhj", "buffalo", "بھینس", "مجھ", "بھینسیں"], meaningEn: "buffalo", category: "animal", filter: { animal: "buffalo" } },
  { term: "gaye", variants: ["gaan", "gaa", "gau", "gaay", "cow", "گائے", "گاں"], meaningEn: "cow", category: "animal", filter: { animal: "cow" } },
  { term: "bakri", variants: ["goat", "بکری", "بکریاں"], meaningEn: "goat", category: "animal", filter: { animal: "goat" } },
  { term: "bheer", variants: ["sheep", "بھیڑ", "dumba"], meaningEn: "sheep", category: "animal", filter: { animal: "sheep" } },
  { term: "katta", variants: ["katti", "vachha", "wachha", "bachha", "calf", "کٹا", "کٹی", "بچھڑا", "وچھا"], meaningEn: "calf young animal", category: "animal", filter: { animal: "calf" } },
  { term: "soka", variants: ["soki", "khushk", "dry", "سوکی", "خشک"], meaningEn: "dry animal not milking", category: "stage" },
  { term: "garbh", variants: ["gaban", "gabhan", "pregnant", "حاملہ", "گابھن"], meaningEn: "pregnant", category: "stage" },
  { term: "sooi", variants: ["soi", "suee", "calving", "sui hui", "سوئی"], meaningEn: "recently calved fresh", category: "stage" },
  // commerce
  { term: "bori", variants: ["boori", "bag", "بوری", "bora"], meaningEn: "bag sack", category: "commerce" },
  { term: "rate", variants: ["qeemat", "keemat", "price", "bhao", "ریٹ", "قیمت", "بھاؤ"], meaningEn: "price rate", category: "commerce" },
  { term: "udhaar", variants: ["udhar", "credit", "ادھار", "khata"], meaningEn: "credit payment later", category: "commerce" },
  { term: "delivery", variants: ["bhejna", "pohnchana", "ghar tak", "ڈیلیوری", "pahunch"], meaningEn: "delivery home delivery", category: "commerce" },
  { term: "jazzcash", variants: ["jazz cash", "jaz cash", "جیز کیش"], meaningEn: "jazzcash mobile wallet payment", category: "commerce" },
  { term: "easypaisa", variants: ["easy paisa", "ایزی پیسہ"], meaningEn: "easypaisa mobile wallet payment", category: "commerce" },
  { term: "stock", variants: ["mojood", "available", "دستیاب", "سٹاک"], meaningEn: "stock availability", category: "commerce" },
  { term: "rakhna", variants: ["rakhein", "rakhen", "rakhain", "rakhte", "store", "storage", "sambhalna", "nami", "رکھنا", "رکھیں"], meaningEn: "storage store keep feed dry", category: "general" },
];
