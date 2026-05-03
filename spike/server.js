// Tiny static server for the spike. localhost is a Web Bluetooth secure context.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const PORT = Number(process.env.PORT ?? 4001);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    let path = decodeURIComponent(url.pathname);
    if (path === "/") path = "/index.html";
    const safe = normalize(path).replace(/^([\\/]+)/, "");
    const file = join(ROOT, safe);
    if (!file.startsWith(ROOT)) { res.statusCode = 403; return res.end("forbidden"); }
    const data = await readFile(file);
    res.setHeader("Content-Type", MIME[extname(file)] ?? "application/octet-stream");
    res.setHeader("Cache-Control", "no-store");
    res.end(data);
  } catch (e) {
    res.statusCode = e.code === "ENOENT" ? 404 : 500;
    res.end(e.message);
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`spike: http://0.0.0.0:${PORT}/  (pid ${process.pid})`);
});
