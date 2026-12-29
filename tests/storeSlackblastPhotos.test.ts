import { test } from "node:test";
import { strict as assert } from "node:assert";
import { storeSlackblastPhotos } from "../src/lib/slack/storeSlackblastPhotos";
import { extractFirstImageUrl } from "../src/lib/backblast/getBackblastsPaginated";

const GCS = "https://storage.googleapis.com/f3-public-images/event_instance_images";
const BLOB = "https://store.public.blob.vercel-storage.com";
const JPEG = [0xff, 0xd8, 0xff, 0xe0];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const HEIC = [0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63];

/** The shape Slackblast posts: a small image block, with the original's URL in the edit button. */
function slackblast(fileId = "F1", { full = `${GCS}/77.jpg`, low = `${GCS}/77_low_res.png` } = {}) {
  return {
    content_json: {
      text: "Backblast!",
      blocks: [
        { type: "section", text: { type: "mrkdwn", text: "hi" } },
        { type: "image", image_url: low, alt_text: "Kenmo" },
        {
          type: "actions",
          elements: [
            {
              action_id: "edit-backblast",
              value: JSON.stringify({ file_ids: [fileId], boyband_file: [full], boyband_file_low_rez: [low] }),
            },
          ],
        },
      ],
    } as Record<string, unknown>,
    content_html: `<p>hi</p>\n<img src="${low}" alt="Kenmo" />`,
  };
}

function fakes(bodies: Record<string, number[]>) {
  const fetched: string[] = [];
  const puts: Array<{ path: string; contentType?: string }> = [];
  return {
    fetched,
    puts,
    deps: {
      fetchFn: (async (url: string) => {
        fetched.push(url);
        const body = bodies[url];
        return body ? new Response(new Uint8Array(body)) : new Response("NoSuchBucket", { status: 404 });
      }) as unknown as typeof fetch,
      putFn: async (path: string, _b: Buffer, opts: { contentType?: string }) => {
        puts.push({ path, contentType: opts.contentType });
        return { url: `${BLOB}/${path}` };
      },
    },
  };
}
const both = { [`${GCS}/77.jpg`]: JPEG, [`${GCS}/77_low_res.png`]: PNG };

test("a Slackblast photo is copied to Blob in both sizes and the site is pointed at the web-size copy", async () => {
  const f = fakes(both);
  const out = await storeSlackblastPhotos(slackblast(), async () => null, f.deps);
  assert.deepEqual(
    f.puts.sort((a, b) => a.path.localeCompare(b.path)),
    [
      { path: "backblasts/F1_low_res.png", contentType: "image/png" },
      { path: "backblasts/F1.jpg", contentType: "image/jpeg" },
    ].sort((a, b) => a.path.localeCompare(b.path)),
  );
  assert.equal(extractFirstImageUrl(out.content_json), `${BLOB}/backblasts/F1_low_res.png`);
  const image = (out.content_json.blocks as Array<Record<string, unknown>>)[1];
  assert.equal(image.original_url, `${BLOB}/backblasts/F1.jpg`);
  assert.equal(image.alt_text, "Kenmo");
});

test("the photo inside the rendered backblast body moves too", async () => {
  const out = await storeSlackblastPhotos(slackblast(), async () => null, fakes(both).deps);
  assert.equal(out.content_html, `<p>hi</p>\n<img src="${BLOB}/backblasts/F1_low_res.png" alt="Kenmo" />`);
});

test("an iPhone HEIC original is archived as HEIC while the site shows the PNG", async () => {
  const heic = `${GCS}/77.heic`;
  const f = fakes({ [heic]: HEIC, [`${GCS}/77_low_res.png`]: PNG });
  const out = await storeSlackblastPhotos(slackblast("F1", { full: heic }), async () => null, f.deps);
  assert.ok(f.puts.some((p) => p.path === "backblasts/F1.heic" && p.contentType === "image/heic"));
  assert.equal(extractFirstImageUrl(out.content_json), `${BLOB}/backblasts/F1_low_res.png`);
});

test("re-syncing a stored photo reuses the Blob copy without any download or upload", async () => {
  const first = await storeSlackblastPhotos(slackblast(), async () => null, fakes(both).deps);
  const f = fakes({});
  const again = await storeSlackblastPhotos(slackblast(), async () => first.content_json, f.deps);
  assert.deepEqual(again, first);
  assert.deepEqual([f.fetched, f.puts], [[], []]);
});

test("a replaced photo is copied again even though Slackblast reuses the same URL", async () => {
  const first = await storeSlackblastPhotos(slackblast("F1"), async () => null, fakes(both).deps);
  const out = await storeSlackblastPhotos(slackblast("F2"), async () => first.content_json, fakes(both).deps);
  assert.equal(extractFirstImageUrl(out.content_json), `${BLOB}/backblasts/F2_low_res.png`);
});

test("when a copy fails the original link stays, so the photo still shows and the next sync retries", async () => {
  for (const bodies of [{}, { [`${GCS}/77.jpg`]: JPEG }, { [`${GCS}/77_low_res.png`]: PNG }]) {
    const out = await storeSlackblastPhotos(slackblast(), async () => null, fakes(bodies as Record<string, number[]>).deps);
    assert.deepEqual(out, slackblast());
  }
  const f = fakes(both);
  f.deps.putFn = async () => { throw new Error("no token"); };
  assert.deepEqual(await storeSlackblastPhotos(slackblast(), async () => null, f.deps), slackblast());
});

test("only Slackblast's own storage is ever downloaded", async () => {
  const f = fakes({});
  const evil = slackblast("F1", { full: "http://169.254.169.254/x.jpg", low: "https://evil.example/x.png" });
  assert.deepEqual(await storeSlackblastPhotos(evil, async () => null, f.deps), evil);
  const mixed = slackblast("F1", { full: "http://169.254.169.254/x.jpg" });
  assert.deepEqual(await storeSlackblastPhotos(mixed, async () => null, f.deps), mixed);
  assert.deepEqual(f.fetched, []);
});

test("a file id cannot escape the backblasts folder", async () => {
  const f = fakes(both);
  const bad = slackblast("../../other");
  assert.deepEqual(await storeSlackblastPhotos(bad, async () => null, f.deps), bad);
  assert.deepEqual(f.puts, []);
});

test("a message with no photo passes through untouched", async () => {
  const f = fakes({});
  const plain = { content_json: { text: "x", blocks: [{ type: "section" }] }, content_html: "<p>x</p>" };
  assert.deepEqual(await storeSlackblastPhotos(plain, async () => null, f.deps), plain);
  assert.deepEqual(f.fetched, []);
});
