// This process only serves the private Electron session on loopback.
const http = require("node:http");
const next = require("next");
const web = next({ dev: false, dir: process.cwd(), hostname: "127.0.0.1" });
const handle = web.getRequestHandler();
process.on("disconnect", () => process.exit());
process.once("message", async ({ secret }) => {
    await web.prepare();
    const server = http.createServer((req, res) => {
        const host = "127.0.0.1:" + server.address().port;
        if (
            req.headers.host !== host ||
            req.headers["x-hengzoo-session"] !== secret ||
            (req.headers.origin && req.headers.origin !== "http://" + host)
        ) {
            res.writeHead(403).end();
            return;
        }
        delete req.headers["x-hengzoo-session"];
        handle(req, res);
    });
    server.listen(0, "127.0.0.1", () => process.send({ port: server.address().port }));
});
