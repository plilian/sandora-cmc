/**
 * Stand-in for Google's Gemini API in end-to-end tests: every generateContent call answers 429 (free-tier quota used up),
 * so the app's model router exhausts its chain and the run falls back to rule-based mode. GET returns 200 for readiness.
 */
import http from "node:http";

const port = Number(process.env.MOCK_GEMINI_PORT ?? 3299);
http
  .createServer((req, res) => {
    if (req.method === "GET") {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("mock gemini ready");
      return;
    }
    req.resume();
    req.on("end", () => {
      res.writeHead(429, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Quota exceeded (mock)", details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "30s" }] } }));
    });
  })
  .listen(port, () => console.log(`mock gemini on ${port}`));
