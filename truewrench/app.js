// TrueWrench v1 — proof of DIY car work.
// Photos come ONLY from the in-app camera (no gallery, no uploads).
// Every photo is stamped with date/time (and GPS if allowed) and fingerprinted (SHA-256).
// Everything is saved on this phone (IndexedDB) and works offline.

const KINDS = {
  odo_start: { name: "Starting odometer", need: true },
  before:    { name: "Before photos",     need: true },
  during:    { name: "During photos",     need: false },
  receipt:   { name: "Parts receipts",    need: true },
  after:     { name: "After photos",      need: true },
  odo_end:   { name: "Ending odometer",   need: true },
};
const ORDER = ["odo_start", "before", "during", "receipt", "after", "odo_end"];
const DAY = 86400000;

// ---------------- storage (IndexedDB) ----------------
const DB = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open("truewrench", 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        d.createObjectStore("jobs", { keyPath: "id" });
        const p = d.createObjectStore("photos", { keyPath: "id" });
        p.createIndex("jobId", "jobId");
      };
      r.onsuccess = () => { DB.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  tx(store, mode, fn) {
    return new Promise((res, rej) => {
      const t = DB.db.transaction(store, mode);
      const s = t.objectStore(store);
      const out = fn(s);
      t.oncomplete = () => res(out instanceof IDBRequest ? out.result : out);
      t.onerror = () => rej(t.error);
    });
  },
  put(store, v) { return DB.tx(store, "readwrite", s => s.put(v)); },
  get(store, id) { return DB.tx(store, "readonly", s => s.get(id)); },
  del(store, id) { return DB.tx(store, "readwrite", s => s.delete(id)); },
  all(store) { return DB.tx(store, "readonly", s => s.getAll()); },
  photosFor(jobId) { return DB.tx("photos", "readonly", s => s.index("jobId").getAll(jobId)); },
};

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const fmt = t => new Date(t).toLocaleString([], { month: "numeric", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
const fmtDate = t => new Date(t).toLocaleDateString([], { month: "numeric", day: "numeric", year: "numeric" });
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const miles = n => (n == null || n === "") ? "—" : Number(n).toLocaleString() + " mi";
const $ = id => document.getElementById(id);

// ---------------- black-and-gold pop-up ----------------
function pop({ title, text, input, buttons }) {
  return new Promise(res => {
    const box = $("popBox");
    box.innerHTML =
      (title ? `<h3>${esc(title)}</h3>` : "") +
      (text ? `<p>${text}</p>` : "") +
      (input ? `<input id="popIn" type="${input.type || "text"}" inputmode="${input.mode || "text"}" placeholder="${esc(input.placeholder || "")}" value="${esc(input.value || "")}" style="margin-top:10px">` : "") +
      (buttons || [{ text: "OK", cls: "gold", value: true }]).map((b, i) => `<button class="btn ${b.cls || "gold"}" data-i="${i}">${esc(b.text)}</button>`).join("");
    $("pop").style.display = "flex";
    const inp = $("popIn");
    if (inp) setTimeout(() => inp.focus(), 50);
    box.querySelectorAll("button").forEach(btn => btn.onclick = () => {
      const b = (buttons || [{ value: true }])[btn.dataset.i];
      $("pop").style.display = "none";
      res({ value: b.value, input: inp ? inp.value.trim() : null });
    });
  });
}

// ---------------- camera (in-app only) ----------------
const Cam = {
  stream: null, geo: null,
  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false,
    });
    $("video").srcObject = this.stream;
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        p => { Cam.geo = { lat: +p.coords.latitude.toFixed(5), lng: +p.coords.longitude.toFixed(5) }; },
        () => {}, { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 });
    }
  },
  stop() {
    if (this.stream) this.stream.getTracks().forEach(t => t.stop());
    this.stream = null; $("video").srcObject = null;
  },
  async snap(job, kind) {
    const v = $("video"), c = $("canvas");
    const W = Math.min(v.videoWidth || 1280, 1600);
    const H = Math.round(W * (v.videoHeight || 720) / (v.videoWidth || 1280));
    const strip = Math.round(H * 0.11);
    c.width = W; c.height = H + strip;
    const g = c.getContext("2d");
    g.drawImage(v, 0, 0, W, H);
    const now = Date.now();
    g.fillStyle = "#000"; g.fillRect(0, H, W, strip);
    g.fillStyle = "#d4af37"; g.fillRect(0, H, W, Math.max(2, strip * 0.04));
    const f1 = Math.round(strip * 0.34), f2 = Math.round(strip * 0.26);
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillStyle = "#f3d77a"; g.font = `bold ${f1}px Arial`;
    g.fillText(`TRUEWRENCH · ${KINDS[kind].name.toUpperCase()} · ${fmt(now)}`, W / 2, H + strip * 0.36, W * 0.96);
    g.fillStyle = "#cccccc"; g.font = `${f2}px Arial`;
    const gps = this.geo ? `GPS ${this.geo.lat}, ${this.geo.lng}` : "GPS off";
    g.fillText(`${job.title} · ${job.vehicle || ""} · ${gps}`, W / 2, H + strip * 0.74, W * 0.96);
    const blob = await new Promise(r => c.toBlob(r, "image/jpeg", 0.85));
    const buf = await blob.arrayBuffer();
    let hash = "";
    if (crypto.subtle) {
      const h = await crypto.subtle.digest("SHA-256", buf);
      hash = [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, "0")).join("");
    }
    const photo = { id: uid(), jobId: job.id, kind, takenAt: now, geo: this.geo, hash, blob };
    await DB.put("photos", photo);
    const fl = $("flash"); fl.style.opacity = ".8"; setTimeout(() => fl.style.opacity = "0", 120);
    if (navigator.vibrate) navigator.vibrate(40);
    return photo;
  },
  // Opens the camera; resolves with how many photos were taken.
  shoot(job, kind, { min = 1, max = 99 } = {}) {
    return new Promise(async res => {
      try { await this.start(); }
      catch (e) {
        await pop({ title: "Camera blocked", text: "TrueWrench needs the camera. Tap the lock icon by the web address, turn Camera on, then try again." });
        return res(0);
      }
      let taken = 0;
      const lbl = $("camLbl"), cnt = $("camCount"), done = $("camDone");
      lbl.textContent = KINDS[kind].name;
      const upd = () => {
        cnt.textContent = taken ? `${taken} taken` : (min > 0 ? `Take at least ${min}` : "Optional");
        done.style.opacity = taken >= min ? "1" : ".4";
      };
      upd();
      $("cam").style.display = "flex";
      const close = () => {
        $("cam").style.display = "none"; this.stop();
        $("shutter").onclick = $("camDone").onclick = $("camCancel").onclick = null;
        res(taken);
      };
      let busy = false;
      $("shutter").onclick = async () => {
        if (busy) return; busy = true;
        try { await this.snap(job, kind); taken++; upd(); if (taken >= max) close(); }
        finally { busy = false; }
      };
      done.onclick = () => { if (taken >= min) close(); };
      $("camCancel").onclick = close;
    });
  },
};

// ---------------- helpers ----------------
function vehicle() { try { return JSON.parse(localStorage.getItem("tw_vehicle") || "null"); } catch (e) { return null; } }

function status(job, photos) {
  const n = k => photos.filter(p => p.kind === k).length;
  const missing = ORDER.filter(k => KINDS[k].need && !n(k));
  const total = ORDER.filter(k => KINDS[k].need).length;
  const days = Math.floor(((job.closedAt || Date.now()) - job.startedAt) / DAY) + 1;
  let pill;
  if (!job.closedAt) pill = `<span class="pill p-open">OPEN · day ${days}${days > 7 ? " (over a week)" : " of 7"}</span>`;
  else if (missing.length) pill = `<span class="pill p-inc">INCOMPLETE RECORD</span>`;
  else if (n("during")) pill = `<span class="pill p-gold">GOLD RECORD</span>`;
  else pill = `<span class="pill p-solid">SOLID RECORD</span>`;
  return { missing, total, days, pill, n };
}

async function askMiles(title, min) {
  while (true) {
    const r = await pop({
      title, text: "Type the miles exactly as they show on the odometer photo.",
      input: { type: "number", mode: "numeric", placeholder: "Miles" },
      buttons: [{ text: "Save miles", cls: "gold", value: true }],
    });
    const v = parseInt(r.input, 10);
    if (isNaN(v) || v < 0) { await pop({ title: "Miles needed", text: "Please type the odometer miles." }); continue; }
    if (min != null && v < min) {
      const ok = await pop({ title: "Check the miles", text: `That's lower than the starting ${miles(min)}. Is it right?`,
        buttons: [{ text: "Fix it", cls: "gold", value: false }, { text: "Yes, keep it", cls: "ghost", value: true }] });
      if (!ok.value) continue;
    }
    return v;
  }
}

// ---------------- screens ----------------
let deferredInstall = null;
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); deferredInstall = e; if (App.screen === "home") App.home(); });

const App = {
  screen: "home", urls: [],
  clearUrls() { this.urls.forEach(u => URL.revokeObjectURL(u)); this.urls = []; },
  url(blob) { const u = URL.createObjectURL(blob); this.urls.push(u); return u; },

  async home() {
    this.screen = "home"; this.clearUrls();
    $("back").style.display = "none";
    const v = vehicle();
    const jobs = (await DB.all("jobs")).sort((a, b) => b.startedAt - a.startedAt);
    let h = "";
    if (deferredInstall) h += `<button class="btn gold" onclick="App.install()">Install TrueWrench on this phone</button>`;
    h += `<div class="card"><h2>My vehicle</h2>`;
    if (v) h += `<div style="font-size:18px;font-weight:bold">${esc(v.name)}</div>${v.vin ? `<div class="note">VIN ${esc(v.vin)}</div>` : ""}
      <button class="btn ghost" onclick="App.editVehicle()">Change vehicle</button>`;
    else h += `<p class="note">Add your vehicle first.</p><button class="btn gold" onclick="App.editVehicle()">Add vehicle</button>`;
    h += `</div>`;
    if (v) h += `<button class="btn gold" onclick="App.newJob()">+ Start a new job</button>`;
    if (!jobs.length) h += `<p class="note" style="margin-top:20px">No jobs yet. Start one before you pick up a wrench.</p>`;
    for (const j of jobs) {
      const s = status(j, await DB.photosFor(j.id));
      h += `<div class="card job" onclick="App.job('${j.id}')">
        <div class="t">${esc(j.title)}</div>
        <div class="m">${esc(j.vehicle)} · started ${fmtDate(j.startedAt)}${j.closedAt ? " · finished " + fmtDate(j.closedAt) : ""}</div>
        <div class="m">${miles(j.startMiles)}${j.endMiles != null ? " → " + miles(j.endMiles) : ""}</div>
        ${s.pill}</div>`;
    }
    $("main").innerHTML = h;
    scrollTo(0, 0);
  },

  async install() { if (!deferredInstall) return; deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall = null; this.home(); },

  async editVehicle() {
    const v = vehicle() || {};
    const a = await pop({ title: "Vehicle", text: "Year, make and model", input: { placeholder: "2020 Acura MDX Sport Hybrid", value: v.name || "" },
      buttons: [{ text: "Next", cls: "gold", value: true }, { text: "Cancel", cls: "ghost", value: false }] });
    if (!a.value || !a.input) return;
    const b = await pop({ title: "VIN (optional)", text: "It's on the driver's door sticker or the dash by the windshield.", input: { placeholder: "VIN", value: v.vin || "" },
      buttons: [{ text: "Save", cls: "gold", value: true }] });
    localStorage.setItem("tw_vehicle", JSON.stringify({ name: a.input, vin: (b.input || "").toUpperCase() }));
    this.home();
  },

  async newJob() {
    const v = vehicle();
    const t = await pop({ title: "New job", text: "What are you doing?", input: { placeholder: "Transmission fluid change — front and rear" },
      buttons: [{ text: "Next", cls: "gold", value: true }, { text: "Cancel", cls: "ghost", value: false }] });
    if (!t.value || !t.input) return;
    const go = await pop({ title: "Step 1: Odometer", text: "First, take a photo of the odometer. Then before photos of the job.<br><br>The camera opens right in the app. Phone gallery photos can't be used.",
      buttons: [{ text: "Open camera", cls: "gold", value: true }, { text: "Cancel", cls: "ghost", value: false }] });
    if (!go.value) return;
    const job = { id: uid(), title: t.input, vehicle: v.name, vin: v.vin || "", startedAt: Date.now(), closedAt: null, startMiles: null, endMiles: null, notes: "" };
    await DB.put("jobs", job);
    const n1 = await Cam.shoot(job, "odo_start", { min: 1, max: 1 });
    if (!n1) { await this.wipe(job.id); return this.home(); }
    job.startMiles = await askMiles("Starting miles");
    await DB.put("jobs", job);
    await pop({ title: "Step 2: Before photos", text: "Take photos of the area before you start: the parts, the plugs, the old fluid level, anything that shows where you began." });
    await Cam.shoot(job, "before", { min: 1 });
    this.job(job.id);
  },

  async wipe(id) {
    for (const p of await DB.photosFor(id)) await DB.del("photos", p.id);
    await DB.del("jobs", id);
  },

  async job(id) {
    this.screen = "job"; this.clearUrls();
    $("back").style.display = "block";
    const j = await DB.get("jobs", id);
    if (!j) return this.home();
    const photos = (await DB.photosFor(id)).sort((a, b) => a.takenAt - b.takenAt);
    const s = status(j, photos);
    const open = !j.closedAt;
    let h = `<div class="card"><h2>${esc(j.title)}</h2>
      <div class="note">${esc(j.vehicle)}${j.vin ? " · VIN " + esc(j.vin) : ""}</div>
      <div class="note">Started ${fmt(j.startedAt)}${j.closedAt ? "<br>Finished " + fmt(j.closedAt) + ` · ${s.days} day${s.days > 1 ? "s" : ""}` : ""}</div>
      ${s.pill}
      <div class="row2" style="margin-top:12px">
        <div><div class="note">Start</div><div class="odo">${miles(j.startMiles)}</div></div>
        <div><div class="note">Finish</div><div class="odo">${miles(j.endMiles)}</div></div>
      </div>
      ${j.endMiles != null && j.startMiles != null ? `<div class="note" style="margin-top:6px">Driven during the job: ${miles(j.endMiles - j.startMiles)}</div>` : ""}
    </div>`;
    if (open) h += `<div class="row2">
        <button class="btn ghost" onclick="App.add('${id}','receipt')">+ Receipt</button>
        <button class="btn ghost" onclick="App.add('${id}','during')">+ During photo</button>
      </div>
      <button class="btn ghost" onclick="App.add('${id}','before')">+ More before photos</button>`;
    for (const k of ORDER) {
      const list = photos.filter(p => p.kind === k);
      const tag = KINDS[k].need ? (list.length ? `<span class="have">✓ done</span>` : `<span class="need">needed</span>`) : `<span class="have">${list.length ? "✓ bonus" : "bonus"}</span>`;
      h += `<div class="card sec"><h3>${KINDS[k].name} ${tag}</h3>`;
      h += list.length ? `<div class="grid">${list.map(p => `<img src="${this.url(p.blob)}" onclick="App.view('${p.id}')" alt="">`).join("")}</div>`
        : `<div class="empty">${k === "during" ? "Optional. During photos turn a Solid record into a Gold record." : k.startsWith("odo_end") || k === "after" ? "Taken when you finish the job." : "None yet."}</div>`;
      h += `</div>`;
    }
    h += `<div class="card sec"><h3>Notes</h3>
      <textarea id="notes" placeholder="Parts used, amounts, part numbers…" ${open ? "" : "readonly"}>${esc(j.notes)}</textarea></div>`;
    if (open) h += `<button class="btn gold" onclick="App.finish('${id}')">Finish job</button>`;
    else h += `<p class="note">This record is closed and locked.</p>`;
    h += `<button class="btn danger" onclick="App.remove('${id}')">Delete job</button>`;
    $("main").innerHTML = h;
    const n = $("notes");
    if (open) n.onchange = async () => { const jj = await DB.get("jobs", id); jj.notes = n.value; await DB.put("jobs", jj); };
    scrollTo(0, 0);
  },

  async add(id, kind) {
    const j = await DB.get("jobs", id);
    await Cam.shoot(j, kind, { min: 1 });
    this.job(id);
  },

  async finish(id) {
    const j = await DB.get("jobs", id);
    const photos = await DB.photosFor(id);
    if (!photos.some(p => p.kind === "receipt")) {
      const r = await pop({ title: "No receipt yet", text: "A parts receipt makes the record much stronger. Snap it now?",
        buttons: [{ text: "Take receipt photo", cls: "gold", value: "r" }, { text: "Finish without it", cls: "ghost", value: "go" }, { text: "Cancel", cls: "ghost", value: false }] });
      if (!r.value) return;
      if (r.value === "r") await Cam.shoot(j, "receipt", { min: 1 });
    }
    await pop({ title: "After photos", text: "Take photos of the finished work: new fluid level, plugs back in, no leaks." });
    const a = await Cam.shoot(j, "after", { min: 1 });
    if (!a) return this.job(id);
    await pop({ title: "Ending odometer", text: "Last one: a photo of the odometer now." });
    const o = await Cam.shoot(j, "odo_end", { min: 1, max: 1 });
    if (!o) return this.job(id);
    j.endMiles = await askMiles("Ending miles", j.startMiles);
    j.closedAt = Date.now();
    const notes = $("notes"); if (notes) j.notes = notes.value;
    await DB.put("jobs", j);
    this.job(id);
  },

  async remove(id) {
    const r = await pop({ title: "Delete this job?", text: "All its photos are deleted too. This can't be undone.",
      buttons: [{ text: "Delete", cls: "danger", value: true }, { text: "Keep it", cls: "gold", value: false }] });
    if (!r.value) return;
    await this.wipe(id);
    this.home();
  },

  async view(pid) {
    const p = await DB.get("photos", pid);
    const u = this.url(p.blob);
    const el = $("view");
    el.innerHTML = `<img src="${u}" alt="">
      <div class="info">${esc(KINDS[p.kind].name)} · ${fmt(p.takenAt)}<br>${p.geo ? `GPS ${p.geo.lat}, ${p.geo.lng}` : "GPS off"}<br>Fingerprint ${esc(p.hash.slice(0, 16))}…</div>
      <button class="btn gold" style="max-width:300px" onclick="document.getElementById('view').style.display='none'">Close</button>`;
    el.style.display = "flex";
  },
};

// ---------------- start ----------------
(async () => {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  try { await DB.open(); } catch (e) { $("main").innerHTML = `<p>Storage is blocked on this browser. Turn off private/incognito mode.</p>`; return; }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  App.home();
})();
