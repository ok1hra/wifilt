// WATCH for the OHF page: what this page shows, for browsers following it on
// /watch.html (watch_hub.h, PC build only). ohf.html loads this file only when
// /health.json says the binary has WATCH, and tools/prepare-spiffs-tree.sh
// leaves it off the box's flash.
//
// Like mercury.js, it reads the page's own panels back (textContent) rather
// than reaching into ohf.js, and publishes them through watch-publish.js as
// role "ohf". Text only, never HTML: calls, chat and file names came off the
// air. Never the line being typed (#ohfChatText) and nothing of PAT MAIL -- the
// mailbox is private. Bounded to stay well under the 60 kB snapshot limit.

(function () {
  "use strict";
  if (!globalThis.WatchPublish || !document.getElementById("ohfChatLog")) return;

  const CHAT_MAX = 80, TEXT_MAX = 300, HEARD_MAX = 50, CALLERS_MAX = 20, FILES_MAX = 20;
  const SESSION_TOKEN_KEY = "js8lan.session.token.v1";   // ohf.js sessionToken()

  const $ = id => document.getElementById(id);
  const clip = value => String(value || "").trim().slice(0, TEXT_MAX);
  const text = id => clip($(id) && $(id).textContent);
  const cells = row => [...row.cells].map(cell => clip(cell.textContent));
  const token = () => { try { return sessionStorage.getItem(SESSION_TOKEN_KEY) || ""; } catch (_error) { return ""; } };
  // The busy card is up whenever another browser holds the radio.
  const held = () => $("sessionBusy").hidden && Boolean(token());

  // The viewer works out distances from the grids, so it needs ours too.
  let grid = "";
  if (globalThis.StationIdentity)
    StationIdentity.read().then(station => { grid = (station && station.grid) || ""; changed(); }).catch(() => {});

  function describe() {
    const chat = [...$("ohfChatLog").children].slice(-CHAT_MAX).map(row => {
      const part = selector => clip(row.querySelector(selector) && row.querySelector(selector).textContent);
      return {t: part(".t"), kind: row.classList.contains("sys") ? "sys" : row.classList.contains("tx") ? "tx" : "rx",
        who: part(".who"), text: part(".text"), meta: part(".meta"), status: part(".st"),
        toMe: row.classList.contains("to-me"), failed: row.classList.contains("failed")};
    });
    const heard = [...$("ohfHeard").rows].slice(0, HEARD_MAX).map(row => {
      const [call, age, snr, gear, rec, gridHeard, power, slot, caps] = cells(row);
      return {call, age, snr, gear, rec, grid: gridHeard, power, slot, caps};
    });
    const callers = [...$("ohfQsoQueue").rows].slice(0, CALLERS_MAX).map(row => {
      const [call, snr, hz, said, age] = cells(row);
      return {call, snr, hz, said, age};
    });
    const progress = $("ohfInbox").querySelector("progress");
    return {
      myCall: text("ohfMyCall"), grid, dial: text("trxFrequencyValue"), mode: text("trxMode"),
      width: text("ohfWidthPill"), busy: text("ohfBusyPill"), rx: text("ohfDecodes"),
      hold: $("ohfHoldPill").classList.contains("active"), tx: document.body.classList.contains("radio-transmitting"),
      link: {state: text("ohfState"), peer: text("ohfPeerShown"), gear: text("ohfGear"), snr: text("ohfSnr"),
        evm: text("ohfEvm"), cfo: text("ohfCfo"), delay: text("ohfDelay"), txCheck: text("ohfTxCheck"), queue: text("ohfQueue")},
      chat, heard,
      qso: {working: text("ohfQsoActive"), said: text("ohfQsoActiveSaid"), callers, logged: text("ohfQsoLogged")},
      files: {sending: text("ohfFileTx"), lines: [...$("ohfInbox").children].slice(0, FILES_MAX).map(item => clip(item.textContent)),
        progress: progress ? {max: Number(progress.max) || 1, value: Number(progress.value) || 0} : null},
    };
  }

  const publisher = WatchPublish.create({role: "ohf", token, intervalMs: 1000});
  let wasHeld = false;
  function changed() {
    const now = held();
    if (now && !wasHeld) publisher.reset();   // a regained session sends its screen again
    wasHeld = now;
    if (now) publisher.publish(describe);     // describe() runs when the send is due, not now
  }

  const observer = new MutationObserver(changed);
  const content = {childList: true, subtree: true, characterData: true};
  for (const id of ["ohfChatLog", "ohfHeard", "ohfQsoQueue", "ohfQsoActive", "ohfQsoActiveSaid", "ohfQsoLogged",
    "ohfInbox", "ohfFileTx", "ohfStats", "ohfQueue", "ohfDecodes", "trxFrequencyValue", "trxMode", "ohfMyCall"])
    if ($(id)) observer.observe($(id), content);
  for (const id of ["ohfWidthPill", "ohfHoldPill", "ohfBusyPill", "sessionBusy"])
    if ($(id)) observer.observe($(id), {...content, attributes: true});
  observer.observe(document.body, {attributes: true, attributeFilter: ["class"]});
  changed();
})();
