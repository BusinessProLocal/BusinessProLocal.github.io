// TrueWrench v1 — proof of DIY car work.
// Photos come ONLY from the in-app camera (no gallery, no uploads).
// Every photo is stamped with date/time (and GPS if allowed) and fingerprinted (SHA-256).
// Everything is saved on this phone (IndexedDB) and works offline.

const KINDS = {
  odo_start: { name: "Starting odometer", need: true },
  before:    { name: "Before photos",     need: true },
  during:    { name: "During photos",     need: false },
  video:     { name: "Job videos",        need: false },
  receipt:   { name: "Parts receipts",    need: true },
  after:     { name: "After photos",      need: true },
  odo_end:   { name: "Ending odometer",   need: true },
};
const ORDER = ["odo_start", "before", "during", "video", "receipt", "after", "odo_end"];
const VIDEO_MAX_SEC = 180; // 3 minutes per clip keeps files phone-sized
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
async function sha256(blob) {
  if (!crypto.subtle) return "";
  const h = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, "0")).join("");
}
// v1: opens YouTube (app on Android) already searched for this vehicle + job. v2 will list them in the app.
function howToUrl(job) {
  const q = `${job.vehicle || ""} ${job.title || ""} DIY`.replace(/\s+/g, " ").trim();
  return "https://www.youtube.com/results?search_query=" + encodeURIComponent(q);
}
const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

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
  async start(audio = false) {
    const video = { facingMode: { ideal: "environment" }, width: { ideal: audio ? 1280 : 1920 }, height: { ideal: audio ? 720 : 1080 } };
    try { this.stream = await navigator.mediaDevices.getUserMedia({ video, audio }); }
    catch (e) { if (!audio) throw e; this.stream = await navigator.mediaDevices.getUserMedia({ video, audio: false }); }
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
    const hash = await sha256(blob);
    const photo = { id: uid(), jobId: job.id, kind, takenAt: now, geo: this.geo, hash, blob };
    await DB.put("photos", photo);
    const fl = $("flash"); fl.style.opacity = ".8"; setTimeout(() => fl.style.opacity = "0", 120);
    if (navigator.vibrate) navigator.vibrate(40);
    return photo;
  },
  // Job video: recorded only here. Every frame gets the TrueWrench stamp (live date/time, GPS, job)
  // burned in, the clip is fingerprinted (SHA-256) and locked to the job. Max 3 minutes a clip.
  record(job) {
    return new Promise(async res => {
      if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) {
        await pop({ title: "Video not supported", text: "This browser can't record video. Open TrueWrench in Chrome." });
        return res(0);
      }
      try { await this.start(true); }
      catch (e) {
        await pop({ title: "Camera blocked", text: "TrueWrench needs the camera (and microphone for sound). Tap the lock icon by the web address, turn them on, then try again." });
        return res(0);
      }
      const v = $("video"), c = $("canvas"), g = c.getContext("2d");
      const lbl = $("camLbl"), cnt = $("camCount"), done = $("camDone"), shut = $("shutter");
      lbl.textContent = "Job video"; cnt.textContent = "Tap the red button to record (3 min max)";
      done.style.opacity = ".4"; shut.classList.add("rec");
      $("cam").style.display = "flex";
      await new Promise(r => v.readyState >= 2 ? r() : v.onloadeddata = r);
      const W = Math.min(v.videoWidth || 1280, 1280), H = Math.round(W * (v.videoHeight || 720) / (v.videoWidth || 1280));
      const strip = Math.round(H * 0.1);
      c.width = W; c.height = H + strip;
      let raf = 0;
      const draw = () => {
        g.drawImage(v, 0, 0, W, H);
        g.fillStyle = "#000"; g.fillRect(0, H, W, strip);
        g.fillStyle = "#d4af37"; g.fillRect(0, H, W, Math.max(2, strip * 0.04));
        g.textAlign = "center"; g.textBaseline = "middle";
        g.fillStyle = "#f3d77a"; g.font = `bold ${Math.round(strip * 0.34)}px Arial`;
        const now = new Date();
        g.fillText(`TRUEWRENCH · JOB VIDEO · ${now.toLocaleDateString()} ${now.toLocaleTimeString()}`, W / 2, H + strip * 0.36, W * 0.96);
        g.fillStyle = "#cccccc"; g.font = `${Math.round(strip * 0.26)}px Arial`;
        g.fillText(`${job.title} · ${job.vehicle || ""} · ${this.geo ? `GPS ${this.geo.lat}, ${this.geo.lng}` : "GPS off"}`, W / 2, H + strip * 0.74, W * 0.96);
        raf = requestAnimationFrame(draw);
      };
      draw();
      const out = c.captureStream(30);
      this.stream.getAudioTracks().forEach(t => out.addTrack(t));
      const type = ["video/mp4;codecs=avc1,mp4a", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"].find(t => MediaRecorder.isTypeSupported(t)) || "";
      let rec = null, chunks = [], startedAt = 0, timer = 0, saved = 0, finishing = false;
      const close = () => {
        cancelAnimationFrame(raf); clearInterval(timer);
        $("cam").style.display = "none"; shut.classList.remove("rec", "on"); this.stop();
        shut.onclick = done.onclick = $("camCancel").onclick = null;
        res(saved);
      };
      const stopRec = () => new Promise(r => { if (!rec || rec.state === "inactive") return r(); rec.onstop = r; rec.stop(); });
      const save = async () => {
        if (finishing) return; finishing = true;
        clearInterval(timer); await stopRec(); shut.classList.remove("on");
        const blob = new Blob(chunks, { type: (rec && rec.mimeType) || type || "video/webm" });
        cnt.textContent = "Saving…";
        const secs = Math.round((Date.now() - startedAt) / 1000);
        const clip = { id: uid(), jobId: job.id, kind: "video", takenAt: startedAt, secs, geo: this.geo, hash: await sha256(blob), blob };
        await DB.put("photos", clip);
        saved++;
        if (navigator.vibrate) navigator.vibrate(60);
        close();
      };
      shut.onclick = () => {
        if (rec && rec.state === "recording") return save();
        chunks = [];
        try { rec = new MediaRecorder(out, { mimeType: type || undefined, videoBitsPerSecond: 2500000 }); }
        catch (e) { rec = new MediaRecorder(out); }
        rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
        rec.start(1000);
        startedAt = Date.now(); shut.classList.add("on"); done.style.opacity = "1";
        timer = setInterval(() => {
          const s = (Date.now() - startedAt) / 1000;
          cnt.textContent = `● REC ${mmss(s)} / ${mmss(VIDEO_MAX_SEC)} — tap again to stop`;
          if (s >= VIDEO_MAX_SEC) save();
        }, 250);
      };
      done.onclick = () => { if (rec && rec.state === "recording") save(); };
      $("camCancel").onclick = async () => {
        if (rec && rec.state === "recording") {
          const r = await pop({ title: "Throw this clip away?", text: "It hasn't been saved yet.", buttons: [{ text: "Keep recording", cls: "gold", value: false }, { text: "Throw it away", cls: "danger", value: true }] });
          if (!r.value) return;
          await stopRec();
        }
        close();
      };
    });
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
  else if (n("during") || n("video")) pill = `<span class="pill p-gold">GOLD RECORD</span>`;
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
    // 12/16 (Tom): watch the how-to videos BEFORE the wrench comes out, then start the job.
    while (true) {
      const w = await pop({ title: t.input, text: `${esc(v.name)}<br><br>Watch how others did this job first, then start yours.`,
        buttons: [{ text: "\u25B6 Watch how-to videos", cls: "yt", value: "yt" }, { text: "Start job", cls: "gold", value: "go" }, { text: "Cancel", cls: "ghost", value: false }] });
      if (!w.value) return;
      if (w.value === "go") break;
      window.open(howToUrl({ vehicle: v.name, title: t.input }), "_blank", "noopener");
    }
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
    </div>
    <a class="btn yt" href="${howToUrl(j)}" target="_blank" rel="noopener">&#9654; Watch how-to videos</a>
    <div class="note" style="margin-top:-4px">YouTube videos for ${esc(j.vehicle)}: ${esc(j.title)}</div>`;
    if (open) h += `<div class="row2">
        <button class="btn ghost" onclick="App.add('${id}','receipt')">+ Receipt</button>
        <button class="btn ghost" onclick="App.add('${id}','during')">+ During photo</button>
      </div>
      <button class="btn ghost" onclick="App.addVideo('${id}')">&#9679; Record job video</button>
      <button class="btn ghost" onclick="App.add('${id}','before')">+ More before photos</button>`;
    for (const k of ORDER) {
      const list = photos.filter(p => p.kind === k);
      const tag = KINDS[k].need ? (list.length ? `<span class="have">✓ done</span>` : `<span class="need">needed</span>`) : `<span class="have">${list.length ? "✓ bonus" : "bonus"}</span>`;
      h += `<div class="card sec"><h3>${KINDS[k].name} ${tag}</h3>`;
      h += list.length ? `<div class="grid">${list.map(p => p.kind === "video"
          ? `<div class="vtile" onclick="App.view('${p.id}')"><span>&#9654;</span><small>${mmss(p.secs || 0)}</small></div>`
          : `<img src="${this.url(p.blob)}" onclick="App.view('${p.id}')" alt="">`).join("")}</div>`
        : `<div class="empty">${k === "video" ? "Optional. Record the job in the app: stamped, fingerprinted and locked to this job. Videos also make it a Gold record."
          : k === "during" ? "Optional. During photos turn a Solid record into a Gold record." : k.startsWith("odo_end") || k === "after" ? "Taken when you finish the job." : "None yet."}</div>`;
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

  async addVideo(id) {
    const j = await DB.get("jobs", id);
    await Cam.record(j);
    this.job(id);
  },

  async saveVideo(pid) {
    const p = await DB.get("photos", pid);
    const j = await DB.get("jobs", p.jobId);
    const ext = /mp4/.test(p.blob.type) ? "mp4" : "webm";
    const name = `TrueWrench ${(j && j.title) || "job"} ${new Date(p.takenAt).toISOString().slice(0, 10)}.${ext}`.replace(/[^A-Za-z0-9 ._-]/g, "");
    const file = new File([p.blob], name, { type: p.blob.type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e.name === "AbortError") return; }
    }
    const a = document.createElement("a"); a.href = this.url(p.blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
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
    if (p.kind === "video") {
      el.innerHTML = `<video src="${u}" controls playsinline style="max-width:100%;max-height:70vh;border:1px solid var(--gold);border-radius:8px"></video>
        <div class="info">Job video · ${fmt(p.takenAt)} · ${mmss(p.secs || 0)}<br>${p.geo ? `GPS ${p.geo.lat}, ${p.geo.lng}` : "GPS off"}<br>Fingerprint ${esc((p.hash || "").slice(0, 16))}…</div>
        <button class="btn gold" style="max-width:300px" onclick="App.saveVideo('${p.id}')">Save / share (YouTube, phone)</button>
        <button class="btn ghost" style="max-width:300px" onclick="var v=document.querySelector('#view video');if(v)v.pause();document.getElementById('view').style.display='none'">Close</button>`;
      el.style.display = "flex";
      return;
    }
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
