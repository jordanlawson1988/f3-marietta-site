/**
 * Keep Slackblast photos in our own Blob store.
 *
 * Slackblast uploads each backblast photo to a Google bucket it controls and
 * posts only the link. When it retired its first bucket, every photo from
 * January to March 2026 vanished from the site, so we copy each one:
 *
 *   backblasts/<slack file id>.<ext>          the original, as an archive
 *   backblasts/<slack file id>_low_res.<ext>  the web-size copy the site shows
 *
 * The site shows the small copy because the backblast page renders it as a
 * plain <img>, and originals run past 10 MB or are HEIC.
 */
import { put } from "@vercel/blob";
import type { RehostDeps } from "@/lib/slack/slackImages";

const SLACKBLAST_HOST = "storage.googleapis.com";
const BLOB_HOST_SUFFIX = ".public.blob.vercel-storage.com";
/** The nightly sync walks many photos in one request; one stuck download must not use it up. */
const DOWNLOAD_TIMEOUT_MS = 20_000;

type Block = Record<string, unknown>;

/** The two parts of a stored message that carry the photo's link. */
export interface PhotoContent {
  content_json: Record<string, unknown>;
  content_html?: string;
}

interface SlackblastPhoto {
  fileId: string;
  originalUrl: string;
  webUrl: string;
}

function blocksOf(contentJson: unknown): Block[] {
  const blocks = (contentJson as { blocks?: unknown } | null)?.blocks;
  return Array.isArray(blocks) ? blocks.filter((b): b is Block => !!b && typeof b === "object") : [];
}

function hostOf(url: unknown): string {
  try {
    const parsed = new URL(String(url));
    return parsed.protocol === "https:" ? parsed.hostname : "";
  } catch {
    return "";
  }
}

/**
 * Slackblast's image block has only the small copy. The original's URL and the
 * Slack file id sit in the "Edit this backblast" button, as parallel arrays.
 */
function findSlackblastPhotos(blocks: Block[]): SlackblastPhoto[] {
  const photos: SlackblastPhoto[] = [];
  for (const block of blocks) {
    if (!Array.isArray(block.elements)) continue;
    for (const element of block.elements as Block[]) {
      if (element?.action_id !== "edit-backblast") continue;
      let value: Record<string, unknown>;
      try {
        value = JSON.parse(String(element.value)) ?? {};
      } catch {
        continue;
      }
      const list = (key: string) => (Array.isArray(value[key]) ? (value[key] as unknown[]) : []);
      const originals = list("boyband_file");
      const webCopies = list("boyband_file_low_rez");
      list("file_ids").forEach((id, i) => {
        const fileId = String(id);
        // The id becomes part of a Blob path, and the URLs get fetched by the server.
        if (!/^\w+$/.test(fileId)) return;
        if (hostOf(originals[i]) !== SLACKBLAST_HOST || hostOf(webCopies[i]) !== SLACKBLAST_HOST) return;
        photos.push({ fileId, originalUrl: String(originals[i]), webUrl: String(webCopies[i]) });
      });
    }
  }
  return photos;
}

/** The block saved for this exact upload last time, if it already points at Blob. */
function findStoredBlock(storedContentJson: unknown, fileId: string): Block | undefined {
  return blocksOf(storedContentJson).find(
    (b) =>
      b.type === "image" &&
      typeof b.original_url === "string" &&
      hostOf(b.image_url).endsWith(BLOB_HOST_SUFFIX) &&
      String(b.image_url).includes(`/${fileId}_low_res.`),
  );
}

/** Identify by content: the bucket answers some failures with a 200 and a text body. */
function sniffImage(buf: Buffer): { ext: string; contentType: string } | null {
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: "jpg", contentType: "image/jpeg" };
  const ascii = (from: number, to: number) => buf.toString("latin1", from, to);
  if (ascii(1, 4) === "PNG") return { ext: "png", contentType: "image/png" };
  if (ascii(0, 3) === "GIF") return { ext: "gif", contentType: "image/gif" };
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return { ext: "webp", contentType: "image/webp" };
  if (ascii(4, 8) === "ftyp") return { ext: "heic", contentType: "image/heic" };
  return null;
}

async function copyToBlob(url: string, name: string, deps: RehostDeps): Promise<string> {
  const fetchFn = deps.fetchFn ?? fetch;
  const putFn = deps.putFn ?? (put as unknown as NonNullable<RehostDeps["putFn"]>);
  const res = await fetchFn(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const image = sniffImage(buf);
  if (!image) throw new Error(`not an image: ${url}`);
  const blob = await putFn(`backblasts/${name}.${image.ext}`, buf, {
    access: "public",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: image.contentType,
  });
  return blob.url;
}

/**
 * Copy a message's Slackblast photos to Blob and point the content at them.
 *
 * `loadStored` reads the content_json already saved for this message, and runs
 * only when there is a photo. One found there is reused, so the nightly re-read
 * costs no transfer. The lookup is by
 * Slack file id because Slackblast reuses one URL when a photo is replaced.
 *
 * Never throws. If either copy fails, that photo keeps Slackblast's link, so it
 * still shows and the next sync tries again.
 */
export async function storeSlackblastPhotos<T extends PhotoContent>(
  content: T,
  loadStored: () => Promise<unknown>,
  deps: RehostDeps = {},
): Promise<T> {
  let blocks = blocksOf(content.content_json);
  let html = content.content_html;
  const photos = findSlackblastPhotos(blocks).filter((p) =>
    blocks.some((b) => b.type === "image" && b.image_url === p.webUrl),
  );
  if (photos.length === 0) return content;

  const stored = await loadStored().catch(() => null);

  for (const { fileId, originalUrl, webUrl } of photos) {
    try {
      let links = findStoredBlock(stored, fileId) as { image_url: string; original_url: string } | undefined;
      if (!links) {
        const [original_url, image_url] = await Promise.all([
          copyToBlob(originalUrl, fileId, deps),
          copyToBlob(webUrl, `${fileId}_low_res`, deps),
        ]);
        links = { image_url, original_url };
      }
      const { image_url, original_url } = links;
      blocks = blocks.map((b) =>
        b.type === "image" && b.image_url === webUrl ? { ...b, image_url, original_url } : b,
      );
      html = html?.replaceAll(webUrl, image_url);
    } catch (err) {
      console.error(`[storeSlackblastPhotos] ${fileId}:`, err instanceof Error ? err.message : err);
    }
  }

  return { ...content, content_json: { ...content.content_json, blocks }, content_html: html };
}
