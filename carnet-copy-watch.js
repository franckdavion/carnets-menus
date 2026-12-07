/* Cycle de vie des copies du Carnet (même origine).
   Un identifiant par fenêtre (sessionStorage). L'iframe Maisonnée ne pingue pas :
   le parent porte le heartbeat. Fermeture : bye + close du canal. Sans événement : TTL. */
(function (root) {
  const CHANNEL = "cm-carnet-copy";
  const TTL = 12000;
  const PING = 4000;

  function copyWatchId(store) {
    try {
      const s = store || root.sessionStorage;
      let id = s && s.getItem("cm_copy_id");
      if (!id) {
        id = "c" + Math.random().toString(36).slice(2);
        if (s) s.setItem("cm_copy_id", id);
      }
      return id;
    } catch (e) {
      return "c" + Math.random().toString(36).slice(2);
    }
  }

  function isBackgroundCarnet(env) {
    env = env || root;
    try {
      if (!env.parent || env.parent === env) return false;
      return /(?:^|[?&])arriere-plan=maisonnee(?:&|$)/.test(String((env.location && env.location.search) || ""));
    } catch (e) {
      return !!(env.parent && env.parent !== env);
    }
  }

  function createCopyWatch(opts) {
    opts = opts || {};
    const now = opts.now || function () { return Date.now(); };
    const id = opts.id || copyWatchId(opts.store);
    const pingEnabled = typeof opts.pingEnabled === "function"
      ? opts.pingEnabled
      : function () { return opts.pingEnabled !== false; };
    const ttl = opts.ttl != null ? opts.ttl : TTL;
    const others = new Map();
    let closed = false;
    let on = false;

    function prune(t) {
      t = t != null ? t : now();
      for (const [k, rec] of others) {
        if (rec.bye || t - rec.t > ttl) others.delete(k);
      }
    }

    function live(t) {
      t = t != null ? t : now();
      prune(t);
      return [...others.values()].some(rec => !rec.bye && t - rec.t <= ttl);
    }

    function paint() {
      on = !closed && live();
      if (typeof opts.paint === "function") opts.paint(on);
    }

    function onMessage(d) {
      if (closed || !d || d.id == null || d.id === id) return;
      if (d.bye) others.set(d.id, { t: 0, bye: true });
      else others.set(d.id, { t: d.t || now(), bye: false });
      paint();
    }

    function ping() {
      if (closed || !pingEnabled()) return;
      if (typeof opts.post === "function") opts.post({ id, t: now(), role: "top" });
    }

    function tick() {
      if (closed) return { on: false, closed: true, others: 0 };
      ping();
      paint();
      return { on, closed, others: others.size };
    }

    function bye() {
      if (closed) return;
      closed = true;
      if (typeof opts.post === "function") {
        try { opts.post({ id, bye: true, t: now(), role: "top" }); } catch (e) {}
      }
      others.clear();
      on = false;
      if (typeof opts.paint === "function") opts.paint(false);
      if (typeof opts.onClose === "function") opts.onClose();
    }

    return {
      id, ttl, others, onMessage, ping, tick, bye, live,
      get on() { return on; },
      get closed() { return closed; }
    };
  }

  function bindLifecycle(env) {
    if (env.__cmCopyWatchBound) return;
    env.__cmCopyWatchBound = true;
    const leave = function () { if (typeof env.cmCopyBye === "function") env.cmCopyBye(); };
    env.addEventListener("pagehide", leave);
    env.addEventListener("freeze", leave);
    env.addEventListener("beforeunload", leave);
    env.addEventListener("pageshow", function (ev) {
      if (ev && ev.persisted) startCopyWatch(env);
    });
  }

  function startCopyWatch(env) {
    env = env || root;
    if (isBackgroundCarnet(env)) {
      env.cmCopyBye = function () {};
      env.__cmCopyWatch = { skip: true, closed: false, bye: function () {}, id: null };
      return env.__cmCopyWatch;
    }
    if (env.__cmCopyWatch && !env.__cmCopyWatch.closed && !env.__cmCopyWatch.skip) return env.__cmCopyWatch;
    let ch = null;
    try { ch = new env.BroadcastChannel(CHANNEL); } catch (e) { return null; }
    const el = env.document && env.document.getElementById && env.document.getElementById("copyWarn");
    const origin = env.location && env.location.origin;
    let iv = 0;
    const watch = createCopyWatch({
      store: env.sessionStorage,
      post: function (msg) { try { ch.postMessage(msg); } catch (e) {} },
      paint: function (on) {
        if (el) el.hidden = !on;
        try {
          if (env.parent && env.parent !== env) env.parent.postMessage({ type: "cm-copy-warn", on }, origin);
        } catch (e) {}
      },
      pingEnabled: true,
      onClose: function () {
        try { env.clearInterval(iv); } catch (e) {}
        try { ch.close(); } catch (e) {}
      }
    });
    ch.onmessage = function (e) { watch.onMessage(e && e.data); };
    iv = env.setInterval(function () { watch.tick(); }, PING);
    env.cmCopyBye = function () { watch.bye(); };
    bindLifecycle(env);
    watch.tick();
    env.__cmCopyWatch = watch;
    return watch;
  }

  root.cmCreateCopyWatch = createCopyWatch;
  root.cmStartCopyWatch = startCopyWatch;
  root.cmCopyWatchId = copyWatchId;
  root.cmCopyWatchIsBackground = isBackgroundCarnet;
  root.CM_COPY_CHANNEL = CHANNEL;
  root.CM_COPY_TTL_MS = TTL;
  root.CM_COPY_PING_MS = PING;
})(typeof window !== "undefined" ? window : globalThis);
