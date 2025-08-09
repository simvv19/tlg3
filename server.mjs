import "dotenv/config";
import express from "express";
import cors from "cors";
import bodyParser from "body-parser";
import sqlite3 from "sqlite3";
import { open } from "sqlite";
import path from "path";
import { fileURLToPath } from "url";
import { TelegramClient } from "telegram";
import { Api } from "telegram/tl";
import { StringSession } from "telegram/sessions";

// ---- Env & paths ----
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = process.env.PORT || 3001;

// Database file (Render's disk is ephemeral unless you add a persistent disk)
const DB_PATH = process.env.DB_PATH || path.join(__dirname, "sessions.db");

const apiId = Number(process.env.TG_API_ID);
const apiHash = process.env.TG_API_HASH;
if (!apiId || !apiHash) {
  console.error("Missing TG_API_ID or TG_API_HASH. Set them in the environment.");
  process.exit(1);
}

const app = express();
app.use(cors());
app.use(bodyParser.json());

// Open SQLite
const db = await open({ filename: DB_PATH, driver: sqlite3.Database });
await db.exec(`CREATE TABLE IF NOT EXISTS user_sessions (user_id TEXT PRIMARY KEY, session TEXT NOT NULL)`);

async function makeClient(sessionString = "") {
  const session = new StringSession(sessionString);
  const client = new TelegramClient(session, apiId, apiHash, { connectionRetries: 5 });
  await client.connect();
  return client;
}

// -------- API --------
app.post("/api/telegram/sendCode", async (req, res) => {
  const { userId, phone } = req.body;
  if (!userId || !phone) return res.status(400).json({ error: "userId et phone requis" });
  try {
    const client = await makeClient("");
    const result = await client.invoke(
      new Api.auth.SendCode({ phoneNumber: phone, apiId, apiHash, settings: new Api.CodeSettings({}) })
    );
    res.json({ phoneCodeHash: result.phoneCodeHash });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post("/api/telegram/signIn", async (req, res) => {
  const { userId, phone, code, phoneCodeHash } = req.body;
  if (!userId || !phone || !code || !phoneCodeHash) return res.status(400).json({ error: "Paramètres manquants" });
  try {
    const client = await makeClient("");
    try {
      await client.invoke(new Api.auth.SignIn({ phoneNumber: phone, phoneCodeHash, phoneCode: code }));
      const sessionString = client.session.save();
      await db.run("INSERT OR REPLACE INTO user_sessions(user_id, session) VALUES (?, ?)", userId, sessionString);
      return res.json({ ok: true });
    } catch (err) {
      if (String(err).includes("SESSION_PASSWORD_NEEDED")) return res.status(401).json({ twoFactorRequired: true });
      throw err;
    }
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post("/api/telegram/twoFactor", async (req, res) => {
  const { userId, password } = req.body;
  if (!userId || !password) return res.status(400).json({ error: "Paramètres manquants" });
  try {
    const row = await db.get("SELECT session FROM user_sessions WHERE user_id = ?", userId);
    const client = await makeClient(row?.session || "");
    await client.checkPassword(password);
    const sessionString = client.session.save();
    await db.run("INSERT OR REPLACE INTO user_sessions(user_id, session) VALUES (?, ?)", userId, sessionString);
    res.json({ ok: true });
  } catch (e) { res.status(401).json({ error: "Mot de passe 2FA incorrect", details: e.message }); }
});

app.get("/api/telegram/me", async (req, res) => {
  const { userId } = req.query;
  if (!userId) return res.status(400).json({ error: "userId requis" });
  try {
    const row = await db.get("SELECT session FROM user_sessions WHERE user_id = ?", userId);
    if (!row) return res.status(401).json({ error: "Non connecté" });
    const client = await makeClient(row.session);
    const me = await client.getMe();
    res.json({ id: me.id?.toString(), username: me.username, firstName: me.firstName });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post("/api/telegram/logout", async (req, res) => {
  const { userId } = req.body;
  if (!userId) return res.status(400).json({ error: "userId requis" });
  await db.run("DELETE FROM user_sessions WHERE user_id = ?", userId);
  res.json({ ok: true });
});

// Healthcheck
app.get("/healthz", (req, res) => res.json({ ok: true }));

// -------- Static frontend (Vite build) --------
const distPath = path.join(__dirname, "client", "dist");
app.use(express.static(distPath));
app.get("*", (req, res) => {
  res.sendFile(path.join(distPath, "index.html"));
});

app.listen(PORT, () => {
  console.log(`Server running on :${PORT}`);
});
