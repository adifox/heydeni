import { createServer } from "node:http";
import { importWorkerConfig } from "../src/lib/firebase";
import { importEventStatus } from "../src/lib/import-events";

const { projectId } = importWorkerConfig();
const server = createServer(async (request, response) => {
  request.resume();
  if (request.method !== "POST" || request.url !== "/") {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(await importEventStatus(request.headers, projectId)).end();
});

server.listen(Number(process.env.PORT ?? 8080), "0.0.0.0");
process.once("SIGTERM", () => server.close(() => process.exit(0)));
