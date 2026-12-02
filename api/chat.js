import fs from "node:fs/promises";
import path from "node:path";

const MODELS = ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash"];
const CHAT_LANGUAGES = { en: "English", si: "Sinhala", ta: "Tamil", hi: "Hindi", zu: "isiZulu" };

const EVENT_CONTEXT = `
Live Event Status (Updated Dec 2026):
- Event: IET RoboDash V1 — Inter-University Autonomous Line-Following Robot Competition
- Website: https://robodash.tech/
- Event Day: December 16, 2026 at SLTMobitel Nebula Institute of Technology (SLTMNIT), Negombo Road, Welisara, Sri Lanka
- Registration Status: Self-registration closed after Nov 30, 2026. Teams are managed by Admins and Front-Gate Registrars on event day.
- Prize Pool: LKR 90,000+ total cash prizes (Champion LKR 40,000, 1st Runner-Up LKR 30,000, 2nd Runner-Up LKR 20,000, plus Best Innovation Award).
- Event-Day Check-In & Refreshments: Each team has a QR Pass inside their Team Portal (/team/dashboard) used for Front-Gate Attendance Check-In by Registrars and Refreshment Gathering verification by Admins.
`;

function isHistoryMessage(value) {
  return (
    value &&
    (value.role === "user" || value.role === "model") &&
    Array.isArray(value.parts) &&
    value.parts.every((part) => part && typeof part.text === "string")
  );
}

export default async function handler(req, res) {
  const origin = req.headers.origin || "";
  const allowed = [
    "https://robodash.tech",
    "https://www.robodash.tech",
    "https://rd.beliwaththa.web.lk",
    "https://sithilmaneth.github.io",
  ];
  const allowOrigin =
    allowed.includes(origin) || /^http:\/\/localhost:\d+$/.test(origin)
      ? origin
      : "*";
  res.setHeader("Access-Control-Allow-Origin", allowOrigin);
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Use POST" });
  }

  const { message, history = [], language = "en" } = req.body || {};
  if (typeof message !== "string" || !message.trim() || message.length > 500) {
    return res.status(400).json({ error: "Message missing or too long" });
  }

  if (!Object.hasOwn(CHAT_LANGUAGES, language)) {
    return res.status(400).json({ error: "Unsupported language" });
  }

  if (!Array.isArray(history)) {
    return res.status(400).json({ error: "Invalid history" });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: "GEMINI_API_KEY is not configured" });
  }

  try {
    const rulebook = await fs.readFile(
      path.join(process.cwd(), "rulebook.txt"),
      "utf8",
    );
    const systemText = [
      rulebook,
      EVENT_CONTEXT,
      `The selected response language is ${CHAT_LANGUAGES[language]} (${language}).`,
      "If the latest user message is clearly written in another supported language, answer in that language; otherwise use the selected language.",
      "Be concise, helpful, and friendly. Use facts from the official rulebook and live event status. Preserve every number, score, limit, formula, penalty, and result accurately.",
      "Return a JSON object with exactly two fields: reply (the complete user-facing answer) and language (the code en, si, ta, hi, or zu matching the language used in reply).",
    ].join("\n\n");
    const contents = [
      ...history.filter(isHistoryMessage).slice(-6),
      { role: "user", parts: [{ text: message.trim() }] },
    ];
    let data;
    let response;
    for (const model of MODELS) {
      const url =
        `https://generativelanguage.googleapis.com/v1beta/models/${model}` +
        `:generateContent?key=${encodeURIComponent(apiKey)}`;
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
      console.error(`Gemini ${model} failed:`, response.status, data);
    }
    if (!response?.ok) {
      return res.status(502).json({ error: "Unable to contact the language service" });
    }

    const content = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (typeof content !== "string" || !content.trim()) {
      return res.status(502).json({ error: "The language service returned no answer" });
    }
    let answer;
    try {
      answer = JSON.parse(content);
    } catch (error) {
      console.error("Gemini returned invalid structured output:", error);
      return res.status(502).json({ error: "The language service returned an invalid answer" });
    }
    if (
      !answer ||
      typeof answer !== "object" ||
      typeof answer.reply !== "string" ||
      !answer.reply.trim() ||
      !Object.hasOwn(CHAT_LANGUAGES, answer.language)
    ) {
      return res.status(502).json({ error: "The language service returned an invalid answer" });
    }
    return res.status(200).json({ reply: answer.reply, language: answer.language });
  } catch (error) {
    console.error("Chat handler failed:", error);
    return res.status(500).json({ error: "Server error. Please try again." });
  }
}
