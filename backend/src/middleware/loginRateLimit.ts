import { timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env";
import { LoginAttempt } from "../models/LoginAttempt.model";
import { TooManyRequestsError } from "../utils/AppError";

/**
 * Fixed-window limiter for the admin login route: at most MAX_ATTEMPTS per
 * client per WINDOW_MS. Counters live in MongoDB (models/LoginAttempt.model.ts),
 * so a Render restart or redeploy doesn't hand an attacker a fresh budget,
 * and old windows expire on their own through a TTL index.
 *
 * Client IP: logins arrive through the Vercel frontend's /api/v1 rewrite, so
 * `req.ip` is a Vercel server address shared by every visitor — keying on it
 * would let anyone burn the shared budget and lock the real admin out. The
 * frontend's proxy.ts therefore forwards the visitor's IP in
 * CLIENT_IP_HEADER, authenticated by PROXY_SHARED_SECRET in
 * PROXY_SECRET_HEADER. That header is only trusted when the secret matches;
 * otherwise (direct calls, local dev, secret unset) we fall back to req.ip.
 *
 * A successful login clears that client's counter, so the admin's own typos
 * earlier in the window never count against a later attempt.
 *
 * If the database is unavailable the limiter lets the request through: the
 * login itself needs the database too, so it fails anyway without ever
 * checking a password.
 */
const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_ATTEMPTS = 10;

export const PROXY_SECRET_HEADER = "x-onto-proxy-secret";
export const CLIENT_IP_HEADER = "x-onto-client-ip";

function secretMatches(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The visitor's IP: the proxy-forwarded one when authenticated, else req.ip. */
export function getLoginClientKey(req: Request): string {
  const secret = env.PROXY_SHARED_SECRET;
  const providedSecret = req.get(PROXY_SECRET_HEADER);
  const forwardedIp = req.get(CLIENT_IP_HEADER)?.trim();

  if (secret && providedSecret && forwardedIp && secretMatches(providedSecret, secret)) {
    // Bounded so a (secret-holding) caller can't stuff arbitrary data into keys.
    return `proxied:${forwardedIp.slice(0, 64)}`;
  }

  return req.ip ?? "unknown";
}

/**
 * Atomically counts one attempt for `key` and returns the count in the
 * current window. A single pipeline update either starts a new window (no
 * document yet, or the old window is over) or increments the current one,
 * so concurrent attempts can't race past the limit.
 */
async function recordAttempt(key: string): Promise<number> {
  const now = new Date();
  const windowOver = {
    $or: [
      { $eq: [{ $ifNull: ["$windowStart", null] }, null] },
      { $lte: ["$windowStart", new Date(now.getTime() - WINDOW_MS)] },
    ],
  };

  const run = () =>
    LoginAttempt.findOneAndUpdate(
      { key },
      [
        {
          $set: {
            count: { $cond: [windowOver, 1, { $add: ["$count", 1] }] },
            windowStart: { $cond: [windowOver, now, "$windowStart"] },
            expiresAt: {
              $cond: [windowOver, new Date(now.getTime() + WINDOW_MS), "$expiresAt"],
            },
          },
        },
      ],
      { upsert: true, new: true }
    ).lean();

  let doc;
  try {
    doc = await run();
  } catch (error) {
    // Two first attempts at once can both try to insert; the loser just retries.
    if ((error as { code?: number }).code !== 11000) throw error;
    doc = await run();
  }
  return doc?.count ?? 1;
}

export async function loginRateLimit(req: Request, res: Response, next: NextFunction): Promise<void> {
  const key = getLoginClientKey(req);

  let count: number;
  try {
    count = await recordAttempt(key);
  } catch (error) {
    console.warn(
      `⚠️  Login rate limit unavailable (${error instanceof Error ? error.message : "unknown error"}); allowing request.`
    );
    next();
    return;
  }

  if (count > MAX_ATTEMPTS) {
    next(new TooManyRequestsError("Too many login attempts. Please try again later."));
    return;
  }

  res.on("finish", () => {
    if (res.statusCode >= 200 && res.statusCode < 300) {
      LoginAttempt.deleteOne({ key }).catch(() => {
        // Best effort — the window still expires on its own.
      });
    }
  });

  next();
}
