import { createServer } from "node:http";

process.env.WAVVY_WORKER = "1";

const port = Number(process.env.PORT ?? "8080");

createServer(async (request, response) => {
  if (request.method === "GET" && request.url === "/health") {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ ok: true }));
    return;
  }

  if (request.method !== "POST" || request.url !== "/process") {
    response.writeHead(404, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: "Not found" }));
    return;
  }

  try {
    const body = await readJsonBody(request);
    const submissionId =
      body && typeof body === "object" && "submissionId" in body
        ? body.submissionId
        : undefined;

    if (typeof submissionId !== "string" || !submissionId.trim()) {
      response.writeHead(400, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: "submissionId is required" }));
      return;
    }

    const { processSubmission } = await import("./process-submission");
    await processSubmission(submissionId);
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ ok: true, submissionId }));
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Submission processing failed";
    console.error(message);
    response.writeHead(500, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: message }));
  }
}).listen(port, "0.0.0.0", () => {
  console.log(`Wavvy worker service listening on port ${port}`);
});

async function readJsonBody(request: AsyncIterable<Uint8Array>) {
  const chunks: Uint8Array[] = [];
  let length = 0;

  for await (const chunk of request) {
    length += chunk.byteLength;
    if (length > 64 * 1024) {
      throw new Error("Request body is too large");
    }
    chunks.push(chunk);
  }

  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
}
