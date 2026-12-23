/** Sends a farmer their own ledger sheet on WhatsApp: a PDF, or the same sheet as text when the file cannot go. */
import PDFDocument from "pdfkit";
import { money } from "@shared/format";
import { balanceText, buildLedgerSheet, ledgerSheetText, sheetDate, sheetTotals, type LedgerSheet } from "@shared/ledger-sheet";
import { formatPhoneLocal } from "@shared/phone";
import { OrderModel, type Farmer } from "../db/models";
import { chatwoot } from "../lib/chatwoot";
import { config } from "../lib/config";
import { waha } from "../lib/waha";
import { HttpError } from "../routes/http";
import { getDealer } from "./dealers";
import { getFarmer } from "./farmers";
import { ledgerFor } from "./ledger";

export async function ledgerSheetFor(dealerId: string, farmerId: string): Promise<LedgerSheet> {
  const entries = (await ledgerFor(dealerId, farmerId)).reverse();
  const orders = await OrderModel.find({ dealerId, _id: { $in: entries.map((e) => e.orderId).filter((id): id is string => !!id) } }, { items: 1 }).lean();
  const itemsOf = new Map(orders.map((o) => [o._id, o.items.map((i) => `${i.qtyBags} x ${i.productName}`).join(", ")]));
  return buildLedgerSheet(
    entries.map((e) => {
      const items = e.type === "debit" && e.orderId ? itemsOf.get(e.orderId) : undefined;
      return { at: e.at, type: e.type, amount: e.amount, detail: [e.note || (e.type === "debit" ? "Debit" : "Credit"), items].filter(Boolean).join(": ") };
    }),
  );
}

/** The PDF's built-in font has Latin letters only: Urdu script and emojis would print as wrong symbols. */
const latin = (s: string) => s.replace(/[^\x20-\x7E\u00A0-\u00FF]/g, "").replace(/\s+/g, " ").trim();

const GREEN = "#1e4d3a";
const PAGE = { margin: 40, tableEnd: 765, footer: 782 };
const COLUMNS = [
  { title: "Date", width: 70, align: "left" },
  { title: "Detail", width: 205, align: "left" },
  { title: "Debit (udhaar)", width: 80, align: "right" },
  { title: "Credit (jama)", width: 80, align: "right" },
  { title: "Balance", width: 80, align: "right" },
] as const;

export function ledgerPdf(sheet: LedgerSheet, who: { dealer: string; farmer: string | null; phone: string; date: Date }): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", margin: PAGE.margin, bufferPages: true, info: { Title: "Ledger sheet", Author: latin(who.dealer) } });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  const left = PAGE.margin;
  const width = COLUMNS.reduce((s, c) => s + c.width, 0);

  doc.font("Helvetica-Bold").fontSize(18).fillColor(GREEN).text(latin(who.dealer), left, 40, { width });
  doc.fontSize(12).fillColor("#222222").text("Ledger sheet (khaata)", { width });
  const name = latin(who.farmer ?? "");
  doc.moveDown(0.5).font("Helvetica").fontSize(10).text([name, formatPhoneLocal(who.phone)].filter(Boolean).join("  |  "), { width }).text(`Date: ${sheetDate(who.date)}`, { width });
  let y = doc.y + 12;

  const row = (cells: string[], style: { bold?: boolean; fill?: string; color?: string }) => {
    doc.font(style.bold ? "Helvetica-Bold" : "Helvetica").fontSize(9);
    const height = Math.max(...COLUMNS.map((c, i) => doc.heightOfString(cells[i], { width: c.width - 10 }))) + 10;
    if (y + height > PAGE.tableEnd) {
      doc.addPage();
      y = PAGE.margin;
      header();
      doc.font(style.bold ? "Helvetica-Bold" : "Helvetica").fontSize(9);
    }
    if (style.fill) doc.rect(left, y, width, height).fill(style.fill);
    doc.fillColor(style.color ?? "#222222");
    let x = left;
    COLUMNS.forEach((c, i) => {
      doc.text(cells[i], x + 5, y + 5, { width: c.width - 10, align: c.align });
      x += c.width;
    });
    y += height;
    doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.5).strokeColor("#dddddd").stroke();
  };
  const header = () => row(COLUMNS.map((c) => c.title), { bold: true, fill: GREEN, color: "#ffffff" });

  header();
  sheet.rows.forEach((r, i) =>
    row([sheetDate(r.at), latin(r.detail), r.type === "debit" ? money(r.amount) : "", r.type === "credit" ? money(r.amount) : "", money(r.balance)], { fill: i % 2 ? "#f6f3ea" : undefined }),
  );
  row(["", "Total", money(sheet.totalDebit), money(sheet.totalCredit), money(sheet.balance)], { bold: true, fill: "#eaf2ee" });
  if (y + 30 > PAGE.tableEnd) {
    doc.addPage();
    y = PAGE.margin;
  }
  doc.font("Helvetica-Bold").fontSize(13).fillColor(sheet.balance > 0 ? "#991b1b" : GREEN).text(balanceText(sheet.balance), left, y + 12, { width, align: "right" });

  const pages = doc.bufferedPageRange().count;
  for (let p = 0; p < pages; p++) {
    doc.switchToPage(p);
    doc.font("Helvetica").fontSize(8).fillColor("#777777");
    doc.text("Debit = order ki raqam. Credit = aap ki payment. Balance = baqi raqam.", left, PAGE.footer, { width, lineBreak: false });
    doc.text(`Page ${p + 1} / ${pages}`, left, PAGE.footer, { width, align: "right", lineBreak: false });
  }
  doc.end();
  return done;
}

/** The bot's send_ledger_sheet tool. The farmer id comes from the sender's own number, never from the chat text. */
export async function sendLedgerSheet(dealerId: string, p: { farmerId: string; conversationId?: number | null; isGroup?: boolean | null; dryRun?: boolean | null }) {
  if (p.isGroup) return { sent: false, say: "Khaata sirf private chat mein bheja jata hai. Shop ke number par alag se message karein." };
  const farmer = (await getFarmer(dealerId, p.farmerId)) as Farmer | null;
  if (!farmer) throw new HttpError(404, "Farmer not found");
  const sheet = await ledgerSheetFor(dealerId, farmer.id);
  if (!sheet.rows.length) return { sent: false, entries: 0, say: "Aapke khaate mein abhi koi entry nahi hai." };

  const dealer = (await getDealer(dealerId)).name;
  const now = new Date();
  const result = { entries: sheet.rows.length, totalDebit: sheet.totalDebit, totalCredit: sheet.totalCredit, balance: sheet.balance };
  const say = `Aapki ledger sheet bhej di hai.\n${sheetTotals(sheet)}`;
  if (config.dryRun || p.dryRun) return { sent: false, dryRun: true, ...result, say };

  // straight to WAHA: it cannot open Chatwoot's localhost file links. WAHA copies the file into the staff's Chatwoot inbox.
  const pdf = await ledgerPdf(sheet, { dealer, farmer: farmer.name, phone: farmer.phone, date: now });
  const filename = `Ledger-${sheetDate(now).replaceAll(" ", "-")}.pdf`;
  const file = await waha.sendFile(farmer.phone, { data: pdf.toString("base64"), mimetype: "application/pdf", filename }, `Ledger sheet: ${farmer.name ?? formatPhoneLocal(farmer.phone)}`);
  if (file.ok) return { sent: true, format: "pdf", ...result, say };

  console.error("[ledger] PDF not delivered, sending text:", file.error?.slice(0, 200));
  const text = p.conversationId ? await chatwoot.sendMessage(p.conversationId, ledgerSheetText(sheet, { farmer: farmer.name ?? formatPhoneLocal(farmer.phone), dealer })) : null;
  if (text?.ok) return { sent: true, format: "text", ...result, say: `Aapka hisaab upar bhej diya hai. ${balanceText(sheet.balance)}` };
  return { sent: false, ...result, say: `Sheet abhi nahi ja saki.\n${sheetTotals(sheet)}` };
}
