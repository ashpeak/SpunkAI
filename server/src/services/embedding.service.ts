import { config } from "../config";
import { supabaseAdmin } from "../lib/supabase";

// ─── Vertex AI Embedding Client ───────────────────────────────────────────────
// We use the REST API directly because the @google-cloud/vertexai SDK
// focuses on generative models and doesn't expose the text-embedding endpoint
// in a convenient way. The REST API is simple and well-documented.

const EMBEDDING_MODEL = "text-embedding-005";
const EMBEDDING_DIMENSION = 768;

interface EmbeddingResponse {
    predictions: {
        embeddings: {
            values: number[];
        };
    }[];
}

/**
 * Get an access token using the service account credentials.
 * We shell out to `gcloud` or use the metadata server, but since we already
 * have GOOGLE_APPLICATION_CREDENTIALS set, we use the google-auth-library approach.
 */
async function getAccessToken(): Promise<string> {
    // Dynamic import to avoid issues if not installed – but we'll use
    // the built-in approach via the credentials file
    const { GoogleAuth } = await import("google-auth-library");
    const auth = new GoogleAuth({
        scopes: ["https://www.googleapis.com/auth/cloud-platform"],
    });
    const client = await auth.getClient();
    const tokenResponse = await client.getAccessToken();
    return tokenResponse.token || "";
}

/**
 * Generate an embedding vector for a single text string.
 */
export async function generateEmbedding(text: string): Promise<number[]> {
    const accessToken = await getAccessToken();
    const url = `https://${config.vertex.location}-aiplatform.googleapis.com/v1/projects/${config.vertex.project}/locations/${config.vertex.location}/publishers/google/models/${EMBEDDING_MODEL}:predict`;

    const response = await fetch(url, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
            instances: [{ content: text }],
        }),
    });

    if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Embedding API error (${response.status}): ${errorText}`);
    }

    const data = (await response.json()) as EmbeddingResponse;
    return data.predictions[0].embeddings.values;
}

/**
 * Generate embeddings for multiple texts in a single batch request.
 * Vertex AI supports batching up to 250 instances per call.
 */
export async function generateEmbeddingsBatch(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];

    const accessToken = await getAccessToken();
    const url = `https://${config.vertex.location}-aiplatform.googleapis.com/v1/projects/${config.vertex.project}/locations/${config.vertex.location}/publishers/google/models/${EMBEDDING_MODEL}:predict`;

    // Vertex AI batch limit is 250
    const BATCH_SIZE = 250;

    // Split texts into batches
    const batches: string[][] = [];
    for (let i = 0; i < texts.length; i += BATCH_SIZE) {
        batches.push(texts.slice(i, i + BATCH_SIZE));
    }

    console.log(`[Embedding] Processing ${batches.length} batches in parallel...`);

    // Process all batches in parallel
    // If rate limits become an issue, we can implement concurrency limiting here
    const batchPromises = batches.map(async (batch, index) => {
        try {
            const response = await fetch(url, {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${accessToken}`,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    instances: batch.map((content) => ({ content })),
                }),
            });

            if (!response.ok) {
                const errorText = await response.text();
                throw new Error(`Embedding batch API error (Batch ${index}, ${response.status}): ${errorText}`);
            }

            const data = (await response.json()) as EmbeddingResponse;
            return data.predictions.map(p => p.embeddings.values);
        } catch (error) {
            console.error(`[Embedding] Error processing batch ${index}:`, error);
            throw error; // Re-throw to fail the whole operation
        }
    });

    const results = await Promise.all(batchPromises);

    // Flatten results to match input order
    // flat() is safe here as results are arrays of arrays of numbers
    return results.flat();
}

// ─── Text Chunking ────────────────────────────────────────────────────────────

/**
 * Split text into overlapping chunks for embedding.
 * Uses a simple character-based approach with sentence-boundary awareness.
 */
export function chunkText(
    text: string,
    chunkSize: number = 1000,
    overlap: number = 200
): string[] {
    if (!text || text.trim().length === 0) return [];

    // Clean up the text
    const cleanText = text.replace(/\s+/g, " ").trim();

    if (cleanText.length <= chunkSize) {
        return [cleanText];
    }

    const chunks: string[] = [];
    let start = 0;

    while (start < cleanText.length) {
        let end = Math.min(start + chunkSize, cleanText.length);

        // Try to break at a sentence boundary (. ! ? or newline)
        if (end < cleanText.length) {
            const lastPeriod = cleanText.lastIndexOf(".", end);
            const lastExcl = cleanText.lastIndexOf("!", end);
            const lastQuestion = cleanText.lastIndexOf("?", end);
            const lastNewline = cleanText.lastIndexOf("\n", end);

            const breakPoint = Math.max(lastPeriod, lastExcl, lastQuestion, lastNewline);

            // Only use the break point if it's within the current chunk
            if (breakPoint > start + chunkSize * 0.5) {
                end = breakPoint + 1;
            }
        }

        const chunk = cleanText.slice(start, end).trim();
        if (chunk.length > 0) {
            chunks.push(chunk);
        }

        // Move forward, but overlap with previous chunk
        start = end - overlap;
        if (start >= cleanText.length) break;
    }

    return chunks;
}

// ─── Storage & Retrieval ──────────────────────────────────────────────────────

interface ChunkWithMeta {
    text: string;
    metadata?: Record<string, any>;
}

/**
 * Store text chunks with their embeddings in Supabase.
 */
export async function storeEmbeddings(
    coachId: string,
    chunks: ChunkWithMeta[]
): Promise<{ count: number }> {
    if (chunks.length === 0) return { count: 0 };

    console.log(`[Embedding] Generating embeddings for ${chunks.length} chunks...`);

    // Generate embeddings in batch
    const texts = chunks.map((c) => c.text);
    const embeddings = await generateEmbeddingsBatch(texts);

    // Prepare rows for insert
    const rows = chunks.map((chunk, i) => ({
        coach_id: coachId,
        content: chunk.text,
        embedding: JSON.stringify(embeddings[i]),
        metadata: chunk.metadata || {},
    }));

    // Insert in batches of 50 to avoid payload size limits
    const INSERT_BATCH = 50;
    let totalInserted = 0;

    for (let i = 0; i < rows.length; i += INSERT_BATCH) {
        const batch = rows.slice(i, i + INSERT_BATCH);
        const { error } = await supabaseAdmin.from("embeddings").insert(batch);

        if (error) {
            console.error("[Embedding] Insert error:", error);
            throw new Error(`Failed to store embeddings: ${error.message}`);
        }
        totalInserted += batch.length;
    }

    console.log(`[Embedding] Stored ${totalInserted} embeddings for coach ${coachId}`);
    return { count: totalInserted };
}

/**
 * Search for documents similar to a query string.
 * Returns the top N most relevant chunks.
 */
export async function searchSimilarDocuments(
    query: string,
    coachId: string,
    limit: number = 5,
    similarityThreshold: number = 0.3
): Promise<{ content: string; similarity: number; metadata: any }[]> {
    // Generate embedding for the query
    const queryEmbedding = await generateEmbedding(query);

    // Call the match_documents RPC function
    const { data, error } = await supabaseAdmin.rpc("match_documents", {
        query_embedding: JSON.stringify(queryEmbedding),
        match_count: limit,
        filter_coach_id: coachId,
    });

    if (error) {
        console.error("[Embedding] Search error:", error);
        throw new Error(`Failed to search documents: ${error.message}`);
    }

    // Filter by similarity threshold
    const results = (data || []).filter(
        (doc: any) => doc.similarity >= similarityThreshold
    );

    console.log(
        `[Embedding] Found ${results.length} relevant chunks (threshold: ${similarityThreshold})`
    );

    return results.map((doc: any) => ({
        content: doc.content,
        similarity: doc.similarity,
        metadata: doc.metadata,
    }));
}

// ─── PDF Processing ───────────────────────────────────────────────────────────

export async function parsePDF(buffer: Buffer): Promise<string> {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const pdf = require("pdf-parse");

    try {
        const data = await pdf(buffer);
        return data.text;
    } catch (error) {
        console.error("PDF Parse error:", error);
        throw new Error("Failed to parse PDF document");
    }
}

/**
 * Process a document (PDF buffer or plain text), chunk it, embed, and store.
 */
export async function processDocument(
    coachId: string,
    content: Buffer | string,
    options: {
        sourceType: "pdf" | "text";
        sourceName?: string;
        chunkSize?: number;
        chunkOverlap?: number;
    }
): Promise<{ chunksStored: number }> {
    let text: string;

    if (options.sourceType === "pdf" && Buffer.isBuffer(content)) {
        console.log(`[Embedding] Parsing PDF: ${options.sourceName || "unknown"}`);
        text = await parsePDF(content);
    } else {
        text = typeof content === "string" ? content : content.toString("utf-8");
    }

    if (!text || text.trim().length === 0) {
        console.log("[Embedding] No text content found in document");
        return { chunksStored: 0 };
    }

    console.log(`[Embedding] Extracted ${text.length} characters`);

    // Chunk the text
    const textChunks = chunkText(
        text,
        options.chunkSize || 1000,
        options.chunkOverlap || 200
    );

    console.log(`[Embedding] Split into ${textChunks.length} chunks`);

    // Build chunks with metadata
    const chunksWithMeta: ChunkWithMeta[] = textChunks.map((chunk, index) => ({
        text: chunk,
        metadata: {
            source: options.sourceName || "unknown",
            sourceType: options.sourceType,
            chunkIndex: index,
            totalChunks: textChunks.length,
        },
    }));

    // Store embeddings
    const result = await storeEmbeddings(coachId, chunksWithMeta);
    return { chunksStored: result.count };
}

/**
 * List all context sources for a coach.
 * Groups chunks by their source name to return a list of "files" or "notes".
 */
export async function listCoachContext(coachId: string): Promise<any[]> {
    // Fetch all metadata for this coach
    // Note: This might get heavy if there are thousands of chunks.
    // Ideally we'd use a .rpc() for distinct sources, but this works for MVP.
    const { data, error } = await supabaseAdmin
        .from("embeddings")
        .select("id, metadata, created_at")
        .eq("coach_id", coachId)
        .order("created_at", { ascending: false });

    if (error) {
        console.error("[Embedding] List error:", error);
        throw new Error(`Failed to list context: ${error.message}`);
    }

    // Group by source in memory
    const sources = new Map<string, any>();

    for (const item of data || []) {
        const sourceName = item.metadata?.source || "Unknown";

        // Only add if not already present (since we ordered by created_at desc, we get the latest)
        if (!sources.has(sourceName)) {
            sources.set(sourceName, {
                id: sourceName, // Use source name as ID for deletion references
                type: item.metadata?.sourceType || "text",
                content: item.metadata?.sourceType === 'text' ? "Text Note" : sourceName,
                fileName: sourceName,
                createdAt: item.created_at
            });
        }
    }

    return Array.from(sources.values());
}

/**
 * Delete embeddings for a given coach.
 * Optionally filter by source name to delete a specific file/note.
 */
export async function deleteCoachEmbeddings(coachId: string, sourceName?: string): Promise<void> {
    let query = supabaseAdmin
        .from("embeddings")
        .delete()
        .eq("coach_id", coachId);

    if (sourceName) {
        // Use the JSON containment operator or text search on the metadata column
        // metadata->>'source' = sourceName
        query = query.filter("metadata->>source", "eq", sourceName);
    }

    const { error } = await query;

    if (error) {
        console.error("[Embedding] Delete error:", error);
        throw new Error(`Failed to delete embeddings: ${error.message}`);
    }

    console.log(`[Embedding] Deleted embeddings for coach ${coachId}${sourceName ? ` (source: ${sourceName})` : ""}`);
}
