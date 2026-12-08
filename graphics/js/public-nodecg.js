/* A stand-in for NodeCG's browser API, used when the overlay or the big screen is opened from the
   public address (/asl-cricket/graphics/…, no login). The server injects this script into those
   pages (extension/api/public-graphics.js). Values arrive read-only from /asl-cricket/graphics/feed.

   Only what the graphics use is here: nodecg.Replicant(name) with .value, .status and
   .on("change"), and NodeCG.waitForReplicants(). Anything the feed doesn't carry (for example
   the Design studio's draft) stays empty. */
(function () {
  "use strict";
  const reps = {};
  let ready = false;
  const waiting = [];

  class PublicReplicant {
    constructor(name) {
      this.name = name;
      this.value = undefined;
      this.status = "declaring";
      this.listeners = [];
    }
    on(event, fn) {
      if (event !== "change") return;
      this.listeners.push(fn);
      if (this.status === "declared") fn(this.value, undefined);
    }
    removeListener(event, fn) {
      this.listeners = this.listeners.filter((f) => f !== fn);
    }
  }
  const get = (name) => reps[name] || (reps[name] = new PublicReplicant(name));

  window.nodecg = {
    bundleName: "asl-cricket",
    Replicant: get,
    listenFor() {},
    sendMessage: () => Promise.reject(new Error("The public graphics are read-only.")),
  };
  window.NodeCG = {
    waitForReplicants: () => (ready ? Promise.resolve() : new Promise((resolve) => waiting.push(resolve))),
  };

  const feed = new EventSource("/asl-cricket/graphics/feed");
  feed.addEventListener("rep", (e) => {
    const { name, value } = JSON.parse(e.data);
    const r = get(name);
    const old = r.value;
    r.value = value;
    r.status = "declared";
    for (const fn of r.listeners) fn(value, old);
  });
  feed.addEventListener("ready", () => {
    for (const r of Object.values(reps)) r.status = "declared";
    if (!ready) {
      ready = true;
      waiting.splice(0).forEach((resolve) => resolve());
    }
  });
})();
