// Check each per-scene narration WAV against its script: one Gemini text-model request transcribes all
// segments; prints the first/last words heard vs expected. Key from Keychain (GEMINI_API_KEY), never printed.
import { execFileSync } from "node:child_process";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
const root = path.join(import.meta.dirname, "..", "..");
const MODEL = process.env.STT_MODEL ?? "gemini-3.5-flash-lite";
const KEY = execFileSync("security", ["find-generic-password", "-a", os.userInfo().username, "-s", "GEMINI_API_KEY", "-w"], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
const nar = JSON.parse(fs.readFileSync(path.join(root, "artifacts/audio/narration.json"), "utf8")).scenes;
const parts = [{ text: `You will receive ${nar.length} audio clips in order. Transcribe each one verbatim. Reply with only a JSON array of ${nar.length} strings.` }];
for (const s of nar) parts.push({ inline_data: { mime_type: "audio/wav", data: fs.readFileSync(path.join(root, `artifacts/audio/scenes/${s.id}.wav`)).toString("base64") } });
try {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, { method: "POST", headers: { "x-goog-api-key": KEY, "Content-Type": "application/json" }, body: JSON.stringify({ contents: [{ parts }], generationConfig: { responseMimeType: "application/json", temperature: 0 } }) });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const j = await res.json();
  const out = JSON.parse(j.candidates[0].content.parts.map((p) => p.text).join(""));
  const words = (t) => t.toLowerCase().replace(/[^a-z0-9' ]/g, " ").split(/\s+/).filter(Boolean);
  let bad = 0;
  nar.forEach((s, i) => {
    const e = words(s.text), h = words(out[i] ?? "");
    const ok = e.slice(0, 3).join(" ") === h.slice(0, 3).join(" ") && e.slice(-2).join(" ") === h.slice(-2).join(" ");
    if (!ok) bad++;
    console.log(`${ok ? "OK " : "CHECK"} ${s.id}: heard "${h.slice(0, 4).join(" ")} … ${h.slice(-3).join(" ")}" | expected "${e.slice(0, 4).join(" ")} … ${e.slice(-3).join(" ")}"`);
  });
  fs.writeFileSync(path.join(root, "artifacts/audio/transcript.json"), JSON.stringify({ model: MODEL, at: new Date().toISOString(), transcripts: out }, null, 1));
  process.exitCode = bad ? 2 : 0;
} catch (e) { console.error(String(e.message).replaceAll(KEY, "[redacted]")); process.exitCode = 1; }
