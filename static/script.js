"use strict";

/* Same origin: FastAPI serves this page, so relative URLs just work. */
const API = "";
const TIMEOUT_MS = 45000;   // generous: first request on Render free tier can be a cold start

const EMOTIONS = {
  sadness:  { emoji: "😢", color: "#5b8def", alt: "#7aa7ff" },
  joy:      { emoji: "😄", color: "#f5b83d", alt: "#ff8f5a" },
  love:     { emoji: "❤️", color: "#ef5da8", alt: "#ff8a9b" },
  anger:    { emoji: "😠", color: "#ef4d4d", alt: "#ff8a4d" },
  fear:     { emoji: "😨", color: "#9b6bf2", alt: "#6b7bff" },
  surprise: { emoji: "😲", color: "#2fd0c0", alt: "#58a6ff" },
};
const EXAMPLES = [
  ["🎉", "I just got the job I've been dreaming about for years!"],
  ["🌧️", "Nothing feels the same since she left."],
  ["💞", "I'm so grateful to have you in my life."],
  ["🔥", "I can't believe they lied to me again."],
  ["👀", "Wait, you actually remembered my birthday?"],
];

const $ = (id) => document.getElementById(id);
const text = $("text"), go = $("go"), formError = $("formError");
const history = [];
let lastText = "";

/* ---------- setup ---------- */
$("chips").innerHTML = EXAMPLES.map(([e, t], i) => `<button type="button" class="chip" data-i="${i}">${e} Example ${i + 1}</button>`).join("");
$("chips").addEventListener("click", (e) => {
  const b = e.target.closest(".chip"); if (!b) return;
  text.value = EXAMPLES[b.dataset.i][1]; sync(); text.focus();
});
function sync() { $("count").textContent = text.value.length; go.disabled = !text.value.trim(); }
text.addEventListener("input", () => { sync(); formError.hidden = true; });
text.addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") submit(); });
go.addEventListener("click", submit);
$("retry").addEventListener("click", () => submit());
document.querySelectorAll(".card").forEach(c => c.addEventListener("pointermove", (e) => {
  const r = c.getBoundingClientRect();
  c.style.setProperty("--mx", (e.clientX - r.left) + "px"); c.style.setProperty("--my", (e.clientY - r.top) + "px");
}));

/* ---------- model health badge ---------- */
(async function health() {
  const el = $("status"), label = el.querySelector("em");
  try {
    const r = await fetch(`${API}/health`);
    const d = await r.json();
    el.classList.toggle("ok", !!d.model_loaded); el.classList.toggle("bad", !d.model_loaded);
    label.textContent = d.model_loaded ? "Model ready" : "Model still loading";
  } catch { el.classList.add("bad"); label.textContent = "Server unreachable"; }
})();

/* ---------- UI states ---------- */
function show(which) {
  $("result").hidden = which === null;
  $("skeleton").hidden = which !== "skeleton";
  $("errorBox").hidden = which !== "error";
  $("output").hidden = which !== "output";
}
function setTheme(emotion) {
  const t = EMOTIONS[emotion]; const root = document.documentElement.style;
  root.setProperty("--accent", t ? t.color : "#8b9bff"); root.setProperty("--accent2", t ? t.alt : "#c58bff");
  document.body.classList.toggle("has-result", !!t);
}
function showError(title, msg) { $("errTitle").textContent = title; $("errMsg").textContent = msg; show("error"); }

/* ---------- submit ---------- */
async function submit() {
  const value = text.value.trim();
  if (!value || go.classList.contains("busy")) return;
  lastText = value; formError.hidden = true;
  go.classList.add("busy"); go.disabled = true; go.querySelector(".lbl").textContent = "Analysing…";
  show("skeleton"); $("result").scrollIntoView({ behavior: "smooth", block: "nearest" });

  const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${API}/predict`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: value }), signal: ctrl.signal,
    });
    const data = await res.json().catch(() => null);

    if (res.status === 422) {
      const first = Array.isArray(data?.detail) ? data.detail[0]?.msg : null;
      show(null); formError.textContent = first ? `Please check your text: ${first}` : "That input was rejected. Please check it and try again."; formError.hidden = false; return;
    }
    if (res.status === 503) { showError("Model is warming up", data?.detail || "The model isn't loaded yet. Give it a few seconds and try again."); return; }
    if (!res.ok) { showError("The server hit a problem", typeof data?.detail === "string" ? data.detail : `Unexpected response (status ${res.status}).`); return; }
    if (!data?.predicted_emotion || !data.all_probabilites) { showError("Unexpected response", "The server didn't return an emotion prediction."); return; }

    render(data); remember(data);
  } catch (err) {
    err.name === "AbortError"
      ? showError("That took too long", "The server didn't answer in time. If it was asleep, it may be waking up, so try again.")
      : showError("Can't reach the server", "Check your connection and that the API is running, then try again.");
  } finally {
    clearTimeout(timer); go.classList.remove("busy"); go.querySelector(".lbl").textContent = "Detect emotion"; sync();
  }
}

/* ---------- render result ---------- */
function render(d) {
  const e = d.predicted_emotion, meta = EMOTIONS[e] || { emoji: "🤔", color: "#8b9bff" };
  setTheme(e); show("output");
  $("emoji").textContent = meta.emoji;
  $("emoji").style.animation = "none"; void $("emoji").offsetWidth; $("emoji").style.animation = "";
  $("emotion").textContent = e; $("quote").textContent = `“${d.text}”`;

  const pct = d.confidence * 100, circ = 2 * Math.PI * 42, bar = $("ringBar");
  bar.style.strokeDashoffset = circ;
  requestAnimationFrame(() => requestAnimationFrame(() => (bar.style.strokeDashoffset = circ * (1 - d.confidence))));
  countUp($("conf"), pct);

  const rows = Object.entries(d.all_probabilites).sort((a, b) => b[1] - a[1]);
  const ul = $("bars"); ul.innerHTML = "";
  rows.forEach(([name, p], i) => {
    const c = (EMOTIONS[name] || {}).color || "#8b9bff";
    const li = document.createElement("li");
    li.className = i === 0 ? "top1" : ""; li.style.setProperty("--i", i); li.style.setProperty("--c", c);
    li.innerHTML = `<span class="name">${(EMOTIONS[name] || {}).emoji || ""} ${name}</span><span class="track"><span class="fill"></span></span><span class="pct">${(p * 100).toFixed(1)}%</span>`;
    ul.appendChild(li);
    requestAnimationFrame(() => requestAnimationFrame(() => (li.querySelector(".fill").style.width = Math.max(p * 100, 1) + "%")));
  });
}
function countUp(el, to) {
  const t0 = performance.now(), dur = 1100;
  (function tick(now) {
    const k = Math.min((now - t0) / dur, 1);
    el.textContent = (to * (1 - Math.pow(1 - k, 3))).toFixed(1);
    if (k < 1) requestAnimationFrame(tick);
  })(t0);
}

/* ---------- history ---------- */
function remember(d) {
  history.unshift(d); if (history.length > 5) history.pop();
  $("historyWrap").hidden = false;
  const box = $("history"); box.innerHTML = "";
  history.forEach((h, i) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "hist";
    const s1 = document.createElement("span"), s2 = document.createElement("span");
    s1.textContent = (EMOTIONS[h.predicted_emotion] || {}).emoji || "🤔"; s2.textContent = h.text;   // textContent: no HTML injection
    b.append(s1, s2);
    b.addEventListener("click", () => { text.value = h.text; sync(); render(h); $("result").scrollIntoView({ behavior: "smooth", block: "nearest" }); });
    box.appendChild(b);
  });
}
sync();
