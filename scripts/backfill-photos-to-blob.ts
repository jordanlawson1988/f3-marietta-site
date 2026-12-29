/**
 * One-time: copy the Slackblast photos already in f3_events to our Blob store
 * and point those rows at the copies. New photos are handled on the way in by
 * upsertF3Event; this uses the same code for the ones that came before it.
 *
 * Photos from 2026-01-07 to 2026-03-11 link to a bucket Slackblast deleted. The
 * originals survive in its current bucket under the event id, without a
 * web-size copy, so one is made here.
 *
 *   vercel env run -e production -- npx tsx scripts/backfill-photos-to-blob.ts [--apply <backup file>] [--limit N]
 *
 * Without --apply it only lists what it would do. Safe to re-run: rows already
 * on Blob are not selected.
 */
import { existsSync, writeFileSync } from "node:fs";
import sharp from "sharp";
import { neon } from "@neondatabase/serverless";
import { extractFirstImageUrl } from "../src/lib/backblast/getBackblastsPaginated";
import { storeSlackblastPhotos } from "../src/lib/slack/storeSlackblastPhotos";

const DEAD_BUCKET = "https://storage.googleapis.com/backblast-images/";
const LIVE_FOLDER = "https://storage.googleapis.com/f3-public-images/event_instance_images/";
const CONCURRENCY = 6;

const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i === -1 ? undefined : process.argv[i + 1];
};

async function fetchWithRetry(url: string): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetch(url, { signal: AbortSignal.timeout(60_000) });
    } catch (err) {
      if (attempt === 4) throw err;
      await new Promise((r) => setTimeout(r, attempt * 1000));
    }
  }
}

/** Serve a deleted-bucket URL from the current bucket, shrinking it for the web-size copy. */
function rescuingFetch(eventId: string | undefined): typeof fetch {
  return (async (input: string) => {
    if (!input.startsWith(DEAD_BUCKET)) return fetchWithRetry(input);
    if (!eventId) return new Response(null, { status: 404 });
    for (const ext of ["jpg", "png"]) {
      const res = await fetchWithRetry(`${LIVE_FOLDER}${eventId}.${ext}`);
      if (!res.ok) continue;
      if (!input.includes("_low_res")) return res;
      const small = await sharp(Buffer.from(await res.arrayBuffer()))
        .rotate()
        .resize(1024, 1024, { fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 85 })
        .toBuffer();
      return new Response(new Uint8Array(small));
    }
    return new Response(null, { status: 404 });
  }) as unknown as typeof fetch;
}

async function main() {
  const backup = arg("--apply");
  const limit = Number(arg("--limit") ?? 10_000);
  if (process.argv.includes("--apply") && (!backup || existsSync(backup))) {
    throw new Error("--apply needs a path to a new backup file");
  }
  const sql = neon(process.env.DATABASE_URL!);
  const rows = await sql`
    SELECT id, event_date::text AS event_date, ao_display_name, content_json, content_html
    FROM f3_events
    WHERE event_kind = 'backblast' AND is_deleted = false
      AND jsonb_path_exists(content_json, '$.blocks[*] ? (@.type == "image" && @.image_url starts with "https://storage.googleapis.com/")')
    ORDER BY event_date
    LIMIT ${limit}
  `;
  const dead = rows.filter((r) => extractFirstImageUrl(r.content_json)?.startsWith(DEAD_BUCKET)).length;
  console.log(`${rows.length} backblasts to move, ${dead} of them with a dead link`);
  if (!backup) return;

  writeFileSync(backup, JSON.stringify(rows.map(({ id, content_json, content_html }) => ({ id, content_json, content_html }))));

  const queue = [...rows];
  let moved = 0;
  const failed: string[] = [];
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (let row = queue.shift(); row; row = queue.shift()) {
        const eventId = JSON.stringify(row.content_json).match(/event_instance_id\W+(\d+)/)?.[1];
        const next = await storeSlackblastPhotos(
          { content_json: row.content_json, content_html: row.content_html ?? undefined },
          async () => null,
          { fetchFn: rescuingFetch(eventId) },
        );
        if (extractFirstImageUrl(next.content_json) === extractFirstImageUrl(row.content_json)) {
          failed.push(`${row.event_date} ${row.ao_display_name}`);
          continue;
        }
        await sql`
          UPDATE f3_events
          SET content_json = ${JSON.stringify(next.content_json)}, content_html = ${next.content_html ?? null}
          WHERE id = ${row.id}
        `;
        moved++;
      }
    }),
  );
  console.log(`moved ${moved}, failed ${failed.length}`, failed);
  if (failed.length) process.exitCode = 1;
}

main();
