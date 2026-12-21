/** SAMPLE seed data. Every value here is a placeholder for demos and must be replaced by the dealer. */
import type { AnimalType, ProductCategory, Purpose, Species, Stage } from "@shared/types";

export interface SeedProduct {
  key: string;
  name: string;
  nameUr: string;
  category: ProductCategory;
  animalTypes: AnimalType[];
  purpose: Purpose[];
  proteinPct?: number;
  fatPct?: number;
  fiberPct?: number;
  bagKg: number;
  pricePerBag: number;
  stockBags: number;
  description: string;
  descriptionUr: string;
}

export const PRODUCTS: SeedProduct[] = [
  {
    key: "milk20",
    name: "Milk Booster Wanda 20% (sample)",
    nameUr: "ملک بوسٹر ونڈا 20%",
    category: "wanda",
    animalTypes: ["buffalo", "cow"],
    purpose: ["milk"],
    proteinPct: 20,
    fatPct: 4,
    fiberPct: 10,
    bagKg: 40,
    pricePerBag: 3600,
    stockBags: 180,
    description: "High-protein concentrate for milking buffaloes and cows. Helps increase milk yield when fed with green fodder. Doodh barhane wali wanda.",
    descriptionUr: "دودھ دینے والی بھینسوں اور گائیوں کے لیے زیادہ پروٹین والا ونڈا۔ دودھ بڑھانے کے لیے۔",
  },
  {
    key: "doodh16",
    name: "Doodh Plus Wanda 16% (sample)",
    nameUr: "دودھ پلس ونڈا 16%",
    category: "wanda",
    animalTypes: ["buffalo", "cow"],
    purpose: ["milk", "maintenance"],
    proteinPct: 16,
    fatPct: 3.5,
    fiberPct: 12,
    bagKg: 40,
    pricePerBag: 2950,
    stockBags: 240,
    description: "Economy milking feed for buffaloes and cows giving average milk. Daily wanda for doodh wali bhains.",
    descriptionUr: "درمیانہ دودھ دینے والے جانوروں کے لیے سستا ونڈا۔",
  },
  {
    key: "fat16",
    name: "Fattening Feed 16% (sample)",
    nameUr: "فیٹننگ فیڈ 16%",
    category: "wanda",
    animalTypes: ["buffalo", "cow", "calf"],
    purpose: ["fattening", "growth"],
    proteinPct: 16,
    bagKg: 40,
    pricePerBag: 2850,
    stockBags: 120,
    description: "Energy-rich feed for fattening young bulls (katta) and growing heifers. Weight gain / mota karne ke liye.",
    descriptionUr: "کٹوں اور بچھڑوں کو موٹا کرنے اور وزن بڑھانے کے لیے۔",
  },
  {
    key: "dry14",
    name: "Dry Cow Feed 14% (sample)",
    nameUr: "خشک جانور فیڈ 14%",
    category: "wanda",
    animalTypes: ["buffalo", "cow"],
    purpose: ["maintenance"],
    proteinPct: 14,
    bagKg: 40,
    pricePerBag: 2500,
    stockBags: 90,
    description: "Feed for dry (soki) and pregnant animals in the last months before calving. Keeps body condition without over-feeding.",
    descriptionUr: "سوکی اور گابھن جانوروں کے لیے۔",
  },
  {
    key: "calf",
    name: "Calf Starter (sample)",
    nameUr: "کاف سٹارٹر",
    category: "wanda",
    animalTypes: ["calf"],
    purpose: ["growth"],
    proteinPct: 20,
    bagKg: 25,
    pricePerBag: 2600,
    stockBags: 60,
    description: "Starter feed for young calves (katta/katti) from 2 weeks of age, for healthy growth and early weaning.",
    descriptionUr: "چھوٹے کٹے کٹیوں کے لیے سٹارٹر فیڈ۔",
  },
  {
    key: "binola",
    name: "Binola Khal (sample)",
    nameUr: "بنولہ کھل",
    category: "binola",
    animalTypes: ["buffalo", "cow"],
    purpose: ["milk", "maintenance"],
    proteinPct: 22,
    fatPct: 6,
    bagKg: 40,
    pricePerBag: 4200,
    stockBags: 150,
    description: "Cottonseed cake (binola khal). Traditional protein and fat source for milking animals; mix with wanda and chokar.",
    descriptionUr: "بنولے کی کھل، دودھ والے جانوروں کے لیے روایتی خوراک۔",
  },
  {
    key: "sarson",
    name: "Sarson Khal (sample)",
    nameUr: "سرسوں کھل",
    category: "khal",
    animalTypes: ["buffalo", "cow", "goat"],
    purpose: ["milk", "maintenance"],
    proteinPct: 32,
    bagKg: 40,
    pricePerBag: 4500,
    stockBags: 80,
    description: "Mustard oil cake (sarson khal). High protein; feed in small amounts mixed with other feed.",
    descriptionUr: "سرسوں کی کھل، زیادہ پروٹین۔",
  },
  {
    key: "chokar",
    name: "Chokar Wheat Bran (sample)",
    nameUr: "چوکر",
    category: "chokar",
    animalTypes: ["buffalo", "cow", "goat", "sheep"],
    purpose: ["maintenance", "milk"],
    proteinPct: 14,
    fiberPct: 11,
    bagKg: 40,
    pricePerBag: 1800,
    stockBags: 200,
    description: "Wheat bran (chokar). Cheap filler with fibre; mix with khal and wanda.",
    descriptionUr: "گندم کا چوکر۔",
  },
  {
    key: "mineral",
    name: "Mineral Mix (sample)",
    nameUr: "منرل مکسچر",
    category: "mineral_mix",
    animalTypes: ["buffalo", "cow", "goat", "sheep", "calf"],
    purpose: ["milk", "growth", "maintenance"],
    bagKg: 10,
    pricePerBag: 1500,
    stockBags: 70,
    description: "Mineral and vitamin mixture (phakki). Small daily amount for all animals; supports milk and fertility.",
    descriptionUr: "معدنیات اور وٹامن کا مکسچر۔",
  },
  {
    key: "silage",
    name: "Maize Silage Bale (sample)",
    nameUr: "مکئی سائیلج",
    category: "silage",
    animalTypes: ["buffalo", "cow"],
    purpose: ["milk", "maintenance"],
    bagKg: 100,
    pricePerBag: 1600,
    stockBags: 40,
    description: "Fermented maize fodder (silage / achaar) in 100 kg bales. Green fodder replacement when chara is short.",
    descriptionUr: "مکئی کا اچار (سائیلج)۔",
  },
  {
    key: "goat",
    name: "Goat & Sheep Feed (sample)",
    nameUr: "بکری بھیڑ فیڈ",
    category: "wanda",
    animalTypes: ["goat", "sheep"],
    purpose: ["milk", "fattening"],
    proteinPct: 16,
    bagKg: 40,
    pricePerBag: 2700,
    stockBags: 50,
    description: "Concentrate for goats (bakri) and sheep (bheer): milk and fattening.",
    descriptionUr: "بکریوں اور بھیڑوں کے لیے ونڈا۔",
  },
];

export interface SeedRule {
  species: Species;
  stage: Stage;
  baseKgPerDay: number;
  kgPerLitreMilk: number;
  maxKgPerDay: number;
  product: string;
  notes: string;
}

const N = "SAMPLE values for demos only: general guidance, confirm with the dealer / a nutritionist.";
export const RATION_RULES: SeedRule[] = [
  { species: "buffalo", stage: "milking", baseKgPerDay: 1.5, kgPerLitreMilk: 0.4, maxKgPerDay: 8, product: "milk20", notes: N },
  { species: "cow", stage: "milking", baseKgPerDay: 1.0, kgPerLitreMilk: 0.4, maxKgPerDay: 7, product: "milk20", notes: N },
  { species: "buffalo", stage: "dry", baseKgPerDay: 1.5, kgPerLitreMilk: 0, maxKgPerDay: 2, product: "dry14", notes: N },
  { species: "cow", stage: "dry", baseKgPerDay: 1.25, kgPerLitreMilk: 0, maxKgPerDay: 2, product: "dry14", notes: N },
  { species: "buffalo", stage: "heifer", baseKgPerDay: 1.5, kgPerLitreMilk: 0, maxKgPerDay: 2, product: "fat16", notes: N },
  { species: "cow", stage: "heifer", baseKgPerDay: 1.25, kgPerLitreMilk: 0, maxKgPerDay: 2, product: "fat16", notes: N },
  { species: "buffalo", stage: "calf", baseKgPerDay: 0.75, kgPerLitreMilk: 0, maxKgPerDay: 1.5, product: "calf", notes: N },
  { species: "cow", stage: "calf", baseKgPerDay: 0.5, kgPerLitreMilk: 0, maxKgPerDay: 1.25, product: "calf", notes: N },
  { species: "buffalo", stage: "fattening", baseKgPerDay: 2.5, kgPerLitreMilk: 0, maxKgPerDay: 4, product: "fat16", notes: N },
  { species: "cow", stage: "fattening", baseKgPerDay: 2.0, kgPerLitreMilk: 0, maxKgPerDay: 3.5, product: "fat16", notes: N },
  { species: "goat", stage: "milking", baseKgPerDay: 0.25, kgPerLitreMilk: 0.3, maxKgPerDay: 1, product: "goat", notes: N },
  { species: "goat", stage: "fattening", baseKgPerDay: 0.4, kgPerLitreMilk: 0, maxKgPerDay: 0.6, product: "goat", notes: N },
  { species: "sheep", stage: "fattening", baseKgPerDay: 0.4, kgPerLitreMilk: 0, maxKgPerDay: 0.6, product: "goat", notes: N },
];

export const AREAS = [
  { name: "Chak 12", nameUr: "چک 12", deliveryFee: 300, deliveryDays: ["mon", "thu"] },
  { name: "Chak 45", nameUr: "چک 45", deliveryFee: 400, deliveryDays: ["tue", "fri"] },
  { name: "City Town", nameUr: "سٹی ٹاؤن", deliveryFee: 0, deliveryDays: ["mon", "tue", "wed", "thu", "fri", "sat"] },
  { name: "Bypass Road", nameUr: "بائی پاس روڈ", deliveryFee: 200, deliveryDays: ["wed", "sat"] },
];

export const FEEDING_GUIDE = `# Feeding Guide (SAMPLE)
This is a SAMPLE guide for demos. Amounts are general and must be confirmed with the dealer or a nutritionist.

## Milking buffaloes (doodh wali bhains)
A milking buffalo needs green fodder (sabz chara), dry fodder (bhoosa/toori) and concentrate (wanda).
Give about 1.5 kg wanda for body maintenance plus about 400 grams for every litre of milk. Do not give more than 8 kg wanda per day.
Split wanda into two meals, at milking time morning and evening. Doodh barhane ke liye wanda roz do waqt dein.
For high-yield buffaloes use a high-protein wanda (around 20% protein) such as a milk booster feed.

## Milking cows (doodh wali gaye)
Cows need about 1 kg wanda for maintenance plus about 400 grams per litre of milk, up to about 7 kg per day.
Crossbred cows giving more than 12 litres need good-quality green fodder or silage too.

## Dry and pregnant animals (soki aur gaban)
Dry animals do not need milk feed. Give 1.25 to 1.5 kg of a lower-protein feed per day and plenty of fodder.
In the last two months of pregnancy increase slightly so the animal is ready for calving. Do not make the animal too fat.

## Calves (katta / katti)
Start calf starter from about two weeks of age, a handful at a time, and keep fresh water available.
Young calves eat about 0.5 to 1.5 kg starter per day depending on age.

## Fattening (mota karna)
For fattening young bulls give 2 to 4 kg of an energy-rich fattening feed per day with dry fodder.
Increase slowly over two weeks; sudden changes upset the stomach.

## Goats and sheep (bakri aur bheer)
Goats giving milk need about 250 grams of feed plus about 300 grams per litre of milk.
Fattening goats and sheep need about 400 to 600 grams per day.

## Mixing wanda with khal and chokar
Many farmers mix wanda with binola khal and chokar at home. Keep the mix consistent day to day.
Sarson khal is strong; give small amounts only.

## Minerals and water
Give mineral mixture (phakki) every day in small amounts. Clean water must always be available; a milking buffalo drinks 60 to 80 litres a day.

## Storage of feed (wanda kaise rakhein)
Keep bags off the floor on wooden pallets, in a dry shaded place, away from walls. Damp (nami) feed grows fungus which is harmful.
Use older bags first. Close opened bags properly and use them within two weeks.

## When to call the vet
If an animal stops eating, has fever, swelling, bloating, diarrhoea, blood in milk or any other sign of illness, call the vet immediately.
The feed shop cannot give medical advice.
`;

export const FAQS: Array<{ question: string; answer: string; answerUr?: string }> = [
  { question: "Do you deliver feed to villages?", answer: "Yes. We deliver to our listed areas on fixed days. Delivery fee depends on the area (sample: Rs 0 to Rs 400).", answerUr: "Ji haan, hum apne areas mein muqarrar dinon par delivery karte hain." },
  { question: "What payment methods do you accept?", answer: "Cash on delivery, JazzCash, Easypaisa and bank transfer. Regular customers can get credit (udhaar) within their limit.", answerUr: "Cash, JazzCash, Easypaisa aur bank transfer. Purane customers ko udhaar limit ke andar." },
  { question: "How do I pay with JazzCash or Easypaisa?", answer: "Send the payment to the shop account and send the screenshot here on WhatsApp. Staff will confirm it.", answerUr: "Payment kar ke screenshot WhatsApp par bhej dein, staff confirm karega." },
  { question: "What are your opening hours?", answer: "Sample hours: every day 8:00 am to 8:00 pm.", answerUr: "Roz subah 8 se raat 8 baje tak." },
  { question: "What is the bag size?", answer: "Most wanda and khal bags are 40 kg. Calf starter is 25 kg, mineral mix 10 kg and silage bales 100 kg.", answerUr: "Zyada tar bori 40 kg ki hai." },
  { question: "How should I store feed?", answer: "Keep bags on pallets off the floor in a dry, shaded place. Damp feed gets fungus. Use older bags first.", answerUr: "Bori zameen se ooper, sookhi aur saaye wali jagah rakhein." },
  { question: "How long does feed stay fresh?", answer: "Unopened bags stay good for about 2 to 3 months when stored dry. Use opened bags within 2 weeks.", answerUr: "Band bori 2 se 3 mahine, khuli bori 2 hafte mein istemal karein." },
  { question: "Do you give credit (udhaar)?", answer: "Yes, for regular customers within a credit limit set by the shop. The balance should be cleared within 30 days.", answerUr: "Ji, purane customers ko limit ke andar udhaar milta hai, 30 din mein ada karein." },
  { question: "Can I cancel my order?", answer: "Yes, before it is dispatched. After dispatch please talk to our staff.", answerUr: "Rawangi se pehle cancel ho sakta hai." },
  { question: "How can I track my order?", answer: "After confirming you get an order code (like MD-1042) and a tracking link. You can also ask here on WhatsApp.", answerUr: "Order code aur tracking link milta hai." },
  { question: "Is there a minimum order?", answer: "Sample policy: minimum 2 bags for delivery. Any amount for shop pickup.", answerUr: "Delivery ke liye kam az kam 2 bori." },
  { question: "Do you give discounts on bulk orders?", answer: "For 50 bags or more our staff can offer a special price. Ask to talk to a person.", answerUr: "50 bori ya zyada par staff se baat karein." },
  { question: "Can you advise on sick animals?", answer: "No. We are a feed shop and cannot give medical advice. Please contact the vet immediately.", answerUr: "Bemaar jaanwar ke liye foran vet se raabta karein." },
  { question: "How much water does a buffalo need?", answer: "A milking buffalo can drink 60 to 80 litres of clean water a day. Keep water available all the time.", answerUr: "Doodh wali bhains roz 60 se 80 litre paani peeti hai." },
  { question: "Can I stop the reminder messages?", answer: "Yes. Reply STOP (or 'band karo') at any time and we will stop reminders and price updates.", answerUr: "STOP ya 'band karo' likhein." },
];

export interface SeedFarmer {
  key: string;
  name: string;
  phone: string;
  village: string;
  area: string;
  creditLimit: number;
  optInReminders: boolean;
  optInPriceUpdates: boolean;
  optedOut?: boolean;
  herd: Array<{ species: Species; stage: Stage; count: number; avgMilkLitres?: number }>;
}

export const FARMERS: SeedFarmer[] = [
  { key: "aslam", name: "Muhammad Aslam (sample)", phone: "+923000000101", village: "Chak 12", area: "Chak 12", creditLimit: 50000, optInReminders: true, optInPriceUpdates: true, herd: [{ species: "buffalo", stage: "milking", count: 5, avgMilkLitres: 8 }] },
  { key: "rasool", name: "Ghulam Rasool (sample)", phone: "+923000000102", village: "Chak 45", area: "Chak 45", creditLimit: 60000, optInReminders: true, optInPriceUpdates: false, herd: [{ species: "cow", stage: "milking", count: 3, avgMilkLitres: 10 }, { species: "buffalo", stage: "dry", count: 2 }] },
  { key: "shahid", name: "Shahid Iqbal (sample)", phone: "+923000000103", village: "City Town", area: "City Town", creditLimit: 100000, optInReminders: true, optInPriceUpdates: true, herd: [{ species: "buffalo", stage: "milking", count: 12, avgMilkLitres: 7 }] },
  { key: "bashir", name: "Bashir Ahmad (sample)", phone: "+923000000104", village: "Bypass Road", area: "Bypass Road", creditLimit: 0, optInReminders: false, optInPriceUpdates: true, herd: [{ species: "cow", stage: "milking", count: 2, avgMilkLitres: 12 }] },
  { key: "nasreen", name: "Nasreen Bibi (sample)", phone: "+923000000105", village: "Chak 12", area: "Chak 12", creditLimit: 10000, optInReminders: true, optInPriceUpdates: true, herd: [{ species: "goat", stage: "milking", count: 4, avgMilkLitres: 1.5 }] },
  { key: "riaz", name: "Riaz Hussain (sample)", phone: "+923000000106", village: "Chak 45", area: "Chak 45", creditLimit: 80000, optInReminders: false, optInPriceUpdates: false, herd: [{ species: "buffalo", stage: "fattening", count: 20 }] },
  { key: "kashif", name: "Kashif Mehmood (sample)", phone: "+923000000107", village: "City Town", area: "City Town", creditLimit: 30000, optInReminders: false, optInPriceUpdates: false, optedOut: true, herd: [{ species: "buffalo", stage: "milking", count: 6, avgMilkLitres: 9 }] },
  { key: "sattar", name: "Abdul Sattar (sample)", phone: "+923000000108", village: "Bypass Road", area: "Bypass Road", creditLimit: 0, optInReminders: false, optInPriceUpdates: false, herd: [] },
];

/** Orders relative to "now" (days ago). */
export const ORDERS: Array<{
  farmer: string;
  daysAgo: number;
  status: "confirmed" | "dispatched" | "delivered";
  paymentMethod: "cash" | "jazzcash" | "easypaisa" | "credit";
  paid: boolean;
  items: Array<{ product: string; qty: number }>;
  claimed?: boolean;
}> = [
  { farmer: "aslam", daysAgo: 15, status: "delivered", paymentMethod: "cash", paid: true, items: [{ product: "milk20", qty: 10 }] },
  { farmer: "rasool", daysAgo: 20, status: "delivered", paymentMethod: "credit", paid: false, items: [{ product: "doodh16", qty: 14 }, { product: "dry14", qty: 4 }] },
  { farmer: "shahid", daysAgo: 3, status: "delivered", paymentMethod: "jazzcash", paid: true, items: [{ product: "milk20", qty: 25 }, { product: "mineral", qty: 2 }] },
  { farmer: "shahid", daysAgo: 33, status: "delivered", paymentMethod: "cash", paid: true, items: [{ product: "milk20", qty: 25 }] },
  { farmer: "bashir", daysAgo: 1, status: "dispatched", paymentMethod: "cash", paid: false, items: [{ product: "milk20", qty: 4 }] },
  { farmer: "riaz", daysAgo: 0, status: "confirmed", paymentMethod: "easypaisa", paid: false, claimed: true, items: [{ product: "fat16", qty: 30 }] },
  { farmer: "nasreen", daysAgo: 6, status: "delivered", paymentMethod: "cash", paid: true, items: [{ product: "goat", qty: 2 }] },
];
