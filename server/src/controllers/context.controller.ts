import { Context } from "hono";
import {
    processDocument,
    searchSimilarDocuments,
    listCoachContext,
    listAllContext,
    deleteCoachEmbeddings,
} from "../services/embedding.service";

export const contextController = {
    /**
     * Upload context for a coach — accepts PDF file or plain text.
     * 
     * Body (multipart/form-data):
     *   - coachId: string (required)
     *   - file: PDF file (optional)
     *   - text: string (optional, plain text context)
     * 
     * At least one of `file` or `text` must be provided.
     */
    async uploadContext(c: Context) {
        try {
            const formData = await c.req.formData();
            const coachId = formData.get("coachId") as string;
            const file = formData.get("file") as File | null;
            const text = formData.get("text") as string | null;
            const title = formData.get("title") as string | null;

            if (!coachId) {
                return c.json({ error: "Missing required field: coachId" }, 400);
            }

            if (!file && !text) {
                return c.json(
                    { error: "At least one of 'file' (PDF) or 'text' must be provided" },
                    400
                );
            }

            let totalChunks = 0;

            // Process PDF file if provided
            if (file) {
                const arrayBuffer = await file.arrayBuffer();
                const buffer = Buffer.from(arrayBuffer);

                // Check file size (max 10MB)
                const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
                if (buffer.length > MAX_FILE_SIZE) {
                    return c.json(
                        { error: "File too large. Maximum size is 10MB." },
                        400
                    );
                }

                const result = await processDocument(coachId, buffer, {
                    sourceType: "pdf",
                    sourceName: file.name,
                });

                totalChunks += result.chunksStored;
            }

            // Process plain text if provided
            if (text && text.trim().length > 0) {
                // Use provided title or fallback to generic name
                const sourceName = title && title.trim().length > 0
                    ? title.trim()
                    : "user-input";

                const result = await processDocument(coachId, text, {
                    sourceType: "text",
                    sourceName: sourceName,
                });

                totalChunks += result.chunksStored;
            }

            return c.json({
                success: true,
                chunksStored: totalChunks,
                message: `Successfully processed and stored ${totalChunks} context chunks`,
            });
        } catch (error: any) {
            console.error("Context upload error:", error);
            return c.json(
                { error: error.message || "Failed to process context" },
                500
            );
        }
    },

    /**
     * Search context for a coach — useful for debugging/testing.
     * 
     * Body (JSON):
     *   - coachId: string (required)
     *   - query: string (required)
     *   - limit: number (optional, default 5)
     */
    async searchContext(c: Context) {
        try {
            const body = await c.req.json<{
                coachId: string;
                query: string;
                limit?: number;
            }>();

            if (!body.coachId || !body.query) {
                return c.json(
                    { error: "Missing required fields: coachId, query" },
                    400
                );
            }

            const results = await searchSimilarDocuments(
                body.query,
                body.coachId,
                body.limit || 5
            );

            return c.json({ results });
        } catch (error: any) {
            console.error("Context search error:", error);
            return c.json(
                { error: error.message || "Failed to search context" },
                500
            );
        }
    },

    /**
     * List context sources across all provided coaches.
     * 
     * Body (JSON):
     *   - coachIds: string[] (required)
     */
    async listAll(c: Context) {
        try {
            const body = await c.req.json<{ coachIds: string[] }>();

            if (!body.coachIds || !Array.isArray(body.coachIds) || body.coachIds.length === 0) {
                return c.json({ error: "Missing required field: coachIds (string[])" }, 400);
            }

            const items = await listAllContext(body.coachIds);
            return c.json({ items });
        } catch (error: any) {
            console.error("List all context error:", error);
            return c.json(
                { error: error.message || "Failed to list all context" },
                500
            );
        }
    },

    /**
     * List all context sources for a coach.
     * 
     * Body (JSON):
     *   - coachId: string (required)
     */
    async listContext(c: Context) {
        try {
            const body = await c.req.json<{ coachId: string }>();

            if (!body.coachId) {
                return c.json({ error: "Missing required field: coachId" }, 400);
            }

            const items = await listCoachContext(body.coachId);

            return c.json({ items });
        } catch (error: any) {
            console.error("Context list error:", error);
            return c.json(
                { error: error.message || "Failed to list context" },
                500
            );
        }
    },

    /**
     * Delete context embeddings for a coach.
     * Optionally delete a specific source (file/note).
     * 
     * Body (JSON):
     *   - coachId: string (required)
     *   - sourceName: string (optional) - if provided, only deletes that specific source
     */
    async deleteContext(c: Context) {
        try {
            const body = await c.req.json<{ coachId: string; sourceName?: string }>();

            if (!body.coachId) {
                return c.json({ error: "Missing required field: coachId" }, 400);
            }

            await deleteCoachEmbeddings(body.coachId, body.sourceName);

            return c.json({
                success: true,
                message: body.sourceName
                    ? `Deleted context source '${body.sourceName}'`
                    : `Deleted all context for coach ${body.coachId}`,
            });
        } catch (error: any) {
            console.error("Context delete error:", error);
            return c.json(
                { error: error.message || "Failed to delete context" },
                500
            );
        }
    },
};
