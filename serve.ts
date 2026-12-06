const port = Number(Bun.env.PORT ?? 5173);
const hostname = Bun.env.HOST ?? "0.0.0.0";
const staticDir = Bun.env.STATIC;

if (staticDir) {
  const root = staticDir.replace(/\/$/, "");
  const server = Bun.serve({
    port,
    hostname,
    async fetch(req) {
      const url = new URL(req.url);
      let path = decodeURIComponent(url.pathname);
      if (path === "/" || path === "") path = "/index.html";
      if (path.includes("..")) return new Response("Not found", { status: 404 });
      const file = Bun.file(`${root}${path}`);
      if (await file.exists()) return new Response(file);
      return new Response("Not found", { status: 404 });
    },
  });
  console.log(`JordGlob (static) http://${hostname}:${server.port}/`);
} else {
  const homepage = (await import("./index.html")).default;
  const server = Bun.serve({
    port,
    hostname,
    development: {
      hmr: true,
      console: true,
    },
    routes: {
      "/": homepage,
    },
  });
  console.log(`JordGlob http://${hostname}:${server.port}/`);
}
