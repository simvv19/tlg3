import React, { useEffect, useMemo, useState } from "react";

function qs(key, dflt = null) {
  try { return new URLSearchParams(window.location.search).get(key) ?? dflt; } catch { return dflt; }
}
const MOCK = qs("mock") === "1";      // use mock backend if ?mock=1
const RUN_TESTS = qs("test") === "1"; // run UI tests if ?test=1
// Default: same-origin API under /api. Override with ?api=https://your-api
const API_BASE = qs("api", "");       // "" => fetch('/api/...')

async function apiFetch(path, opts = {}) {
  if (MOCK) return mockFetch(path, opts);
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    ...opts,
  });
  let data = null;
  try { data = await res.json(); } catch {}
  if (!res.ok) throw Object.assign(new Error(data?.error || res.statusText), { data, status: res.status });
  return data ?? {};
}

// ---- Mock backend (for preview/testing only) ----
let MOCK_DB = { sessions: new Map() };
const delay = ms => new Promise(r => setTimeout(r, ms));
const rid = () => Math.random().toString(36).slice(2);

async function mockFetch(path, opts = {}) {
  const body = opts.body ? JSON.parse(opts.body) : {};
  await delay(50);

  if (path === "/api/telegram/sendCode") {
    if (!body.userId || !body.phone) return mockErr(400, "userId et phone requis");
    const phoneCodeHash = `hash_${rid()}`;
    const needs2FA = body.phone.endsWith("99");
    MOCK_DB.sessions.set(body.userId, { phone: body.phone, phoneCodeHash, loggedIn: false, needs2FA });
    return { phoneCodeHash };
  }

  if (path === "/api/telegram/signIn") {
    const row = MOCK_DB.sessions.get(body.userId);
    if (!row) return mockErr(401, "Code non demandé");
    if (row.phone !== body.phone) return mockErr(401, "Téléphone non reconnu");
    if (row.phoneCodeHash !== body.phoneCodeHash) return mockErr(401, "phoneCodeHash invalide");
    if (row.needs2FA || body.code === "22222") return mockErr(401, { twoFactorRequired: true });
    if (body.code !== "12345") return mockErr(401, "Code incorrect");
    row.loggedIn = true; return { ok: true };
  }

  if (path === "/api/telegram/twoFactor") {
    const row = MOCK_DB.sessions.get(body.userId);
    if (!row) return mockErr(401, "Non connecté");
    if (!row.needs2FA) return mockErr(400, "2FA non requis");
    if (body.password !== "pass") return mockErr(401, "Mot de passe 2FA incorrect");
    row.loggedIn = true; row.needs2FA = false; return { ok: true };
  }

  if (path === "/api/telegram/me") {
    const params = new URLSearchParams((opts.queryString) || "");
    const userId = params.get("userId") || body.userId;
    const row = userId && MOCK_DB.sessions.get(userId);
    if (!row?.loggedIn) return mockErr(401, "Non connecté");
    return { id: "42", username: "demo_user", firstName: "Demo" };
  }

  if (path === "/api/telegram/logout") {
    if (body?.userId) MOCK_DB.sessions.delete(body.userId);
    return { ok: true };
  }

  return mockErr(404, `Not found: ${path}`);
}

function mockErr(status, payload) {
  const e = new Error(typeof payload === "string" ? payload : "Error");
  e.status = status;
  e.data = typeof payload === "string" ? { error: payload } : payload;
  throw e;
}

function Field({ label, children }) {
  return (
    <label style={{ display: "grid", gap: 6 }}>
      <span style={{ fontSize: 12, color: "#666" }}>{label}</span>
      {children}
    </label>
  );
}

function Button(props) {
  const { children, style, ...rest } = props;
  return (
    <button
      {...rest}
      style={{
        padding: "10px 14px",
        borderRadius: 12,
        border: "1px solid #111",
        background: "#111",
        color: "white",
        fontWeight: 700,
        opacity: rest.disabled ? 0.6 : 1,
        cursor: rest.disabled ? "not-allowed" : "pointer",
        ...style,
      }}
    >{children}</button>
  );
}

function OutlineButton(props) {
  const { children, style, ...rest } = props;
  return (
    <button
      {...rest}
      style={{
        padding: "10px 14px",
        borderRadius: 12,
        border: "1px solid #ccc",
        background: "white",
        color: "#111",
        fontWeight: 600,
        opacity: rest.disabled ? 0.6 : 1,
        cursor: rest.disabled ? "not-allowed" : "pointer",
        ...style,
      }}
    >{children}</button>
  );
}

function Modal({ children, onClose }) {
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.4)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ background: "white", borderRadius: 16, width: "100%", maxWidth: 460, padding: 20 }}>
        {children}
        <div style={{ marginTop: 10, display: "flex", justifyContent: "center" }}>
          <OutlineButton onClick={onClose}>Fermer</OutlineButton>
        </div>
      </div>
    </div>
  );
}

function AuthModal({ userId, onClose, onSuccess }) {
  const [step, setStep] = useState("phone"); // phone | code | twofa
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [phoneCodeHash, setPhoneCodeHash] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  async function sendCode() {
    setLoading(true); setErr("");
    try {
      const r = await apiFetch("/api/telegram/sendCode", { method: "POST", body: JSON.stringify({ userId, phone }) });
      setPhoneCodeHash(r.phoneCodeHash);
      setStep("code");
    } catch (e) { setErr(e?.data?.error || e.message); }
    finally { setLoading(false); }
  }

  async function signIn() {
    setLoading(true); setErr("");
    try {
      const r = await apiFetch("/api/telegram/signIn", { method: "POST", body: JSON.stringify({ userId, phone, code, phoneCodeHash }) });
      if (r.ok) { onSuccess?.(); onClose?.(); }
    } catch (e) {
      if (e?.data?.twoFactorRequired) setStep("twofa");
      else setErr(e?.data?.error || e.message);
    } finally { setLoading(false); }
  }

  async function submit2FA() {
    setLoading(true); setErr("");
    try {
      const r = await apiFetch("/api/telegram/twoFactor", { method: "POST", body: JSON.stringify({ userId, password }) });
      if (r.ok) { onSuccess?.(); onClose?.(); }
    } catch (e) { setErr(e?.data?.error || e.message); }
    finally { setLoading(false); }
  }

  return (
    <Modal onClose={onClose}>
      <h2 style={{ fontSize: 20, fontWeight: 800, marginBottom: 8 }}>Connexion Telegram</h2>

      {step === "phone" && (
        <div style={{ display: "grid", gap: 10 }}>
          <Field label="Téléphone (format international)">
            <input value={phone} onChange={e => setPhone(e.target.value)} placeholder="+33 6 12 34 56 78" style={{ padding: 10, border: "1px solid #ccc", borderRadius: 10 }} />
          </Field>
          <Button disabled={loading || !phone} onClick={sendCode}>{loading ? "Envoi..." : "Envoyer le code"}</Button>
        </div>
      )}

      {step === "code" && (
        <div style={{ display: "grid", gap: 10 }}>
          <Field label="Code reçu par Telegram">
            <input value={code} onChange={e => setCode(e.target.value)} placeholder="12345" style={{ padding: 10, border: "1px solid #ccc", borderRadius: 10 }} />
          </Field>
          <Button disabled={loading || !code} onClick={signIn}>{loading ? "Connexion..." : "Se connecter"}</Button>
        </div>
      )}

      {step === "twofa" && (
        <div style={{ display: "grid", gap: 10 }}>
          <Field label="Mot de passe 2FA">
            <input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="•••••••" style={{ padding: 10, border: "1px solid #ccc", borderRadius: 10 }} />
          </Field>
          <Button disabled={loading || !password} onClick={submit2FA}>{loading ? "Vérification..." : "Valider 2FA"}</Button>
        </div>
      )}

      {err && <p style={{ color: "#b00", fontSize: 12, marginTop: 8 }}>{String(err)}</p>}
    </Modal>
  );
}

function TestRunner({ userId }) {
  const [results, setResults] = useState([]);
  function log(name, ok, info = "") { setResults(prev => [...prev, { name, ok, info }]); }
  useEffect(() => {
    const RUN = RUN_TESTS;
    if (!RUN) return;
    (async () => {
      try {
        // reset mock
        MOCK_DB = { sessions: new Map() };
        // 1) /me before login → Non connecté
        try { await mockFetch("/api/telegram/me", { method: "GET", body: JSON.stringify({ userId }) }); log("/me before login", false, "should be 401"); }
        catch (e) { log("/me before login", e.status === 401); }
        // 2) sendCode ok
        let data = await mockFetch("/api/telegram/sendCode", { method: "POST", body: JSON.stringify({ userId, phone: "+33600000000" }) });
        log("sendCode returns hash", typeof data.phoneCodeHash === "string" && data.phoneCodeHash.startsWith("hash_"));
        const phoneCodeHash = data.phoneCodeHash;
        // 3) wrong code
        try { await mockFetch("/api/telegram/signIn", { method: "POST", body: JSON.stringify({ userId, phone: "+33600000000", code: "00000", phoneCodeHash }) }); log("signIn wrong code", false); }
        catch (e) { log("signIn wrong code", e.status === 401 && /Code incorrect/.test(e?.data?.error || "")); }
        // 4) correct code
        data = await mockFetch("/api/telegram/signIn", { method: "POST", body: JSON.stringify({ userId, phone: "+33600000000", code: "12345", phoneCodeHash }) });
        log("signIn success", !!data.ok);
        // 5) /me after login
        data = await mockFetch("/api/telegram/me", { method: "GET", body: JSON.stringify({ userId }) });
        log("/me after login", data?.username === "demo_user");
        // 6) logout
        data = await mockFetch("/api/telegram/logout", { method: "POST", body: JSON.stringify({ userId }) });
        log("logout", !!data.ok);
        // 7) 2FA flow
        data = await mockFetch("/api/telegram/sendCode", { method: "POST", body: JSON.stringify({ userId, phone: "+33600000099" }) });
        const h2 = data.phoneCodeHash;
        try { await mockFetch("/api/telegram/signIn", { method: "POST", body: JSON.stringify({ userId, phone: "+33600000099", code: "22222", phoneCodeHash: h2 }) }); log("2FA required", false); }
        catch (e) { log("2FA required", e?.data?.twoFactorRequired === true); }
        try { await mockFetch("/api/telegram/twoFactor", { method: "POST", body: JSON.stringify({ userId, password: "WRONG" }) }); log("2FA wrong password", false); }
        catch (e) { log("2FA wrong password", e.status === 401); }
        data = await mockFetch("/api/telegram/twoFactor", { method: "POST", body: JSON.stringify({ userId, password: "pass" }) });
        log("2FA success", !!data.ok);
      } catch (e) {
        log("Unexpected test error", false, String(e?.message || e));
      }
    })();
  }, [userId]);

  if (!RUN_TESTS) return null;
  return (
    <div style={{ marginTop: 16, padding: 12, border: "1px solid #eee", borderRadius: 12 }}>
      <div style={{ fontWeight: 800, marginBottom: 8 }}>Tests (mock)</div>
      <ul style={{ display: "grid", gap: 6 }}>
        {results.map((r, i) => (
          <li key={i} style={{ color: r.ok ? "#0a0" : "#a00" }}>
            {r.ok ? "✓" : "✗"} {r.name} {r.info ? `— ${r.info}` : ""}
          </li>
        ))}
      </ul>
      <div style={{ marginTop: 6, fontSize: 12, color: "#666" }}>Tip: open with <code>?mock=1&test=1</code> to run these.</div>
    </div>
  );
}

export default function TelegramAuthPreview() {
  const [show, setShow] = useState(false);
  const [me, setMe] = useState(null);
  const [error, setError] = useState("");
  const userId = useMemo(() => qs("user", "demo-user-1"), []);

  async function refreshMe() {
    if (MOCK) {
      try { await mockFetch("/api/telegram/me", { method: "GET", body: JSON.stringify({ userId }) }); setMe({ id: "42", username: "demo_user", firstName: "Demo" }); }
      catch { setMe(null); setError("Non connecté"); }
      return;
    }
    setError("");
    try {
      const data = await apiFetch(`/api/telegram/me?userId=${encodeURIComponent(userId)}`, { method: "GET", queryString: `userId=${encodeURIComponent(userId)}` });
      setMe(data);
    } catch (e) { setMe(null); setError(e?.data?.error || e.message); }
  }

  async function doLogout() {
    setError("");
    try {
      await apiFetch("/api/telegram/logout", { method: "POST", body: JSON.stringify({ userId }) });
      setMe(null);
    } catch (e) { setError(e?.data?.error || e.message); }
  }

  useEffect(() => { if (!MOCK) refreshMe(); }, []);

  return (
    <div style={{ fontFamily: "Inter, system-ui, sans-serif", padding: 20, display: "grid", gap: 12 }}>
      <h1 style={{ fontSize: 24, fontWeight: 900 }}>Telegram Auth (Phone + Code + 2FA)</h1>
      <div style={{ fontSize: 12, color: "#666" }}>API_BASE: <code>{API_BASE || "(same-origin /api)"}</code> · MOCK: <code>{String(MOCK)}</code> · TESTS: <code>{String(RUN_TESTS)}</code></div>

      <div style={{ display: "flex", gap: 8 }}>
        <Button onClick={() => setShow(true)}>Ouvrir le popup d'auth</Button>
        <OutlineButton onClick={refreshMe}>/me</OutlineButton>
        <OutlineButton onClick={doLogout}>Logout</OutlineButton>
      </div>

      {error && <div style={{ color: "#b00" }}>{error}</div>}

      <div style={{ padding: 12, border: "1px solid #eee", borderRadius: 12 }}>
        <div style={{ fontWeight: 700, marginBottom: 6 }}>État</div>
        {me ? <pre style={{ margin: 0 }}>{JSON.stringify(me, null, 2)}</pre> : <div>Pas connecté</div>}
      </div>

      {show && (
        <AuthModal
          userId={userId}
          onClose={() => setShow(false)}
          onSuccess={() => { setShow(false); refreshMe(); }}
        />
      )}

      <TestRunner userId={userId} />

      <div style={{ fontSize: 12, color: "#666" }}>Astuce: pour tester sans backend, lance avec <code>?mock=1&test=1</code>. En production sur Render, inutile de mettre <code>?api=</code>, c'est le même domaine.</div>
    </div>
  );
}
