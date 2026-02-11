import { config } from "../config";
import { supabaseAdmin } from "../lib/supabase";
import { VertexAI } from "@google-cloud/vertexai";
import path from "path";

// Ensure credentials are set for the Vertex AI SDK
if (config.vertex.credentialsPath) {
    process.env.GOOGLE_APPLICATION_CREDENTIALS = path.resolve(config.vertex.credentialsPath);
}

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
 * Generate embeddings for multiple texts in batched requests.
 * Processes batches SEQUENTIALLY to avoid memory spikes.
 * Vertex AI supports up to 250 instances per call, but we use 50
 * to keep memory usage reasonable.
 */
export async function generateEmbeddingsBatch(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];

    const accessToken = await getAccessToken();
    const url = `https://${config.vertex.location}-aiplatform.googleapis.com/v1/projects/${config.vertex.project}/locations/${config.vertex.location}/publishers/google/models/${EMBEDDING_MODEL}:predict`;

    // Use a smaller batch size to reduce memory footprint per request
    const BATCH_SIZE = 50;

    // Split texts into batches
    const batches: string[][] = [];
    for (let i = 0; i < texts.length; i += BATCH_SIZE) {
        batches.push(texts.slice(i, i + BATCH_SIZE));
    }

    console.log(`[Embedding] Processing ${batches.length} batch(es) sequentially...`);

    // Process batches SEQUENTIALLY to avoid memory spikes
    const allEmbeddings: number[][] = [];

    for (let index = 0; index < batches.length; index++) {
        const batch = batches[index];
        try {
            console.log(`[Embedding] Processing batch ${index + 1}/${batches.length} (${batch.length} texts)...`);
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
            const batchEmbeddings = data.predictions.map(p => p.embeddings.values);
            allEmbeddings.push(...batchEmbeddings);
        } catch (error) {
            console.error(`[Embedding] Error processing batch ${index}:`, error);
            throw error;
        }
    }

    return allEmbeddings;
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

    // Clean up the text (handle various whitespace and control characters)
    const cleanText = text.replace(/[\s\u0000-\u001f]+/g, " ").trim();

    if (cleanText.length <= chunkSize) {
        return [cleanText];
    }

    const chunks: string[] = [];
    let start = 0;
    const MAX_CHUNKS = 10000; // Safety limit to prevent OOM

    while (start < cleanText.length) {
        // Check for infinite loop / explosion
        if (chunks.length >= MAX_CHUNKS) {
            console.warn(`[Embedding] chunkText hit safety limit of ${MAX_CHUNKS} chunks. stopping.`);
            break;
        }

        let end = Math.min(start + chunkSize, cleanText.length);

        // Try to break at a sentence boundary (. ! ? or newline)
        if (end < cleanText.length) {
            // Look for sentence terminators in the second half of the chunk
            // to avoid very short chunks
            const searchStart = Math.max(start + Math.floor(chunkSize * 0.5), start);
            const relativeEnd = end;

            const slice = cleanText.slice(searchStart, relativeEnd);
            const lastPeriod = slice.lastIndexOf(".");
            const lastExcl = slice.lastIndexOf("!");
            const lastQuestion = slice.lastIndexOf("?");

            // Calculate absolute position
            const bestBreak = Math.max(lastPeriod, lastExcl, lastQuestion);

            if (bestBreak !== -1) {
                end = searchStart + bestBreak + 1;
            }
        }

        const chunk = cleanText.slice(start, end).trim();
        if (chunk.length > 0) {
            chunks.push(chunk);
        }

        // Calculate next start position
        // Ensure we ALWAYS make forward progress
        let nextStart = end - overlap;

        // If overlap effectively cancels progress (unlikely with sensible defaults but possible),
        // force at least 10% progress or 1 char
        if (nextStart <= start) {
            nextStart = Math.min(start + Math.max(1, Math.floor(chunkSize * 0.1)), cleanText.length);
        }

        start = nextStart;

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

/**
 * Extract text from a PDF using Gemini AI.
 *
 * Instead of loading a heavy PDF rendering engine locally (which causes 4GB+
 * OOM crashes), we send the PDF buffer to Gemini as multimodal input.
 * Gemini extracts clean, well-structured text — removing noise like repeated
 * headers/footers and formatting artifacts — while preserving all meaningful
 * content for high-quality RAG embeddings.
 */
export async function parsePDF(buffer: Buffer): Promise<string> {
    try {
        console.log(`[Embedding] Sending PDF (${(buffer.length / 1024).toFixed(1)}KB) to Gemini for text extraction...`);

        const vertexAI = new VertexAI({
            project: config.vertex.project,
            location: config.vertex.location,
        });

        const model = vertexAI.getGenerativeModel({
            model: config.vertex.modelId,
            generationConfig: {
                maxOutputTokens: 8192,
                temperature: 0,  // Deterministic — we want accurate extraction
            },
        });

        const result = await model.generateContent({
            contents: [{
                role: "user",
                parts: [
                    {
                        inlineData: {
                            mimeType: "application/pdf",
                            data: buffer.toString("base64"),
                        },
                    },
                    {
                        text: `Extract all the text content from this PDF document.

Rules:
- Return ONLY the extracted text, no commentary or explanations.
- Preserve the logical structure (headings, paragraphs, lists, tables).
- Remove repeated headers, footers, page numbers, and watermarks.
- Clean up formatting artifacts (broken words, random spacing).
- Keep all meaningful content — do NOT summarize or skip any information.
- For tables, format them in a readable plain-text layout.`,
                    },
                ],
            }],
        });

        let extractedText = "";
        if (result.response.candidates?.[0]?.content?.parts) {
            for (const part of result.response.candidates[0].content.parts) {
                if (part.text) {
                    extractedText += part.text;
                }
            }
        }

        extractedText = extractedText.trim();

        if (!extractedText) {
            throw new Error("Gemini returned empty text from PDF");
        }

        console.log(`[Embedding] Gemini extracted ${extractedText.length} characters from PDF`);
        return extractedText;
    } catch (error: any) {
        console.error("PDF Parse error:", error);
        throw new Error(`Failed to parse PDF document: ${error.message}`);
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
 * List context sources across multiple coaches at once.
 * Returns items with coachId so the frontend can group/filter.
 */
export async function listAllContext(coachIds: string[]): Promise<any[]> {
    if (coachIds.length === 0) return [];

    const { data, error } = await supabaseAdmin
        .from("embeddings")
        .select("id, coach_id, metadata, created_at")
        .in("coach_id", coachIds)
        .order("created_at", { ascending: false });

    if (error) {
        console.error("[Embedding] ListAll error:", error);
        throw new Error(`Failed to list all context: ${error.message}`);
    }

    // Group by (coach_id + source) to deduplicate chunks
    const key = (coachId: string, source: string) => `${coachId}::${source}`;
    const sources = new Map<string, any>();

    for (const item of data || []) {
        const sourceName = item.metadata?.source || "Unknown";
        const k = key(item.coach_id, sourceName);

        if (!sources.has(k)) {
            sources.set(k, {
                id: sourceName,
                coachId: item.coach_id,
                type: item.metadata?.sourceType || "text",
                content: item.metadata?.sourceType === "text" ? "Text Note" : sourceName,
                fileName: sourceName,
                createdAt: item.created_at,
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
