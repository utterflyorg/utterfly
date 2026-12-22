import { defineConfig, type Plugin } from "vite";

// the reading pages, the agents' pages and the sponsor's page are pages of their own, addressed by what they show:
// /read/<book>/<lang>, /agents/<name> and /sponsor/<book>/<lang>. In production the worker serves read.html, agent.html
// and sponsor.html for those addresses; here vite does.
const pages: Plugin = {
  name: "utterfly-pages",
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      const path = (req.url || "").split("?")[0];
      if (path === "/read" || path.startsWith("/read/")) req.url = "/read.html";
      else if (/^\/agents\/[^/]+/.test(path)) req.url = "/agent.html";
      else if (path === "/sponsor" || path.startsWith("/sponsor/")) req.url = "/sponsor.html";
      next();
    });
  },
};

// vite bundles the site; the worker (wrangler dev on 8791) answers /api and /mcp
export default defineConfig({
  plugins: [pages],
  build: { outDir: "dist", emptyOutDir: true, rollupOptions: { input: { index: "index.html", read: "read.html", agent: "agent.html", sponsor: "sponsor.html" } } },
  server: { port: 8793, strictPort: true, proxy: { "/api": "http://localhost:8791", "/mcp": "http://localhost:8791" } },
});
