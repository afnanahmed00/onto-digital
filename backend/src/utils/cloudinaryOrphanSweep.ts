import mongoose from "mongoose";
import { CLOUDINARY_ROOT_FOLDER, cloudinary } from "../config/cloudinary";
import { Project } from "../models/Project.model";

/**
 * Safety net for project images uploaded to Cloudinary but never saved on
 * a project: the admin closed the browser tab mid-edit, the session expired,
 * or the in-form cleanup request failed. The project form deletes its own
 * unsaved uploads on cancel (frontend/components/admin/ProjectFormModal.tsx);
 * this catches whatever slips past that.
 *
 * Deliberately conservative, since deleting is permanent:
 * - Only the `onto-digital/projects/` folder, the only one the admin UI uploads into.
 * - Only images older than MIN_AGE_MS, so an upload in an open form is never touched.
 * - An image is kept if any project's imagePublicId matches it OR any
 *   project's imageUrl contains its public ID (covers older rows saved
 *   without an imagePublicId).
 * - Aborts entirely if the database isn't connected or the project query
 *   fails, because an empty "in use" list would otherwise mean "delete everything".
 * - Deletes at most MAX_DELETES_PER_RUN per run.
 */
const SWEEP_PREFIX = `${CLOUDINARY_ROOT_FOLDER}/projects/`;
const MIN_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_DELETES_PER_RUN = 100; // also Cloudinary's delete_resources batch limit

export type OrphanSweepResult = {
  scanned: number;
  orphans: string[];
  deleted: string[];
  skippedReason?: string;
};

type CloudinaryResource = { public_id: string; created_at: string };

async function listProjectFolderImages(): Promise<CloudinaryResource[]> {
  const all: CloudinaryResource[] = [];
  let nextCursor: string | undefined;
  do {
    const page = await cloudinary.api.resources({
      type: "upload",
      resource_type: "image",
      prefix: SWEEP_PREFIX,
      max_results: 500,
      ...(nextCursor ? { next_cursor: nextCursor } : {}),
    });
    all.push(...(page.resources as CloudinaryResource[]));
    nextCursor = page.next_cursor;
  } while (nextCursor);
  return all;
}

/** Finds (and unless `dryRun`, deletes) unreferenced project images. */
export async function sweepOrphanedProjectImages(
  { dryRun = false }: { dryRun?: boolean } = {}
): Promise<OrphanSweepResult> {
  if (mongoose.connection.readyState !== 1) {
    return { scanned: 0, orphans: [], deleted: [], skippedReason: "database not connected" };
  }

  // Projects first: if this throws, nothing has been listed or deleted.
  const projects = await Project.find({}, { imagePublicId: 1, imageUrl: 1 }).lean();
  const usedIds = new Set(projects.map((p) => p.imagePublicId).filter(Boolean) as string[]);
  const usedUrls = projects.map((p) => p.imageUrl ?? "");

  const images = await listProjectFolderImages();
  const cutoff = Date.now() - MIN_AGE_MS;

  const orphans = images
    .filter((img) => new Date(img.created_at).getTime() < cutoff)
    .map((img) => img.public_id)
    .filter((id) => id.startsWith(SWEEP_PREFIX))
    .filter((id) => !usedIds.has(id) && !usedUrls.some((url) => url.includes(id)));

  if (dryRun || orphans.length === 0) {
    return { scanned: images.length, orphans, deleted: [] };
  }

  const batch = orphans.slice(0, MAX_DELETES_PER_RUN);
  const result = await cloudinary.api.delete_resources(batch, { resource_type: "image" });
  const deleted = Object.entries(result.deleted ?? {})
    .filter(([, status]) => status === "deleted")
    .map(([id]) => id);

  return { scanned: images.length, orphans, deleted };
}

/**
 * Runs the sweep a few minutes after startup, then once a day. Production
 * only, so local dev never deletes from a shared Cloudinary account. Never
 * throws; failures are only logged.
 */
export function scheduleOrphanSweep(): void {
  const run = async () => {
    try {
      const result = await sweepOrphanedProjectImages();
      if (result.skippedReason) {
        console.warn(`⚠️  Cloudinary orphan sweep skipped: ${result.skippedReason}.`);
      } else if (result.deleted.length > 0 || result.orphans.length > 0) {
        console.log(
          `🧹 Cloudinary orphan sweep: ${result.deleted.length} deleted of ${result.orphans.length} unused (${result.scanned} scanned).`
        );
      }
    } catch (error) {
      console.warn(
        `⚠️  Cloudinary orphan sweep failed: ${error instanceof Error ? error.message : "unknown error"}.`
      );
    }
  };

  setTimeout(run, 5 * 60 * 1000).unref();
  setInterval(run, 24 * 60 * 60 * 1000).unref();
}
