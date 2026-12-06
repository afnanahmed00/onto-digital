import { Router } from "express";
import { isDatabaseConnected } from "../database/connection";

const router = Router();

/**
 * GET /health — confirms the API process is up. Deliberately independent of
 * the database so it stays green (used by Render's health check and uptime
 * monitors) even before MongoDB is wired up, or if the database ever goes
 * down separately from the API itself.
 *
 * Also the keep-alive target for UptimeRobot (see docs/uptime-monitoring.md):
 * pinging it every 5 minutes stops Render's free tier from spinning the
 * service down after 15 idle minutes. Express answers HEAD from this GET
 * handler too, so UptimeRobot's default HEAD checks work. `no-store` makes
 * sure no CDN/proxy cache ever answers a ping on the server's behalf.
 */
router.get("/", (_req, res) => {
  res.set("Cache-Control", "no-store");
  res.status(200).json({
    success: true,
    status: "ok",
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
    database: isDatabaseConnected() ? "connected" : "not connected",
  });
});

export default router;
