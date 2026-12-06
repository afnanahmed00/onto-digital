import { createApp } from "./app";
import { env, isProduction } from "./config/env";
import { connectDatabase } from "./database/connection";
import { scheduleOrphanSweep } from "./utils/cloudinaryOrphanSweep";

async function start(): Promise<void> {
  await connectDatabase();

  // Daily clean-up of project images that were uploaded but never saved.
  if (isProduction) scheduleOrphanSweep();

  const app = createApp();

  app.listen(env.PORT, () => {
    console.log(`🚀 ONTO DIGITAL API running on port ${env.PORT} [${env.NODE_ENV}]`);
  });
}

start().catch((error) => {
  console.error("Fatal startup error:", error);
  process.exit(1);
});
