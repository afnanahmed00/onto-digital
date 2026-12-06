import { Schema, model, type Document, type Model } from "mongoose";

export interface ILoginAttempt {
  /** Client key from middleware/loginRateLimit.ts (visitor IP). */
  key: string;
  count: number;
  windowStart: Date;
  /** When this window ends — MongoDB's TTL monitor deletes the doc after it. */
  expiresAt: Date;
}

export type LoginAttemptDocument = ILoginAttempt & Document;

/**
 * Failed-login counters for the admin login rate limit, kept in MongoDB
 * rather than process memory so a Render restart/redeploy (or a second
 * instance) can't be used to reset an attacker's budget. Documents expire
 * on their own via the TTL index — no cleanup job needed.
 */
const loginAttemptSchema = new Schema<LoginAttemptDocument>(
  {
    key: { type: String, required: true, unique: true },
    count: { type: Number, required: true, default: 0 },
    windowStart: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
  },
  { versionKey: false }
);

// TTL: MongoDB removes each document once `expiresAt` passes (checked about
// once a minute — the limiter itself never relies on that timing).
loginAttemptSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const LoginAttempt: Model<LoginAttemptDocument> = model<LoginAttemptDocument>(
  "LoginAttempt",
  loginAttemptSchema
);
