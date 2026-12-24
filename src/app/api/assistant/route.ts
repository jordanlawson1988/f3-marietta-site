import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { lexiconEntries, exiconEntries } from "@/../data/f3Glossary";
import { getAssistantPersona } from "@/../data/f3Knowledge";
import { checkRateLimit } from "@/lib/security/rateLimiter";
import {
    AI_CALL_BLOCKED_LOG_TAG,
    ClaudeStopError,
    callClaude,
    classifyClaudeError,
    describeClaudeError,
    isClaudeConfigured,
} from "@/lib/claude";
import {
    ASSISTANT_DEADLINE_MS,
    ASSISTANT_MAX_RETRIES,
    assistantAnswer,
    buildAssistantRequest,
} from "@/lib/assistant/claudeRequest";
import { knowledgeContext, relatedEntriesFrom, relatedPagesFrom } from "@/lib/assistant/searchContext";
import { SEARCH_SOURCE_LABELS } from "@/lib/constants/searchSources";
import { extractCoreTerm } from "@/lib/search/query";
import { searchKnowledge } from "@/lib/search/searchKnowledge";

// Force Node.js runtime (not Edge) for fs (persona and knowledge files).
export const runtime = "nodejs";
// The model call has a 25s deadline (ASSISTANT_DEADLINE_MS); don't depend on
// the platform default to cover it.
export const maxDuration = 30;

/**
 * Ask Claude (CLAUDE_TASKS.assistant) with the persona-loaded system prompt.
 * A refusal or an empty reply becomes the canned answer; any other failure
 * throws to the route's existing 500.
 */
async function askClaude(query: string, queryContext: string | null, requestId: string): Promise<string> {
    try {
        const result = await callClaude(buildAssistantRequest(getAssistantPersona(), queryContext, query), {
            deadlineMs: ASSISTANT_DEADLINE_MS,
            maxRetries: ASSISTANT_MAX_RETRIES,
        });
        return assistantAnswer(result);
    } catch (err) {
        if (err instanceof ClaudeStopError) {
            console.warn(`[${requestId}] assistant: ${err.message}`);
            return assistantAnswer(err);
        }
        if (classifyClaudeError(err) === "ai_model_unavailable") {
            console.error(`[${requestId}] ${AI_CALL_BLOCKED_LOG_TAG}`, describeClaudeError(err));
        }
        throw err;
    }
}

export async function POST(request: NextRequest) {
    const requestId = randomUUID().slice(0, 8);

    try {
        // Rate limit: 10 requests per 60 seconds per IP
        const rateLimitResponse = checkRateLimit(request, { maxRequests: 10, windowMs: 60 * 1000 });
        if (rateLimitResponse) return rateLimitResponse;

        const { query } = await request.json();

        if (!query || typeof query !== "string") {
            console.log(`[${requestId}] Invalid query received`);
            return NextResponse.json({ error: "Invalid query" }, { status: 400 });
        }

        console.log(`[${requestId}] Assistant request: "${query.slice(0, 50)}${query.length > 50 ? '...' : ''}"`);

        // 1. Direct glossary match: answer from the glossary, skip the LLM.
        const coreTerm = extractCoreTerm(query);
        const lexiconMatch = lexiconEntries.find((e) => e.term.toLowerCase() === coreTerm);
        const directMatch = lexiconMatch ?? exiconEntries.find((e) => e.term.toLowerCase() === coreTerm);

        if (directMatch) {
            const answerText = `${directMatch.term}: ${directMatch.shortDescription}${directMatch.longDescription ? ` ${directMatch.longDescription}` : ""}`;
            return NextResponse.json({
                answerText,
                relatedEntries: [{
                    type: SEARCH_SOURCE_LABELS[lexiconMatch ? "lexicon" : "exicon"],
                    term: directMatch.term,
                    slug: directMatch.id,
                    url: `/glossary#${directMatch.id}`,
                }],
            });
        }

        // 2. Check API Key
        if (!isClaudeConfigured()) {
            console.error(`[${requestId}] ANTHROPIC_API_KEY is not set`);
            return NextResponse.json(
                { error: "service_unavailable", message: "The AI assistant is temporarily unavailable. Please try again later." },
                { status: 503 }
            );
        }

        // 3. The knowledge search, shared with the home-page search.
        const result = await searchKnowledge(query, { limit: 8 });

        // 4. Call Claude with persona-loaded system instruction
        const answerText = await askClaude(query, knowledgeContext(result), requestId);

        return NextResponse.json({
            answerText,
            relatedEntries: relatedEntriesFrom(result),
            relatedPages: relatedPagesFrom(result),
        });

    } catch (error) {
        console.error(`[${requestId}] AMA assistant error:`, error);
        return NextResponse.json(
            {
                error: "assistant_error",
                message: "Sorry, I had trouble answering that. Please try again in a moment or check the FAQ page."
            },
            { status: 500 }
        );
    }
}
