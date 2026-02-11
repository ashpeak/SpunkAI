import { Hono } from "hono";
import { contextController } from "../controllers/context.controller";

const contextRoutes = new Hono();

// POST /context/upload - Upload PDF or text context for a coach
contextRoutes.post("/upload", contextController.uploadContext);

// POST /context/search - Search context (for debugging/testing)
contextRoutes.post("/search", contextController.searchContext);

// POST /context/list - List all context sources for a coach
contextRoutes.post("/list", contextController.listContext);

// POST /context/list-all - List context sources across multiple coaches
contextRoutes.post("/list-all", contextController.listAll);

// POST /context/delete - Delete context for a coach (optionally by source)
contextRoutes.post("/delete", contextController.deleteContext);

export default contextRoutes;
