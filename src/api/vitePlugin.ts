import type { Plugin } from "vite";
import { handleLookupRequest } from "./lookup";

export function georepApiPlugin(): Plugin {
  return {
    name: "georep-api",
    configureServer(server) {
      server.middlewares.use("/api/lookup", async (req, res) => {
        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }

        const request = new Request("http://localhost/api/lookup", {
          method: req.method,
          headers: req.headers as HeadersInit,
          body: chunks.length > 0 ? Buffer.concat(chunks) : undefined
        });
        const response = await handleLookupRequest(request);

        res.statusCode = response.status;
        response.headers.forEach((value, key) => res.setHeader(key, value));
        res.end(await response.text());
      });
    }
  };
}

