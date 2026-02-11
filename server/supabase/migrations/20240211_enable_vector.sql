-- Enable the pgvector extension (must be done by a superuser / service_role)
CREATE EXTENSION IF NOT EXISTS vector;

-- Embeddings table for RAG context
CREATE TABLE IF NOT EXISTS embeddings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    coach_id UUID NOT NULL,
    content TEXT NOT NULL,
    embedding vector(768),  -- text-embedding-005 outputs 768 dimensions
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- Index for fast similarity search (using cosine distance)
CREATE INDEX IF NOT EXISTS embeddings_embedding_idx
    ON embeddings
    USING ivfflat (embedding vector_cosine_ops)
    WITH (lists = 100);

-- Index for filtering by coach_id
CREATE INDEX IF NOT EXISTS embeddings_coach_id_idx
    ON embeddings (coach_id);

-- RPC function to search for similar documents
CREATE OR REPLACE FUNCTION match_documents(
    query_embedding vector(768),
    match_count INT DEFAULT 5,
    filter_coach_id UUID DEFAULT NULL
)
RETURNS TABLE (
    id UUID,
    content TEXT,
    metadata JSONB,
    similarity FLOAT
)
LANGUAGE plpgsql
AS $$
BEGIN
    RETURN QUERY
    SELECT
        e.id,
        e.content,
        e.metadata,
        1 - (e.embedding <=> query_embedding) AS similarity
    FROM embeddings e
    WHERE
        (filter_coach_id IS NULL OR e.coach_id = filter_coach_id)
    ORDER BY e.embedding <=> query_embedding
    LIMIT match_count;
END;
$$;
