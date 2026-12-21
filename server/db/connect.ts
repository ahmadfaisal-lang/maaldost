import mongoose from "mongoose";
import { config } from "../lib/config";

let connecting: Promise<typeof mongoose> | null = null;

/** Connect once (idempotent). Indexes declared on the models are created on first connect. */
export async function connectDb(uri = config.mongoUri) {
  if (mongoose.connection.readyState === 1) return mongoose;
  if (!connecting) {
    mongoose.set("strictQuery", true);
    connecting = mongoose.connect(uri, { serverSelectionTimeoutMS: 8000, maxPoolSize: Number(process.env.DB_POOL_MAX ?? 10) }).catch((err) => {
      connecting = null;
      throw err;
    });
  }
  await connecting;
  await ensureIndexes();
  return mongoose;
}

/** Create the indexes declared on the models (unique keys back dedupe, order codes and tracking tokens). */
export async function ensureIndexes() {
  await Promise.all(Object.values(mongoose.models).map((m) => m.createIndexes().catch((e) => console.warn(`[db] index ${m.modelName}:`, e.message))));
}

export async function disconnectDb() {
  connecting = null;
  await mongoose.disconnect();
}

export async function dbPing(): Promise<boolean> {
  try {
    if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) return false;
    await mongoose.connection.db.admin().ping();
    return true;
  } catch {
    return false;
  }
}
