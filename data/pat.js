// PAT: a Winlink-compatible mail client (docs/pat-implementation.md).
//
// A mailbox in this browser (pat-store.js), the B2F session (pat-b2f.js, a
// port of parts of la5nta's wl2k-go/Pat, MIT) and, for the link itself,
// whatever modem page it is loaded into: that page sets window.PatLink. It
// calls a Winlink gateway or a P2P station, sends the outbox and takes the
// inbox; with "Answer P2P mail calls" on, it also answers stations that call
// this one.
//
// window.PatLink, the contract with the modem page (data/ohf-pat-link.js is
// one):
//   name                     the modem's name, for messages
//   kinds                    optional: the session kinds it can make
//                            (gateway, radio-only, p2p); default all
//   referenceBps             optional: [{bps, label}] for the air-time estimate
//   ready() idle() linked() hostAttached()   booleans
//   myCall() locator()       this station
//   status()                 {buffered, listen} or null
//   linkBps()                the running link's net bit/s, 0 if none
//   connect(from, to, kind)  call a station (from: own call, -T for radio-only)
//   disconnect() abort()
//   send(bytes)              link payload out
//   tapData(fn|null)         link payload in, while PAT owns the link
//   gateTx(button, disabled) enable a transmitting button the page's way
//   log(text, kind)          kind: "error" | "trace"
//   on(event, fn)            "line": "CONNECTED <caller> <callee>" or
//                            "DISCONNECTED"; "event": unableToConnect,
//                            timedOut, txDisabled or {failed: reason};
//                            "status": anything changed
//
// The Winlink password lives on the interface (/pat-settings.json), not in the
// config backup. No telnet: radio only.
(function () {
  "use strict";
  const SETTINGS_URL = "/pat-settings.json";
  const UA = {name: "WIFILT", version: "PAT1"};   // SID [WIFILT-PAT1-B2FHM$]; no dash allowed in either part
  const DEFAULTS = {password: "", shrinkImages: true, p2pAnswer: false};
  const FLUSH_MAX_MS = 90000;   // how long a finished session waits for its last bytes to be acknowledged
  const FOLDER_LABEL = {inbox: "INBOX", outbox: "OUTBOX", sent: "SENT", archive: "ARCHIVE"};
  const KIND_LABEL = {gateway: "Winlink gateway", "radio-only": "Radio-only gateway", p2p: "P2P station"};
  const dom = {};
  const byId = id => document.getElementById(id);
  const link = () => window.PatLink;
  let settings = {...DEFAULTS};
  let folder = "inbox", openMid = null, rows = [], counts = {};
  let ex = null;            // the exchange in progress (or the last one, for its summary)
  let releaseTimer = null;

  const esc = s => String(s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
  const callOk = c => /^[A-Z0-9]{3,7}(-([0-9]{1,2}|[TRXL]))?$/.test(c);
  const normCall = c => String(c || "").trim().toUpperCase();
  const fmtBytes = n => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} kB` : `${(n / 1048576).toFixed(2)} MB`);
  const fmtDate = ms => {
    const d = new Date(ms), now = new Date();
    const pad = n => String(n).padStart(2, "0");
    const hm = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
    return d.toDateString() === now.toDateString() ? `${hm}z` : `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${hm}z`;
  };
  const fmtSecs = s => (s < 1 ? "< 1 s" : s < 90 ? `${Math.round(s)} s` : `${Math.round(s / 60)} min`);

  // ---- settings -----------------------------------------------------------------
  async function loadSettings() {
    try {
      const r = await fetch(SETTINGS_URL, {cache: "no-store"});
      if (r.ok) settings = {...DEFAULTS, ...(await r.json())};
    } catch (_e) { settings = {...DEFAULTS}; }
    dom.patPassword.value = settings.password || "";
    dom.patShrink.checked = settings.shrinkImages !== false;
    dom.patP2pAnswer.checked = settings.p2pAnswer === true;
  }
  async function saveSettings() {
    settings = {...settings, password: dom.patPassword.value, shrinkImages: dom.patShrink.checked, p2pAnswer: dom.patP2pAnswer.checked};
    try {
      const r = await fetch(SETTINGS_URL, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(settings)});
      dom.patSettingsStatus.textContent = r.ok ? "saved" : `not saved (HTTP ${r.status})`;
    } catch (_e) { dom.patSettingsStatus.textContent = "not saved (no answer)"; }
    setTimeout(() => { dom.patSettingsStatus.textContent = ""; }, 4000);
    renderControls();
  }

  // ---- mailbox list and reader -------------------------------------------------
  async function refresh() {
    try {
      counts = await PatStore.counts();
      rows = await PatStore.list(folder);
    } catch (e) {
      dom.patList.innerHTML = `<li class="pat-empty">Mailbox not available in this browser: ${esc(e.message || e)}</li>`;
      return;
    }
    renderFolders();
    renderList();
    renderSummary();
  }
  function renderFolders() {
    dom.patFolders.querySelectorAll("[data-folder]").forEach(b => {
      const f = b.dataset.folder, n = f === "inbox" ? counts.unread : counts[f];
      b.classList.toggle("active", f === folder);
      b.innerHTML = `${FOLDER_LABEL[f]}${n ? ` <b>${n}</b>` : ""}`;
      b.title = f === "inbox" ? `${counts.inbox || 0} messages, ${counts.unread || 0} unread` : `${counts[f] || 0} messages`;
    });
  }
  function renderSummary() {
    const parts = [];
    if (counts.unread) parts.push(`${counts.unread} new`);
    if (counts.outbox) parts.push(`${counts.outbox} to send`);
    if (ex && !ex.done) parts.push(phaseText());
    dom.patSummary.textContent = parts.join(" · ");
  }
  function renderList() {
    if (!rows.length) {
      dom.patList.innerHTML = `<li class="pat-empty">${folder === "outbox" ? "Nothing to send. COMPOSE writes a message here." : "No messages."}</li>`;
      return;
    }
    const who = r => (folder === "inbox" || folder === "archive" ? r.from : r.to.concat(r.cc).join(", "));
    dom.patList.innerHTML = rows.map(r => `
      <li><button type="button" class="pat-row${r.read ? "" : " unread"}${r.mid === openMid ? " open" : ""}" data-mid="${esc(r.mid)}">
        <span class="pat-who">${esc(who(r) || "—")}</span>
        <span class="pat-subject">${esc(r.subject || "(no subject)")}${r.files.length ? ` <span class="pat-clip" title="${r.files.length} attachment(s)">📎${r.files.length}</span>` : ""}${r.p2pOnly ? ' <span class="pat-tag">P2P</span>' : ""}</span>
        <span class="pat-when">${esc(fmtDate(r.sentAt || r.receivedAt || r.date))}</span>
        <span class="pat-size">${fmtBytes(r.size)}</span>
        <span class="pat-preview">${esc(r.preview)}</span>
      </button></li>`).join("");
  }
  let blobUrls = [];
  async function openMessage(mid) {
    blobUrls.forEach(u => URL.revokeObjectURL(u)); blobUrls = [];
    const rec = await PatStore.get(mid);
    if (!rec) return;
    openMid = mid;
    if (!rec.read) { rec.read = true; await PatStore.put(rec); }
    let msg;
    try { msg = PatB2f.parseMessage(rec.raw); } catch (e) { msg = null; }
    const addr = a => (a.proto ? `${a.proto}:${a.addr}` : a.addr);
    const files = msg ? msg.files.map(f => {
      const url = URL.createObjectURL(new Blob([f.data]));
      blobUrls.push(url);
      return `<a href="${url}" download="${esc(f.name)}">${esc(f.name)}</a> <small>${fmtBytes(f.data.length)}</small>`;
    }) : [];
    const actions = folder === "outbox"
      ? `<button type="button" data-act="edit">EDIT</button><button type="button" data-act="delete">DELETE</button>`
      : `<button type="button" data-act="reply" class="primary">REPLY</button><button type="button" data-act="forward">FORWARD</button>` +
        (folder === "archive" ? "" : `<button type="button" data-act="archive">ARCHIVE</button>`) + `<button type="button" data-act="delete">DELETE</button>`;
    dom.patReader.innerHTML = `
      <header>
        <h3>${esc(rec.subject || "(no subject)")}</h3>
        <dl>
          <dt>From</dt><dd>${esc(rec.from)}</dd>
          <dt>To</dt><dd>${esc(rec.to.join(", "))}</dd>
          ${rec.cc.length ? `<dt>Cc</dt><dd>${esc(rec.cc.join(", "))}</dd>` : ""}
          <dt>Date</dt><dd>${esc(new Date(rec.date).toISOString().replace("T", " ").slice(0, 16))} UTC</dd>
          <dt>MID</dt><dd>${esc(rec.mid)}${rec.via ? ` · via ${esc(rec.via)}` : ""}</dd>
          ${files.length ? `<dt>Files</dt><dd>${files.join("<br>")}</dd>` : ""}
        </dl>
      </header>
      <pre class="pat-body">${msg ? esc(msg.body.replace(/\r\n/g, "\n")) : "This message could not be read."}</pre>
      <div class="pat-reader-actions">${actions}<button type="button" data-act="close" class="secondary">CLOSE</button></div>`;
    dom.patReader.hidden = false;
    dom.patReader.dataset.mid = mid;
    dom.patReader._msg = msg ? {msg, rec, addr} : null;
    await refresh();
    dom.patReader.scrollIntoView({block: "nearest"});
  }
  function closeReader() {
    dom.patReader.hidden = true; openMid = null; delete dom.patReader.dataset.mid;
    blobUrls.forEach(u => URL.revokeObjectURL(u)); blobUrls = [];
    renderList();
  }
  async function onReaderAction(act) {
    const mid = dom.patReader.dataset.mid, held = dom.patReader._msg;
    if (act === "close") return closeReader();
    if (act === "archive") { await PatStore.update(mid, {folder: "archive"}); closeReader(); return refresh(); }
    if (act === "delete") {
      if (!confirm(folder === "outbox" ? "Delete this message from the outbox? It will not be sent." : "Delete this message from this browser?")) return;
      await PatStore.remove(mid); closeReader(); return refresh();
    }
    if (!held) return;
    const {msg, rec, addr} = held;
    const quoted = msg.body.replace(/\r\n/g, "\n").split("\n").map(l => `> ${l}`).join("\n");
    const head = `${new Date(rec.date).toISOString().slice(0, 16).replace("T", " ")} UTC, ${rec.from}`;
    if (act === "reply") {
      const subj = /^re:/i.test(msg.subject) ? msg.subject : `Re: ${msg.subject}`;
      openCompose({to: [addr(msg.from)], subject: subj, body: `\n\n${head} wrote:\n${quoted}\n`});
    } else if (act === "forward") {
      const subj = /^fwd?:/i.test(msg.subject) ? msg.subject : `Fwd: ${msg.subject}`;
      openCompose({subject: subj, body: `\n\n-------- Forwarded message --------\nFrom: ${rec.from}\nTo: ${rec.to.join(", ")}\nDate: ${head}\nSubject: ${msg.subject}\n\n${msg.body.replace(/\r\n/g, "\n")}`,
        files: msg.files.map(f => ({name: f.name, data: f.data}))});
    } else if (act === "edit") {
      openCompose({to: msg.to.map(addr), cc: msg.cc.map(addr), subject: msg.subject, body: msg.body.replace(/\r\n/g, "\n").replace(/\n$/, ""),
        files: msg.files.map(f => ({name: f.name, data: f.data})), p2pOnly: rec.p2pOnly, replaces: rec.mid});
    }
  }

  // ---- compose ------------------------------------------------------------------
  let draftFiles = [], draftReplaces = null;
  const splitAddrs = s => String(s || "").split(/[\s,;]+/).map(x => x.trim()).filter(Boolean);
  function openCompose(o) {
    o = o || {};
    dom.patTo.value = (o.to || []).join(", ");
    dom.patCc.value = (o.cc || []).join(", ");
    dom.patSubject.value = o.subject || "";
    dom.patBody.value = o.body || "";
    dom.patP2pOnly.checked = Boolean(o.p2pOnly);
    dom.patFiles.value = "";
    draftFiles = (o.files || []).slice();
    draftReplaces = o.replaces || null;
    dom.patComposeError.textContent = "";
    renderDraftFiles();
    estimate();
    dom.patCompose.showModal();
    (dom.patTo.value ? dom.patBody : dom.patTo).focus();
  }
  function renderDraftFiles() {
    dom.patDraftFiles.innerHTML = draftFiles.map((f, i) =>
      `<li>${esc(f.name)} <small>${fmtBytes(f.data.length)}</small> <button type="button" data-remove="${i}" title="Remove">✕</button></li>`).join("");
  }
  // Images are made small before they go on the air, as Pat does: JPEG, at
  // most 1024 px on the long side.
  async function shrinkImage(file) {
    if (!/^image\/(jpeg|png|webp|bmp)$/.test(file.type) || file.size < 40000 || typeof createImageBitmap !== "function") return null;
    try {
      const bmp = await createImageBitmap(file);
      const k = Math.min(1, 1024 / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas");
      c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      const blob = await new Promise(res => c.toBlob(res, "image/jpeg", 0.6));
      if (!blob || blob.size >= file.size) return null;
      return {name: file.name.replace(/\.[^.]+$/, "") + ".jpg", data: new Uint8Array(await blob.arrayBuffer())};
    } catch (_e) { return null; }
  }
  async function onFilesPicked() {
    for (const f of dom.patFiles.files) {
      const small = settings.shrinkImages !== false ? await shrinkImage(f) : null;
      draftFiles.push(small || {name: f.name, data: new Uint8Array(await f.arrayBuffer())});
    }
    dom.patFiles.value = "";
    renderDraftFiles();
    estimate();
  }
  function buildDraft() {
    const myCall = link() ? link().myCall() : "";
    return PatB2f.buildMessage({
      from: myCall, to: splitAddrs(dom.patTo.value), cc: splitAddrs(dom.patCc.value),
      subject: dom.patSubject.value.trim(), body: dom.patBody.value, files: draftFiles,
      extraHeaders: dom.patP2pOnly.checked ? {"X-P2POnly": "true"} : {},
    });
  }
  // What it costs on the air: the LZHUF size, and the time at the link's
  // current speed or at two reference speeds.
  let estimateTimer = null;
  function estimate() {
    clearTimeout(estimateTimer);
    estimateTimer = setTimeout(() => {
      try {
        const m = buildDraft();
        const z = PatLzhuf.compress(m.bytes).length;
        const l = link(), bps = l ? l.linkBps() : 0;
        const at = r => fmtSecs((z * 8) / r);
        const refs = (l && l.referenceBps) || [{bps: 600, label: ""}, {bps: 4000, label: ""}];
        dom.patEstimate.textContent = `≈ ${fmtBytes(z)} on the air` +
          (bps ? ` · about ${at(bps)} at the link's ${bps} bit/s`
            : " · about " + refs.map(r => `${at(r.bps)} at ${r.bps} bit/s${r.label ? ` (${r.label})` : ""}`).join(", "));
      } catch (_e) { dom.patEstimate.textContent = ""; }
    }, 250);
  }
  async function saveDraft(event) {
    event.preventDefault();
    const myCall = link() ? link().myCall() : "";
    const to = splitAddrs(dom.patTo.value), cc = splitAddrs(dom.patCc.value);
    const bad = to.concat(cc).find(a => !a.includes("@") && !callOk(a.toUpperCase()));
    const err = !myCall ? "Set the station callsign in SETUP first." :
      !to.length ? "Who is it for? Enter a callsign or an e-mail address." :
      bad ? `"${bad}" is neither a callsign nor an e-mail address.` :
      !dom.patSubject.value.trim() ? "The subject is empty (the Winlink system refuses that)." :
      dom.patSubject.value.length > 128 ? "The subject is longer than 128 characters." :
      !dom.patBody.value.trim() ? "The message is empty." : "";
    if (err) { dom.patComposeError.textContent = err; return; }
    const m = buildDraft();
    const msg = PatB2f.parseMessage(m.bytes);
    await PatStore.put(PatStore.recordFrom(msg, m.bytes, "outbox"));
    if (draftReplaces && draftReplaces !== m.mid) await PatStore.remove(draftReplaces);
    dom.patCompose.close();
    folder = "outbox"; closeReader();
    await refresh();
  }

  // ---- the exchange -------------------------------------------------------------
  function phaseText() {
    if (!ex) return "";
    const t = ex.target, s = ex.sending, r = ex.receiving;
    switch (ex.phase) {
      case "calling": return `calling ${t}…`;
      case "handshake": return `connected to ${t}, handshake`;
      case "login": return "logging in";
      case "sending": return s ? `sending “${s.title}”` : "offering the outbox";
      case "receiving": return r ? `receiving “${r.title}” ${fmtBytes(r.done || 0)} / ${fmtBytes(r.compressedSize)}` : "waiting for the other side";
      case "closing": return "closing the link";
      default: return "";
    }
  }
  function renderProgress() {
    renderSummary();
    if (!ex) { dom.patProgress.hidden = true; return; }
    dom.patProgress.hidden = false;
    const res = ex.results;
    const tally = `sent ${res.sent} · received ${res.recv}${res.def ? ` · deferred ${res.def}` : ""}${res.rej ? ` · already there ${res.rej}` : ""}`;
    let pct = null;
    if (!ex.done && ex.phase === "receiving" && ex.receiving && ex.receiving.compressedSize) pct = (ex.receiving.done || 0) / ex.receiving.compressedSize;
    if (!ex.done && ex.phase === "sending" && ex.sending && ex.sending.queued) {
      const st = link() && link().status();
      const buffered = st ? st.buffered || 0 : 0;
      pct = Math.max(0, Math.min(1, 1 - buffered / Math.max(1, ex.sending.queued)));
    }
    const head = ex.done
      ? (ex.error ? `<b class="pat-fail">${esc(ex.target)}: ${esc(ex.error)}</b>` : `<b class="pat-ok">${esc(ex.target)}: done</b>`)
      : `<b>${esc(KIND_LABEL[ex.kind] || "")} ${esc(ex.target)}</b> — ${esc(phaseText())}`;
    dom.patProgress.innerHTML = `${head}<span class="pat-tally">${tally}</span>` +
      (pct !== null ? `<span class="pat-bar"><i style="width:${(pct * 100).toFixed(1)}%"></i></span>` : "");
  }

  function canStart() {
    const l = link();
    if (!l || !l.ready()) return "the modem is not running";
    if (!l.myCall()) return "set the station callsign in SETUP";
    if (l.hostAttached()) return "a Winlink client is attached to the host ports";
    if (!l.idle()) return `a ${l.name || "modem"} link is active`;
    if (ex && !ex.done) return "an exchange is running";
    return "";
  }

  async function startExchange() {
    const l = link(), why = canStart();
    const target = normCall(dom.patTarget.value), kind = dom.patKind.value;
    if (why) { dom.patConnectNote.textContent = why; return; }
    if (!callOk(target)) { dom.patConnectNote.textContent = "Enter the gateway's or station's callsign (e.g. OK0XYZ-10)."; return; }
    if (kind === "radio-only" && /-/.test(l.myCall())) { dom.patConnectNote.textContent = "Radio-only does not work with a callsign that has an SSID."; return; }
    if (l.kinds && !l.kinds.includes(kind)) { dom.patConnectNote.textContent = `${l.name || "This modem"} cannot make that kind of session.`; return; }
    dom.patConnectNote.textContent = "";
    try { localStorage.setItem("pat.lastTarget.v1", JSON.stringify({target, kind})); } catch (_e) { /* private mode */ }
    await beginExchange({target, kind, master: false});
    // Radio-only: the gateway sees "CALL-T" and forwards by radio (Pat connect.go).
    l.connect(kind === "radio-only" ? `${l.myCall()}-T` : l.myCall(), target, kind);
  }

  async function beginExchange({target, kind, master}) {
    clearTimeout(releaseTimer);
    const outbox = await PatStore.list("outbox"), known = await PatStore.knownMids();
    ex = {target, kind, master, phase: master ? "handshake" : "calling", startedAt: Date.now(), outbox, known,
      results: {sent: 0, recv: 0, def: 0, rej: 0}, session: null, done: false, error: null};
    link().tapData(bytes => { if (ex && ex.session) ex.session.feed(bytes); });
    renderProgress(); renderControls();
  }

  function startSession(master, peer) {
    const l = link();
    if (peer) ex.target = peer;
    const session = new PatB2f.Session({
      mycall: l.myCall(), targetcall: ex.target, locator: l.locator(), master, ua: UA,
      write: bytes => l.send(bytes),
      password: () => settings.password || "",
      outbound: fw => ex.outbox.filter(r => {
        try { return PatB2f.deliverable(PatB2f.parseMessage(r.raw), fw); } catch (_e) { return false; }
      }).map(r => ({mid: r.mid, subject: r.subject, bytes: r.raw})),
      inboundAnswer: p => (ex.known.has(p.mid) ? "-" : "+"),
      inbound: async (msg, raw) => {
        ex.known.add(msg.mid);
        await PatStore.put(PatStore.recordFrom(msg, raw, "inbox", {receivedAt: Date.now(), via: ex.target}));
        ex.results.recv++;
        const pw = activationPassword(msg);
        if (pw) offerPassword(pw);
        refresh();
      },
      sent: (mid, rejected) => {
        ex.outbox = ex.outbox.filter(r => r.mid !== mid);
        if (rejected) ex.results.rej++; else ex.results.sent++;
        PatStore.update(mid, {folder: "sent", sentAt: Date.now(), via: ex.target}).then(refresh, () => {});
      },
      deferred: mid => { ex.outbox = ex.outbox.filter(r => r.mid !== mid); ex.results.def++; },
      status: st => {
        if (st.phase && !["done", "failed"].includes(st.phase)) ex.phase = st.phase;
        if (st.sending) ex.sending = Object.assign({}, st.sending, {queued: st.queued});
        if (st.receiving) ex.receiving = Object.assign({}, st.receiving, {done: st.done});
        renderProgress();
      },
      log: (text, dir) => l.log(`PAT ${dir === "tx" ? ">" : dir === "rx" ? "<" : "·"} ${text}`, dir === "error" ? "error" : "trace"),
    });
    ex.session = session;
    ex.phase = "handshake";
    renderProgress();
    session.run().then(() => finish(null), err => finish(err));
  }

  // A first connection with a callsign the Winlink system does not know opens
  // an account; SERVICE then sends "Your New Winlink Account" with the
  // password in quotes. Same rule as Pat (app/account_activation.go): the
  // sentence that mentions "password" and quotes 6-12 letters and digits that
  // are not the callsign.
  function activationPassword(msg) {
    if (!msg.from || msg.from.addr !== "SERVICE" || msg.subject.trim().toLowerCase() !== "your new winlink account") return "";
    for (const sentence of msg.body.split(/[.!?]/)) {
      if (!/password/i.test(sentence)) continue;
      const m = /['"`]([a-zA-Z0-9]{6,12})['"`]/.exec(sentence);
      if (m && (!msg.to[0] || m[1] !== msg.to[0].addr)) return m[1];
    }
    return "";
  }
  function offerPassword(pw) {
    dom.patPassword.value = pw;
    const box = document.querySelector(".pat-settings");
    if (box) box.open = true;
    dom.patSettingsStatus.textContent = "Winlink sent the password of your new account: it is filled in — press SAVE";
  }

  function finish(err) {
    if (!ex || ex.done) return;
    ex.done = true;
    ex.error = err ? (err.message || String(err)) : null;
    ex.endedAt = Date.now();
    const l = link();
    PatStore.attempts.add({gateway: ex.target, kind: ex.kind, at: ex.startedAt, ok: !err, detail: ex.error || "",
      sent: ex.results.sent, received: ex.results.recv}).catch(() => {});
    // The modem closes the link itself after an FQ; if it has not, or the
    // session failed, PAT asks for it. Its bytes stay PAT's until DISCONNECTED.
    // A disconnect drops whatever the peer has not acknowledged yet, and the
    // last line of a session is often ours (the FQ): wait for it to be
    // acknowledged first (on air 2026-12-15 a lost FQ left the caller waiting
    // for good), then give the peer a moment to close the link itself.
    if (l.linked()) {
      ex.phase = "closing";
      const flushUntil = Date.now() + (err ? 0 : FLUSH_MAX_MS);
      const release = () => {
        if (!link().linked()) return;
        const st = link().status();
        if (st && st.buffered > 0 && Date.now() < flushUntil) { releaseTimer = setTimeout(release, 1000); return; }
        releaseTimer = setTimeout(() => { if (link().linked()) link().disconnect(); }, err ? 3000 : 12000);
      };
      release();
    } else releaseLink();
    renderProgress(); renderControls(); refresh();
  }
  function releaseLink() {
    clearTimeout(releaseTimer);
    if (link()) link().tapData(null);
  }
  function stopExchange() {
    if (!ex || ex.done) return;
    const l = link();
    if (ex.session) { ex.session.close("stopped by the operator"); l.disconnect(); }
    else { l.abort(); finish(new Error("stopped by the operator")); }
  }

  function onLine(line) {
    if (line.startsWith("CONNECTED ")) {
      const [, caller, answerer] = line.split(/\s+/);
      if (ex && !ex.done && ex.phase === "calling") { startSession(false); return; }
      // Someone called this station: answer as B2F master when asked to.
      const l = link();
      if (!(ex && !ex.done) && settings.p2pAnswer && l.myCall() && normCall(answerer).split("-")[0] === normCall(l.myCall()).split("-")[0] && !l.hostAttached()) {
        beginExchange({target: normCall(caller), kind: "p2p", master: true}).then(() => startSession(true, normCall(caller)));
      }
      return;
    }
    if (line === "DISCONNECTED") {
      if (ex && !ex.done) {
        if (ex.session) ex.session.close("the link closed");
        else finish(new Error("the link closed before the exchange"));
      }
      releaseLink();
      renderProgress(); renderControls();
    }
  }
  function onEvent(kind) {
    if (!ex || ex.done || ex.phase !== "calling") return;
    if (kind === "unableToConnect") finish(new Error("no answer"));
    else if (kind === "timedOut") finish(new Error("link timed out"));
    else if (kind === "txDisabled") finish(new Error("Enable radio TX is off (SETTINGS)"));
    else if (kind && kind.failed) finish(new Error(kind.failed));
  }

  function renderControls() {
    const l = link();
    const running = Boolean(ex && !ex.done);
    const why = running ? "" : canStart();
    if (l) l.gateTx(dom.patConnect, Boolean(why) || !dom.patTarget.value.trim());
    else dom.patConnect.disabled = true;
    dom.patConnect.title = why || "Call, send the outbox, take the inbox";
    dom.patStop.disabled = !running;
    dom.patTarget.disabled = running;
    dom.patKind.disabled = running;
    dom.patNoPassword.hidden = Boolean(settings.password) || dom.patKind.value === "p2p";
    dom.patAnswerState.textContent = settings.p2pAnswer ? (l && l.status() && l.status().listen ? "answering P2P mail calls" : "answers P2P mail calls while LISTEN is on") : "";
  }

  // ---- start ----------------------------------------------------------------------
  async function init() {
    ["patSummary", "patFolders", "patComposeButton", "patTarget", "patKind", "patConnect", "patStop", "patConnectNote", "patNoPassword",
      "patProgress", "patList", "patReader", "patCompose", "patComposeForm", "patTo", "patCc", "patSubject", "patBody", "patFiles",
      "patDraftFiles", "patP2pOnly", "patEstimate", "patComposeError", "patComposeCancel", "patPassword", "patPasswordShow",
      "patShrink", "patP2pAnswer", "patAnswerState", "patSettingsSave", "patSettingsStatus", "patTargets"].forEach(id => { dom[id] = byId(id); });
    // The section is hidden in the page until here: an image that leaves PAT out
    // (addons/<name>/spiffs-omit) shows no dead controls.
    if (!dom.patList || typeof PatB2f === "undefined" || typeof PatStore === "undefined") return;
    const section = dom.patList.closest("details");
    if (section) section.hidden = false;
    if (typeof indexedDB === "undefined") {
      dom.patList.innerHTML = '<li class="pat-empty">This browser has no IndexedDB: PAT cannot keep a mailbox here.</li>';
      return;
    }
    try {
      const last = JSON.parse(localStorage.getItem("pat.lastTarget.v1") || "null");
      if (last) { dom.patTarget.value = last.target || ""; if (KIND_LABEL[last.kind]) dom.patKind.value = last.kind; }
    } catch (_e) { /* nothing remembered */ }
    dom.patFolders.addEventListener("click", e => {
      const b = e.target.closest("[data-folder]");
      if (!b) return;
      folder = b.dataset.folder; closeReader(); refresh();
    });
    dom.patList.addEventListener("click", e => { const b = e.target.closest("[data-mid]"); if (b) openMessage(b.dataset.mid); });
    dom.patReader.addEventListener("click", e => { const b = e.target.closest("[data-act]"); if (b) onReaderAction(b.dataset.act); });
    dom.patComposeButton.addEventListener("click", () => openCompose());
    dom.patComposeForm.addEventListener("submit", saveDraft);
    dom.patComposeCancel.addEventListener("click", () => dom.patCompose.close());
    dom.patFiles.addEventListener("change", onFilesPicked);
    dom.patDraftFiles.addEventListener("click", e => {
      const b = e.target.closest("[data-remove]");
      if (b) { draftFiles.splice(Number(b.dataset.remove), 1); renderDraftFiles(); estimate(); }
    });
    ["patTo", "patCc", "patSubject", "patBody", "patP2pOnly"].forEach(id => dom[id].addEventListener("input", estimate));
    dom.patConnect.addEventListener("click", startExchange);
    dom.patStop.addEventListener("click", stopExchange);
    dom.patTarget.addEventListener("input", renderControls);
    dom.patTarget.addEventListener("keydown", e => { if (e.key === "Enter") startExchange(); });
    dom.patKind.addEventListener("change", renderControls);
    dom.patSettingsSave.addEventListener("click", saveSettings);
    dom.patPasswordShow.addEventListener("change", () => { dom.patPassword.type = dom.patPasswordShow.checked ? "text" : "password"; });
    await loadSettings();
    // Recently used targets for the field's suggestions.
    PatStore.attempts.all().then(list => {
      const seen = [...new Set((list || []).sort((a, b) => b.at - a.at).map(a => a.gateway))].slice(0, 12);
      dom.patTargets.innerHTML = seen.map(c => `<option value="${esc(c)}">`).join("");
    }, () => {});
    const hook = () => {
      const l = link();
      if (!l) { setTimeout(hook, 200); return; }
      if (l.kinds) {
        for (const o of dom.patKind.options) o.hidden = o.disabled = !l.kinds.includes(o.value);
        if (!l.kinds.includes(dom.patKind.value)) dom.patKind.value = l.kinds[0];
      }
      l.on("line", onLine);
      l.on("event", onEvent);
      l.on("status", () => { renderControls(); if (ex && !ex.done && ex.phase === "sending") renderProgress(); });
      renderControls();
    };
    hook();
    await refresh();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
}());
