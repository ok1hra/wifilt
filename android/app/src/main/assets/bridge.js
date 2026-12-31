// Runs in every page of the app's own server before the page's scripts. A
// WebView cannot save a file by itself: an <a download> on a blob: URL does
// nothing there. The pages stay as they are; what they hand to the browser is
// taken here and goes to the app in pieces, which asks where to save it.
(() => {
  const app = window.wifiltApp;
  if (!app) return;
  const post = m => app.postMessage(JSON.stringify(m));

  // The page revokes the URL right after the click, so keep the blob itself.
  const blobs = new Map(), create = URL.createObjectURL, revoke = URL.revokeObjectURL;
  URL.createObjectURL = o => { const u = create.call(URL, o); if (o instanceof Blob) blobs.set(u, o); return u; };
  URL.revokeObjectURL = u => { blobs.delete(u); revoke.call(URL, u); };

  let last = 0;
  async function send(kind, name, blob) {
    const id = `${Date.now()}-${++last}`;
    post({t: "begin", id, kind, name});
    for (let at = 0; at < blob.size; at += 3 << 17) {
      const bytes = new Uint8Array(await blob.slice(at, at + (3 << 17)).arrayBuffer());
      let text = "";
      for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
      post({t: "part", id, data: btoa(text)});
    }
    post({t: "end", id, size: blob.size});
  }

  function take(a) {
    const url = a.href, blob = blobs.get(url);
    const name = a.download || new URL(url).pathname.split("/").pop() || "wifilt";
    if (blob) send("save", name, blob).catch(e => post({t: "failed", why: String(e)}));
    else if (url.startsWith(location.origin + "/") || url.startsWith("data:"))
      fetch(url).then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.blob(); })
        .then(b => send("save", name, b)).catch(e => post({t: "failed", why: String(e)}));
    else return false;
    return true;
  }
  window.addEventListener("click", e => {
    const a = e.target instanceof Element && e.target.closest("a[download]");
    if (a && take(a)) e.preventDefault();
  }, true);
  // Most pages click an anchor that is in no document; its event gets nowhere.
  HTMLAnchorElement.prototype.click = function () {
    if (!this.isConnected && this.hasAttribute("download") && take(this)) return;
    HTMLElement.prototype.click.call(this);
  };

  // The app's storage goes only with the app. A WebView says "not persistent" all
  // the same, and the pages would warn about a browser this is not.
  if (navigator.storage) navigator.storage.persisted = navigator.storage.persist = async () => true;

  // The QSO log for the app's daily backup: the format of LOGSYNC's own backup
  // (log.js buildBackup), so that page can import it, and ADIF for anybody else.
  const open = name => new Promise((ok, no) => {
    const r = indexedDB.open(name);
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
  const all = (db, store) => new Promise((ok, no) => {
    if (!db.objectStoreNames.contains(store)) return ok([]);
    const r = db.transaction(store).objectStore(store).getAll();
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
  async function backup(write) {
    // Never open one that does not exist: that would create it, empty.
    const there = (await indexedDB.databases()).map(d => d.name);
    if (!there.includes("contestLogDb")) return post({t: "log", qsos: 0});
    const db = await open("contestLogDb");
    let logs, qso, settings;
    try {
      if (!write) {
        const n = !db.objectStoreNames.contains("qso") ? 0 : await new Promise((ok, no) => {
          const r = db.transaction("qso").objectStore("qso").count();
          r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
        });
        return post({t: "log", qsos: n});
      }
      logs = await all(db, "logs"); qso = await all(db, "qso"); settings = await all(db, "settings");
    } finally { db.close(); }
    if (!qso.length) return;
    let sync_state = [], devices = [];
    if (there.includes("datasyncDb")) {
      const sdb = await open("datasyncDb");
      try { sync_state = await all(sdb, "sync_state"); devices = await all(sdb, "devices"); } finally { sdb.close(); }
    }
    if (!window.LogExport) await new Promise((ok, no) => {
      const s = document.createElement("script");
      s.src = "/log-export.js"; s.onload = ok; s.onerror = () => no(new Error("log-export.js"));
      document.head.append(s);
    });
    const byId = new Map(logs.map(l => [l.id, l]));
    const adif = window.LogExport.adifFromQsos(qso, q => byId.get(q.logId));
    const json = {export_version: 1, exported_at: new Date().toISOString(), stores: {logs, qso, settings, sync_state, devices}};
    await send("backup", "adi", new Blob([adif]));
    await send("backup", "json", new Blob([JSON.stringify(json)]));
  }
  Object.defineProperty(window, "wifiltBackup", {value: write => {
    backup(write).catch(e => post({t: "failed", kind: "backup", why: String(e)}));
  }});
})();
