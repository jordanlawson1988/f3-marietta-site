import { Pool } from "@neondatabase/serverless";

// Server-side only. NEVER import this file in client components.

const CONNECTION_URL = /postgres(?:ql)?:\/\/\S+/gi;

/**
 * What is safe to log about a database error: its message and code, with any
 * connection URL removed. Never log the error object itself, because a pool
 * error carries the client, and the client carries the connection string.
 */
export function describeDbError(err: unknown): string {
    const { message, code } = (err ?? {}) as { message?: unknown; code?: unknown };
    const text =
        typeof message === "string" && message.trim() !== ""
            ? message.replace(CONNECTION_URL, "[url removed]")
            : "no message";
    return typeof code === "string" && code !== "" ? `${text} (code ${code})` : text;
}

/**
 * Every runtime Pool must come from here.
 *
 * When Neon closes an idle pooled connection, pg-pool emits 'error' with the
 * client attached to the error. With no listener that is an uncaught exception:
 * the function instance crashes and the runtime prints the client's config,
 * connection string and password included, into the logs. This listener logs
 * the message and code only. The pool has already dropped the dead client, and
 * the next query opens a new connection.
 */
export function createPool(connectionString: string | undefined): Pool {
    const pool = new Pool({ connectionString });
    pool.on("error", (err: unknown) => {
        console.error("[db-pool] idle client error:", describeDbError(err));
    });
    return pool;
}
