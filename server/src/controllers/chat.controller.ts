import { Context } from "hono";
import { streamSSE } from "hono/streaming";
import { processMessage, processMessageStream, ChatRequest, enhanceSystemPrompt } from "../services/chat.service";

export const chatController = {
    /**
     * Process a chat message and get AI response (non-streaming)
     */
    async sendMessage(c: Context) {
        try {
            const body = await c.req.json<ChatRequest>();

            // Validate required fields
            if (!body.conversationId || !body.coachId || !body.userId || !body.message) {
                return c.json(
                    {
                        error: "Missing required fields: conversationId, coachId, userId, message",
                    },
                    400
                );
            }

            const response = await processMessage(body);

            return c.json(response);
        } catch (error: any) {
            console.error("Chat controller error:", error);
            return c.json(
                {
                    error: error.message || "Failed to process message",
                },
                500
            );
        }
    },

    /**
     * Process a chat message with streaming response
     */
    async sendMessageStream(c: Context) {
        try {
            const body = await c.req.json<ChatRequest>();

            // Validate required fields
            if (!body.conversationId || !body.coachId || !body.userId || !body.message) {
                return c.json(
                    {
                        error: "Missing required fields: conversationId, coachId, userId, message",
                    },
                    400
                );
            }

            return streamSSE(c, async (stream) => {
                try {
                    for await (const chunk of processMessageStream(body)) {
                        await stream.writeSSE({
                            event: chunk.type,
                            data: JSON.stringify(chunk.data),
                        });
                    }
                } catch (error: any) {
                    console.error("SSE stream error:", error);
                    await stream.writeSSE({
                        event: "error",
                        data: JSON.stringify({ message: error.message }),
                    });
                }
            });
        } catch (error: any) {
            console.error("Chat streaming error:", error);
            return c.json(
                {
                    error: error.message || "Failed to process message",
                },
                500
            );
        }
    },

    /**
     * Enhance a system prompt
     */
    async enhancePrompt(c: Context) {
        try {
            const body = await c.req.json<{ prompt: string }>();

            if (!body.prompt) {
                return c.json({ error: "Missing prompt field" }, 400);
            }

            const enhancedPrompt = await enhanceSystemPrompt(body.prompt);

            return c.json({ enhancedPrompt });
        } catch (error: any) {
            console.error("Enhance prompt error:", error);
            return c.json(
                {
                    error: error.message || "Failed to enhance prompt",
                },
                500
            );
        }
    },
};
