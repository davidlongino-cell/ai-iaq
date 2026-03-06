import { type Express } from "express";
import { createServer as createViteServer, createLogger } from "vite";
import { type Server } from "http";
import viteConfig from "../vite.config";
import fs from "fs";
import path from "path";
import { nanoid } from "nanoid";

const viteLogger = createLogger();

export async function setupVite(server: Server, app: Express) {
  const serverOptions = {
    middlewareMode: true,
    hmr: { server, path: "/vite-hmr" },
    allowedHosts: true as const,
  };

  const vite = await createViteServer({
    ...viteConfig,
    configFile: false,
    customLogger: {
      ...viteLogger,
      error: (msg, options) => {
        viteLogger.error(msg, options);
        process.exit(1);
      },
    },
    server: serverOptions,
    appType: "custom",
  });

  app.use(vite.middlewares);

  app.use("/{*path}", async (req, res, next) => {
    const url = req.originalUrl;

    try {
      const clientTemplate = path.resolve(
        import.meta.dirname,
        "..",
        "client",
        "index.html",
      );

      let template = await fs.promises.readFile(clientTemplate, "utf-8");
      template = template.replace(
        `src="/src/main.tsx"`,
        `src="/src/main.tsx?v=${nanoid()}"`,
      );

      const compiledCssPath = path.resolve(import.meta.dirname, "..", "client", "public", "compiled.css");
      try {
        const compiledCss = await fs.promises.readFile(compiledCssPath, "utf-8");
        template = template.replace(
          `<link rel="stylesheet" href="/compiled.css" />`,
          `<style>${compiledCss}</style>`,
        );
      } catch {}

      const ua = req.headers["user-agent"] || "";
      const isMobile = /iPhone|iPad|iPod|Android|capacitor/i.test(ua);
      console.log(`[HTML] UA: ${ua.substring(0, 80)} | Mobile: ${isMobile} | hasStyle: ${template.includes('<style>')}`);

      if (isMobile) {
        res.status(200).set({ "Content-Type": "text/html" }).end(template);
      } else {
        const page = await vite.transformIndexHtml(url, template);
        res.status(200).set({ "Content-Type": "text/html" }).end(page);
      }
    } catch (e) {
      vite.ssrFixStacktrace(e as Error);
      next(e);
    }
  });
}
