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
    ASSISTANT_NO_ANSWER,
    assistantAnswer,
    buildAssistantRequest,
} from "@/lib/assistant/claudeRequest";
import { knowledgeContext, relatedEntriesFrom, relatedPagesFrom } from "@/lib/assistant/searchContext";
import { isPublicAiPaused, logAiEvent, warnBudgetPaused, type AiEvent, type TokenUsage } from "@/lib/ai/usageLog";
import { CLAUDE_TASKS } from "@/lib/constants/aiModels";
import { SEARCH_SOURCE_LABELS } from "@/lib/constants/searchSources";
import { faqPromptBlock } from "@/lib/search/answer";
import { cleanQuery, extractCoreTerm } from "@/lib/search/query";
import { searchKnowledge } from "@/lib/search/searchKnowledge";
import { getFaqDocs } from "@/lib/search/staticCorpus";

// Force Node.js runtime (not Edge) for fs (persona and knowledge files).
export const runtime = "nodejs";
// The model call has a 25s deadline (ASSISTANT_DEADLINE_MS); don't depend on
// the platform default to cover it.
export const maxDuration = 30;

export async function POST(request: NextRequest) {
    const requestId = randomUUID().slice(0, 8);
    const started = Date.now();
    let question = "";
    const record = (event: Omit<AiEvent, "feature" | "question">) =>
        logAiEvent({ feature: "assistant", question, durationMs: Date.now() - started, ...event });

    try {
        // Rate limit: 10 requests per 60 seconds per IP
        const rateLimitResponse = checkRateLimit(request, { maxRequests: 10, windowMs: 60 * 1000 });
        if (rateLimitResponse) return rateLimitResponse;

        const { query } = await request.json();

        if (!query || typeof query !== "string") {
            console.log(`[${requestId}] Invalid query received`);
            return NextResponse.json({ error: "Invalid query" }, { status: 400 });
        }
        question = cleanQuery(query);

        console.log(`[${requestId}] Assistant request: "${query.slice(0, 50)}${query.length > 50 ? '...' : ''}"`);

        // 1. Direct glossary match: answer from the glossary, skip the LLM.
        const coreTerm = extractCoreTerm(query);
        const lexiconMatch = lexiconEntries.find((e) => e.term.toLowerCase() === coreTerm);
        const directMatch = lexiconMatch ?? exiconEntries.find((e) => e.term.toLowerCase() === coreTerm);

        if (directMatch) {
            const answerText = `${directMatch.term}: ${directMatch.shortDescription}${directMatch.longDescription ? ` ${directMatch.longDescription}` : ""}`;
            record({ outcome: "direct", details: { term: directMatch.id } });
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
            record({ outcome: "failed", details: { reason: "not_configured" } });
            return NextResponse.json(
                { error: "service_unavailable", message: "The AI assistant is temporarily unavailable. Please try again later." },
                { status: 503 }
            );
        }

        // 3. The public daily budget.
        if (await isPublicAiPaused()) {
            warnBudgetPaused("assistant", requestId);
            return NextResponse.json(
                { error: "service_unavailable", message: "The AI assistant is resting for now. The FAQ and Glossary pages have most answers." },
                { status: 503 }
            );
        }

        // 4. The knowledge search, shared with the home-page search.
        const result = await searchKnowledge(query, { limit: 8 });

        // 5. Call Claude with persona-loaded system instruction
        const reply = await askClaude(query, knowledgeContext(result), requestId);
        record({
            outcome: reply.answered ? "ok" : "fallback",
            model: reply.model,
            usage: reply.usage,
            details: { top_hits: result.hits.slice(0, 3).map((h) => h.id) },
        });

        return NextResponse.json({
            answerText: reply.text,
            relatedEntries: relatedEntriesFrom(result),
            relatedPages: relatedPagesFrom(result),
        });

    } catch (error) {
        console.error(`[${requestId}] AMA assistant error:`, error);
        if (question) record({ outcome: "failed", details: { reason: classifyClaudeError(error) ?? "error" } });
        return NextResponse.json(
            {
                error: "assistant_error",
                message: "Sorry, I had trouble answering that. Please try again in a moment or check the FAQ page."
            },
            { status: 500 }
        );
    }
}

interface AssistantReply {
    text: string;
    /** False when the canned reply stood in for a refusal or an empty answer. */
    answered: boolean;
    model: string;
    usage: TokenUsage | null;
}

/**
 * Ask Claude (CLAUDE_TASKS.assistant) with the persona-loaded system prompt.
 * A refusal or an empty reply becomes the canned answer; any other failure
 * throws to the route's existing 500.
 */
async function askClaude(query: string, queryContext: string | null, requestId: string): Promise<AssistantReply> {
    try {
        const result = await callClaude(
            buildAssistantRequest(getAssistantPersona(), queryContext, query, faqPromptBlock(getFaqDocs())),
            { deadlineMs: ASSISTANT_DEADLINE_MS, maxRetries: ASSISTANT_MAX_RETRIES },
        );
        const text = assistantAnswer(result);
        return { text, answered: text !== ASSISTANT_NO_ANSWER, model: result.model, usage: result.usage };
    } catch (err) {
        if (err instanceof ClaudeStopError) {
            console.warn(`[${requestId}] assistant: ${err.message}`);
            const text = assistantAnswer(err);
            return { text, answered: text !== ASSISTANT_NO_ANSWER, model: CLAUDE_TASKS.assistant.model, usage: null };
        }
        if (classifyClaudeError(err) === "ai_model_unavailable") {
            console.error(`[${requestId}] ${AI_CALL_BLOCKED_LOG_TAG}`, describeClaudeError(err));
        }
        throw err;
    }
}
