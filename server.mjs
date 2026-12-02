import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";

try { process.loadEnvFile?.(".env"); } catch {}
try { process.loadEnvFile?.(".env.local"); } catch {}

const root = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(root, "public");
const port = Number(process.env.PORT || 3000);
const GEMINI_MODELS = ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash"];
const CHAT_LANGUAGES = { en: "English", si: "Sinhala", ta: "Tamil", hi: "Hindi", zu: "isiZulu" };
const ELEVENLABS_LANGUAGES = new Set(["en", "hi", "ta"]);
const EVENT_CONTEXT = `
Live Event Status (Updated Dec 2026):
- Event: IET RoboDash V1 — Inter-University Autonomous Line-Following Robot Competition
- Website: https://robodash.tech/
- Event Day: December 16, 2026 at SLTMobitel Nebula Institute of Technology (SLTMNIT), Negombo Road, Welisara, Sri Lanka
- Registration Status: Self-registration closed after Nov 30, 2026. Teams are managed by Admins and Front-Gate Registrars on event day.
- Prize Pool: LKR 90,000+ total cash prizes (Champion LKR 40,000, 1st Runner-Up LKR 30,000, 2nd Runner-Up LKR 20,000, plus Best Innovation Award).
- Event-Day Check-In & Refreshments: Each team has a QR Pass inside their Team Portal (/team/dashboard) used for Front-Gate Attendance Check-In by Registrars and Refreshment Gathering verification by Admins.
`;

async function readJson(req) {
  let body = "";
  for await (const chunk of req) body += chunk;
  if (!body) return {};
  return JSON.parse(body);
}

function sendJson(res, status, value) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(value));
}

async function chat(req, res) {
  try {
    const { message, history = [], language = "en" } = await readJson(req);
    if (typeof message !== "string" || !message.trim() || message.length > 500) {
      return sendJson(res, 400, { error: "Message missing or too long" });
    }
    if (!Object.hasOwn(CHAT_LANGUAGES, language)) {
      return sendJson(res, 400, { error: "Unsupported language" });
    }
    if (!Array.isArray(history)) {
      return sendJson(res, 400, { error: "Invalid history" });
    }
    if (!process.env.GEMINI_API_KEY) {
      return sendJson(res, 500, { error: "GEMINI_API_KEY is not configured" });
    }

    const rulebook = await fs.readFile(path.join(root, "rulebook.txt"), "utf8");
    const systemText = [
      rulebook,
      EVENT_CONTEXT,
      `The selected response language is ${CHAT_LANGUAGES[language]} (${language}).`,
      "If the latest user message is clearly written in another supported language, answer in that language; otherwise use the selected language.",
      "Be concise, helpful, and friendly. Use facts from the official rulebook and live event status. Preserve every number, score, limit, formula, penalty, and result accurately.",
      "Return a JSON object with exactly two fields: reply (the complete user-facing answer) and language (the code en, si, ta, hi, or zu matching the language used in reply).",
    ].join("\n\n");
    const validHistory = history.filter((item) =>
      item &&
      (item.role === "user" || item.role === "model") &&
      Array.isArray(item.parts) &&
      item.parts.every((part) => part && typeof part.text === "string"),
    ).slice(-6);
    const contents = [
      ...validHistory,
      { role: "user", parts: [{ text: message.trim() }] },
    ];
    let data;
    let response;
    for (const model of GEMINI_MODELS) {
      const url =
        `https://generativelanguage.googleapis.com/v1beta/models/${model}` +
        `:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`;
      response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemText }] },
          contents,
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 600,
            responseMimeType: "application/json",
            responseSchema: {
              type: "OBJECT",
              properties: {
                reply: { type: "STRING" },
                language: { type: "STRING", enum: Object.keys(CHAT_LANGUAGES) },
              },
              required: ["reply", "language"],
            },
          },
        }),
      });
      data = await response.json();
      if (response.ok) break;
      console.error(`Gemini ${model} failed:`, response.status, data.error?.message || "");
    }
    if (!response?.ok) {
      return sendJson(res, 502, { error: "Unable to contact the language service" });
    }
    const content = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (typeof content !== "string" || !content.trim()) {
      return sendJson(res, 502, { error: "The language service returned no answer" });
    }
    let answer;
    try {
      answer = JSON.parse(content);
    } catch (error) {
      console.error("Gemini returned invalid structured output:", error);
      return sendJson(res, 502, { error: "The language service returned an invalid answer" });
    }
    if (
      !answer ||
      typeof answer !== "object" ||
      typeof answer.reply !== "string" ||
      !answer.reply.trim() ||
      !Object.hasOwn(CHAT_LANGUAGES, answer.language)
    ) {
      return sendJson(res, 502, { error: "The language service returned an invalid answer" });
    }
    return sendJson(res, 200, { reply: answer.reply, language: answer.language });
  } catch (error) {
    console.error("Chat handler failed:", error);
    return sendJson(res, 500, { error: "Server error. Please try again." });
  }
}

async function speech(req, res) {
  try {
    const { text, language = "en" } = await readJson(req);
    if (typeof text !== "string" || !text.trim() || text.length > 3000) {
      return sendJson(res, 400, { error: "Text missing or too long" });
    }
    if (!ELEVENLABS_LANGUAGES.has(language)) {
      return sendJson(res, 400, { error: "Speech is unavailable in this language" });
    }
    if (!process.env.ELEVENLABS_API_KEY) {
      return sendJson(res, 500, { error: "ELEVENLABS_API_KEY is not configured" });
    }
    const client = new ElevenLabsClient();
    const audio = await client.textToSpeech.convert("JBFqnCBsd6RMkjVDRZzb", {
      text: text.trim(),
      modelId: "eleven_flash_v2_5",
      outputFormat: "mp3_44100_128",
      voiceSettings: { stability: 0.4, similarityBoost: 0.75 },
    });
    const chunks = [];
    for await (const chunk of audio) chunks.push(Buffer.from(chunk));
    res.writeHead(200, {
      "Content-Type": "audio/mpeg",
      "Cache-Control": "no-store",
    });
    res.end(Buffer.concat(chunks));
  } catch (error) {
    console.error("ElevenLabs request failed:", error);
    return sendJson(res, 502, { error: "Unable to generate speech" });
  }
}

async function serveStatic(req, res) {
  const requested = req.url === "/" ? "/index.html" : req.url.split("?")[0];
  const filePath = path.resolve(publicDir, "." + requested);
  if (!filePath.startsWith(publicDir + path.sep)) {
    res.writeHead(403).end("Forbidden");
    return;
  }
  try {
    const body = await fs.readFile(filePath);
    const extension = path.extname(filePath);
    const types = {
      ".html": "text/html; charset=utf-8",
      ".gif": "image/gif",
      ".png": "image/png",
      ".svg": "image/svg+xml",
      ".webp": "image/webp",
      ".json": "application/json; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".js": "text/javascript; charset=utf-8",
    };
    const headers = {
      "Content-Type": types[extension] || "application/octet-stream",
    };
    if (extension === ".html") {
      headers["Content-Security-Policy"] =
        "frame-ancestors 'self' https://robodash.tech https://*.robodash.tech https://rd.beliwaththa.web.lk http://localhost:* http://127.0.0.1:*";
    }
    res.writeHead(200, headers);
    res.end(body);
  } catch {
    res.writeHead(404).end("Not found");
  }
}

const server = http.createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") {
    res.writeHead(204).end();
    return;
  }
  const urlPath = (req.url || "/").split("?")[0];
  if (req.method === "POST" && urlPath === "/api/chat") return chat(req, res);
  if (req.method === "POST" && urlPath === "/api/speech") return speech(req, res);
  if (req.method === "GET") return serveStatic(req, res);
  sendJson(res, 405, { error: "Method not allowed" });
});

server.listen(port, "0.0.0.0", () => {
  console.log(`RoboDash Chatbot is running at http://0.0.0.0:${port}`);
});
