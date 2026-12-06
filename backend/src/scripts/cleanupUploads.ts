import "dotenv/config";
import { connectDatabase, disconnectDatabase } from "../database/connection";
import { sweepOrphanedProjectImages } from "../utils/cloudinaryOrphanSweep";

/**
 * Manual run of the Cloudinary orphan sweep (the server also runs it daily
 * in production — see utils/cloudinaryOrphanSweep.ts).
 *
 *   npm run cleanup-uploads            # dry run: only lists what would be deleted
 *   npm run cleanup-uploads -- --apply # actually deletes them
 */
async function run(): Promise<void> {
  const apply = process.argv.includes("--apply");

  await connectDatabase();
  try {
    const result = await sweepOrphanedProjectImages({ dryRun: !apply });

    if (result.skippedReason) {
      console.error(`Skipped: ${result.skippedReason}. Is MONGODB_URI set?`);
      process.exitCode = 1;
      return;
    }

    console.log(`Scanned ${result.scanned} project image(s) on Cloudinary.`);
    console.log(`Unused for 24h+: ${result.orphans.length}`);
    result.orphans.forEach((id) => console.log(`  - ${id}`));

    if (apply) {
      console.log(`Deleted: ${result.deleted.length}`);
    } else if (result.orphans.length > 0) {
      console.log("\nDry run: nothing deleted. Re-run with `-- --apply` to delete these.");
    }
  } finally {
    await disconnectDatabase();
  }
}

run().catch((error) => {
  console.error("Cleanup failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
