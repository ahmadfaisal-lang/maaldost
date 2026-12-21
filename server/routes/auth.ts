/** /api/auth/*: email + password sign-in, JWT in an httpOnly cookie. */
import bcrypt from "bcryptjs";
import { Router } from "express";
import { z } from "zod";
import { UserModel, type User } from "../db/models";
import { body, clearSessionCookie, HttpError, loadSession, setSessionCookie, signSession } from "./http";

export const authRouter = Router();

// small in-memory brake on password guessing: 10 failures per email+IP per 15 minutes
const failures = new Map<string, { n: number; until: number }>();

authRouter.post("/login", async (req, res) => {
  const b = body(req, z.object({ email: z.string().email(), password: z.string().min(1) }));
  const key = `${b.email.toLowerCase()}|${req.ip}`;
  const f = failures.get(key);
  if (f && f.n >= 10 && f.until > Date.now()) throw new HttpError(429, "Too many attempts. Try again in a few minutes.");
  const u = await UserModel.findOne({ email: b.email.toLowerCase() }).lean<User>();
  if (!u || !(await bcrypt.compare(b.password, u.passwordHash))) {
    failures.set(key, { n: (f && f.until > Date.now() ? f.n : 0) + 1, until: Date.now() + 15 * 60_000 });
    throw new HttpError(401, "Wrong email or password.");
  }
  failures.delete(key);
  setSessionCookie(res, signSession({ id: u.id, dealerId: u.dealerId, role: u.role, name: u.name, email: u.email }));
  res.json({ ok: true, user: { id: u.id, name: u.name, email: u.email, role: u.role } });
});

authRouter.post("/logout", (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

authRouter.get("/me", async (req, res) => {
  const s = await loadSession(req);
  if (!s) {
    clearSessionCookie(res);
    res.status(401).json({ ok: false, error: "Not signed in" });
    return;
  }
  res.json({ ok: true, user: { id: s.userId, name: s.name, email: s.email, role: s.role, dealerId: s.dealerId } });
});
