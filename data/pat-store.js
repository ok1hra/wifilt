// PAT mailbox in this browser's IndexedDB ("wifilt-pat"). Same open/upgrade
// shape as data/log-db.js. One row per message, keyed by its MID, holding the
// raw B2F message bytes (what went or came over the air) plus the few fields
// the list shows. docs/pat-implementation.md.
//
// Stores:
//   messages  {mid, folder: inbox|outbox|sent|archive, date, from, to[], cc[],
//              subject, preview, size, files[{name,size}], read, raw, p2pOnly,
//              created, sentAt, receivedAt, via}
//   gateways  {id, call, freqHz, mode, ...}       (seznam bran, docs F3)
//   attempts  {id++, gateway, at, ok, detail}     (historie spojení, docs F3)
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.PatStore = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const DB_NAME = "wifilt-pat";
  const DB_VERSION = 1;
  const FOLDERS = ["inbox", "outbox", "sent", "archive"];
  let dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = e => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains("messages")) {
          const s = db.createObjectStore("messages", {keyPath: "mid"});
          s.createIndex("folder", "folder", {unique: false});
        }
        if (!db.objectStoreNames.contains("gateways")) db.createObjectStore("gateways", {keyPath: "id"});
        if (!db.objectStoreNames.contains("attempts")) {
          const a = db.createObjectStore("attempts", {keyPath: "id", autoIncrement: true});
          a.createIndex("gateway", "gateway", {unique: false});
        }
      };
      req.onsuccess = e => resolve(e.target.result);
      req.onerror = e => { dbPromise = null; reject(e.target.error); };
    });
    return dbPromise;
  }

  async function run(store, mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const req = fn(t.objectStore(store));
      t.oncomplete = () => resolve(req ? req.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error("transaction aborted"));
    });
  }

  // A row from a parsed message (PatB2f.parseMessage) and its raw bytes.
  function recordFrom(msg, raw, folder, extra) {
    const addr = a => (a.proto ? `${a.proto}:${a.addr}` : a.addr);
    const body = String(msg.body || "");
    return Object.assign({
      mid: msg.mid, folder,
      date: msg.date ? msg.date.getTime() : Date.now(),
      from: addr(msg.from), to: msg.to.map(addr), cc: msg.cc.map(addr),
      subject: msg.subject || "",
      preview: body.replace(/\s+/g, " ").trim().slice(0, 140),
      size: raw.length,
      files: msg.files.map(f => ({name: f.name, size: f.data.length})),
      read: folder !== "inbox",
      raw,
      p2pOnly: msg.headers && msg.headers.get("X-P2POnly") === "true",
      created: Date.now(),
    }, extra || {});
  }

  const api = {
    FOLDERS, open, recordFrom,
    async put(rec) { await run("messages", "readwrite", s => s.put(rec)); return rec; },
    get: mid => run("messages", "readonly", s => s.get(mid)),
    remove: mid => run("messages", "readwrite", s => s.delete(mid)),
    async list(folder) {
      const rows = await run("messages", "readonly", s => s.index("folder").getAll(folder));
      return (rows || []).sort((a, b) => b.date - a.date || (a.mid < b.mid ? 1 : -1));
    },
    async update(mid, changes) {
      const rec = await api.get(mid);
      if (!rec) return null;
      Object.assign(rec, changes);
      await api.put(rec);
      return rec;
    },
    async counts() {
      const out = {};
      for (const f of FOLDERS) out[f] = await run("messages", "readonly", s => s.index("folder").count(f));
      out.unread = (await api.list("inbox")).filter(r => !r.read).length;
      return out;
    },
    // Every MID this browser holds in any folder: a proposal for one of them is
    // answered "already have it" (wl2k-go mailbox GetInboundAnswer).
    async knownMids() {
      const keys = await run("messages", "readonly", s => s.getAllKeys());
      return new Set(keys || []);
    },
    gateways: {
      list: () => run("gateways", "readonly", s => s.getAll()),
      put: g => run("gateways", "readwrite", s => s.put(g)),
      remove: id => run("gateways", "readwrite", s => s.delete(id)),
    },
    attempts: {
      add: a => run("attempts", "readwrite", s => s.add(a)),
      forGateway: g => run("attempts", "readonly", s => s.index("gateway").getAll(g)),
      all: () => run("attempts", "readonly", s => s.getAll()),
    },
  };
  return api;
});
