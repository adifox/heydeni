import { createServer, request } from "node:http";

const route = "/api/whatsapp/twilio";
const port = Number(process.env.PORT ?? 3000);
const relayPort = Number(process.env.TWILIO_RELAY_PORT ?? 3081);
if (
  ![port, relayPort].every((value) => Number.isInteger(value) && value >= 1024 && value <= 65535) ||
  port === relayPort
) throw new Error("Los puertos locales de HeyDeni y del relay deben ser válidos y distintos.");

const server = createServer({ headersTimeout: 5000, requestTimeout: 20000 }, (incoming, outgoing) => {
  if (
    incoming.method !== "POST" || incoming.url !== route ||
    typeof incoming.headers["x-twilio-signature"] !== "string"
  ) {
    outgoing.writeHead(404).end();
    return;
  }

  const upstream = request({
    host: "127.0.0.1",
    port,
    path: route,
    method: "POST",
    headers: {
      "content-type": incoming.headers["content-type"] ?? "",
      "x-twilio-signature": incoming.headers["x-twilio-signature"],
    },
    timeout: 12000,
  }, (response) => {
    outgoing.writeHead(response.statusCode ?? 502, {
      "content-type": response.headers["content-type"] ?? "text/plain",
      "cache-control": "no-store",
    });
    response.pipe(outgoing);
  });
  upstream.on("timeout", () => upstream.destroy());
  upstream.on("error", () => {
    if (!outgoing.headersSent) outgoing.writeHead(502);
    outgoing.end();
  });
  outgoing.on("close", () => upstream.destroy());
  incoming.on("error", () => upstream.destroy());
  incoming.pipe(upstream);
});

server.listen(relayPort, "127.0.0.1", () => {
  console.log(`Relay local de Twilio: http://127.0.0.1:${relayPort}${route}`);
});
