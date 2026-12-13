// Tech With Urdu: offline support + new video notifications
const CACHE = "twu-v3";
const STATE = "twu-state";
const SHELL = ["./", "index.html", "privacy.html", "manifest.webmanifest", "icon-192.png", "icon-512.png"];
const CHANNEL_ID = "UCRXz1gb9m-6W08Oednow5VQ";
const FEED = "https://api.rss2json.com/v1/api.json?rss_url=" + encodeURIComponent("https://www.youtube.com/feeds/videos.xml?channel_id=" + CHANNEL_ID);
const FIVE_DAYS = 5 * 24 * 60 * 60 * 1000;

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith("twu-v") && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.pathname.endsWith("today.json")) return; // always fresh from the network
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(req, copy)); return r; })
      .catch(() => caches.match(req).then(r => r || caches.match("index.html"))));
    return;
  }
  if (url.origin === location.origin || url.hostname.endsWith("fonts.googleapis.com") || url.hostname.endsWith("fonts.gstatic.com")) {
    e.respondWith(caches.match(req).then(hit => {
      const net = fetch(req).then(r => { if (r.ok || r.type === "opaque") { const copy = r.clone(); caches.open(CACHE).then(c => c.put(req, copy)); } return r; }).catch(() => hit);
      return hit || net;
    }));
  }
});

// ---- notifications ----
async function getState() {
  const c = await caches.open(STATE); const r = await c.match("state");
  return r ? r.json() : {};
}
async function setState(o) {
  const c = await caches.open(STATE); await c.put("state", new Response(JSON.stringify(o)));
}
function clean(t) {
  return String(t || "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
}
async function checkVideos() {
  if (self.Notification && Notification.permission !== "granted") return;
  const st = await getState();
  const now = Date.now();
  let latest = null;
  try {
    const j = await (await fetch(FEED)).json();
    const it = j.items && j.items[0];
    const m = it && (it.link || "").match(/[?&]v=([\w-]{11})/);
    if (m) latest = { id: m[1], title: clean(it.title) };
  } catch (e) {}
  if (latest && st.lastId && latest.id !== st.lastId) {
    await self.registration.showNotification("New video on Tech With Urdu", {
      body: latest.title, icon: "icon-192.png", badge: "icon-192.png",
      data: "https://www.youtube.com/watch?v=" + latest.id, tag: "twu-new"
    });
    st.lastNotify = now;
  } else if (st.lastNotify && now - st.lastNotify > FIVE_DAYS) {
    await self.registration.showNotification("Tech With Urdu", {
      body: "Catch up on the latest Oman updates and videos.", icon: "icon-192.png", badge: "icon-192.png",
      data: "./", tag: "twu-remind"
    });
    st.lastNotify = now;
  }
  if (latest) st.lastId = latest.id;
  if (!st.lastNotify) st.lastNotify = now;
  await setState(st);
}
async function checkDocs() {
  if (self.Notification && Notification.permission !== "granted") return;
  const st = await getState(); const docs = st.docs || []; const sent = st.docSent || {};
  const t0 = new Date(); t0.setHours(0, 0, 0, 0);
  for (const d of docs) {
    const p = String(d.date).split("-"); const n = Math.round((new Date(+p[0], +p[1] - 1, +p[2]) - t0) / 864e5);
    const step = n <= 1 ? (n < 0 ? -1 : n) : n <= 7 ? 7 : n <= 30 ? 30 : null;
    if (step === null || n < 0 && n < -1) continue;
    const key = d.id + ":" + step;
    if (sent[key]) continue;
    sent[key] = 1;
    const when = n < 0 ? "has expired" : n === 0 ? "expires today" : n === 1 ? "expires tomorrow" : "expires in " + n + " days";
    await self.registration.showNotification("Document reminder", {
      body: "Your " + d.type + " " + when + " (" + d.date + ").", icon: "icon-192.png", badge: "icon-192.png", data: "./", tag: "twu-doc-" + key
    });
  }
  st.docSent = sent; await setState(st);
}
self.addEventListener("periodicsync", e => { if (e.tag === "twu-check") e.waitUntil(Promise.all([checkVideos(), checkDocs()])); });
self.addEventListener("message", e => {
  if (e.data === "check") e.waitUntil(Promise.all([checkVideos(), checkDocs()]));
  else if (e.data && e.data.type === "docs") e.waitUntil((async () => { const st = await getState(); st.docs = e.data.docs || []; await setState(st); await checkDocs(); })());
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const target = e.notification.data || "./";
  e.waitUntil(clients.openWindow(target));
});
