import fs from "fs";
import path from "path";

const ASSISTANT_DIR = path.join(process.cwd(), "data", "assistant");

/**
 * Persona + boundary files that ALWAYS get loaded as system instruction
 * context for the AMA assistant, regardless of the user's query. These are
 * the rules that shape the assistant's voice, scope, and core vocabulary.
 */
const PERSONA_FILES = [
    { id: "persona-tone", filename: "tone-voice.md" },
    { id: "persona-boundary", filename: "topic-boundary.md" },
    { id: "persona-lexicon", filename: "core-lexicon.md" },
];

let _personaCache: string | null = null;
/**
 * Read and concatenate the always-on persona files. Cached per-process so we
 * only hit disk once per cold start. Returns empty string if files are
 * missing rather than throwing — the assistant should still function with
 * reduced persona discipline in that case.
 */
export function getAssistantPersona(): string {
    if (_personaCache !== null) return _personaCache;
    const chunks: string[] = [];
    for (const file of PERSONA_FILES) {
        const filePath = path.join(ASSISTANT_DIR, file.filename);
        try {
            const content = fs.readFileSync(filePath, "utf-8");
            if (content.trim().length > 0) {
                chunks.push(content.trim());
            }
        } catch (error) {
            console.error(`[assistant persona] missing file ${file.filename}:`, error);
        }
    }
    _personaCache = chunks.join("\n\n---\n\n");
    return _personaCache;
}
