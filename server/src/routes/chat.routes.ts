import { Hono } from "hono";
import { chatController } from "../controllers/chat.controller";

const chatRoutes = new Hono();

// POST /chat/message - Send a message and get AI response (non-streaming)
chatRoutes.post("/message", chatController.sendMessage);

// POST /chat/message/stream - Send a message with streaming response
chatRoutes.post("/message/stream", chatController.sendMessageStream);

// POST /chat/prompt/enhance - Enhance a system prompt
chatRoutes.post("/prompt/enhance", chatController.enhancePrompt);

export default chatRoutes;
