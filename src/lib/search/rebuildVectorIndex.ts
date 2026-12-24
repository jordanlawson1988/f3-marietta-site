/**
 * "Save & Reindex" in the KB admin: regenerate the glossary after a
 * knowledge-base file changes. Same generator as the build (syncGlossary), so
 * a reindex never drops the F3 Nation Codex entries. The knowledge search
 * reads the markdown itself and picks up the edit on the next server start.
 *
 * Local development only: Vercel's file system is read-only, and on the live
 * site knowledge-base changes ship with a commit and a deploy.
 */
import { syncGlossary } from '@/lib/glossary/syncGlossary';

/** Why a save is refused on the live site, shown in the admin. */
export const KB_READ_ONLY_MESSAGE =
  "The live site can't change knowledge-base files. Edit them in the repo under data/content and deploy; the search and glossary pick them up on the next build.";

export function isKbWritable(): boolean {
  return process.env.NODE_ENV !== 'production' && !process.env.VERCEL;
}

export async function rebuildVectorIndex() {
  if (!isKbWritable()) {
    return { success: true, skipped: true, message: 'Skipped in production: the glossary is regenerated at build time' };
  }
  try {
    const result = await syncGlossary();
    return { success: true, message: `Glossary ${result.status === 'written' ? `regenerated with ${result.total} entries` : 'kept (Codex unreachable)'}` };
  } catch (error) {
    console.error('Error rebuilding glossary:', error);
    return { success: false, message: `Error rebuilding glossary: ${error instanceof Error ? error.message : 'Unknown error'}` };
  }
}
