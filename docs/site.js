/* strollgrid.com: mounts the page that fits the window (the 1440 layout or the 393 one), scales it to the window, and runs its parts:
   the bars, the phone menu, the questions, both forms through every state, and the estimate. The forms send to StrollGrid's Google
   script (DATA.send: it emails the team and sends a Stroller their confirmation); without it nothing is sent and the answer is
   decided here. "Already on the list" is recognised from a hash of the address kept in this browser only, and then nothing is sent. */
(() => {
  "use strict";
  const doc = document, win = window, root = doc.documentElement;
  const DATA = JSON.parse(doc.getElementById("sg-data").textContent);
  const app = doc.getElementById("sg-app");
  const query = new URLSearchParams(location.search);
  const FORCE_PHONE = query.get("view") === "phone";
  const DESIGN_W = 1440;                // the drawn desktop page; a compact page says its own narrowest true-size width
  let compactW = 0;
  const reduced = win.matchMedia("(prefers-reduced-motion: reduce)");
  const LIST = "sg-list", VENUES = "sg-venues";
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/;
  const ZIP_RE = /^\d{5}$/;
  const ANSWERS = ["done", "done_out", "dupe"];

  const store = {
    get(k) { try { const a = JSON.parse(localStorage.getItem(k) || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; } },
    add(k, v) { try { const a = store.get(k); if (!a.includes(v)) { a.push(v); localStorage.setItem(k, JSON.stringify(a)); } } catch (e) { /* private mode */ } },
    clear() { try { localStorage.removeItem(LIST); localStorage.removeItem(VENUES); } catch (e) { /* nothing kept */ } },
  };
  if (query.has("fresh")) store.clear();

  let mode = null, zoom = 1, zoomEl = null, sgRoot = null, pageRoot = null;
  const state = { forms: {}, est: null };
  let heroAct = null, barTop = null, barCompact = null, menuFrom = null;

  // ---------------------------------------------------------------- the layout that fits, at the window's size
  const wanted = () => (FORCE_PHONE || root.clientWidth < DATA.phoneMax ? "phone" : "desktop");
  const dev = () => (mode === "phone" ? "m" : "d");

  function mount(m) {
    const span = root.scrollHeight - win.innerHeight;
    const frac = mode && span > 0 ? win.scrollY / span : null;
    closeMenu(false);
    const page = doc.getElementById("sg-" + m).content.cloneNode(true);
    const main = page.querySelector("main"), lead = main && main.firstElementChild;
    page.querySelectorAll("img").forEach((img) => {      // pictures past the first room load as they come near
      img.decoding = "async";
      const early = !main || (lead && lead.contains(img)) || (img.compareDocumentPosition(main) & Node.DOCUMENT_POSITION_FOLLOWING);
      if (!early) img.loading = "lazy";
    });
    app.replaceChildren(page);
    mode = m;
    zoomEl = app.firstElementChild;
    sgRoot = app.querySelector(".sg-root");      // the fixed bars first in keyboard order
    sgRoot.prepend(...app.querySelectorAll(".sg-root .sg-nav, .sg-root .sg-mbar"));
    pageRoot = [...sgRoot.children].find((e) => !e.matches(".sg-nav, .sg-mbar"));
    compactW = m === "desktop" ? +(pageRoot.dataset.sgCompact || 0) : 0;
    root.classList.toggle("sg-m", m === "phone");
    if (m === "desktop" && !compactW) bleed();
    fit();
    fitPictures(true);           // before the pictures start loading: the browser picks a size from these widths
    setup();
    if (frac !== null) win.scrollTo(0, frac * (root.scrollHeight - win.innerHeight));
    setupBar();
  }

  function fit() {
    const cw = root.clientWidth;
    if (mode === "phone") zoom = FORCE_PHONE ? 1 : Math.min(cw, 480) / 393;
    else if (compactW) zoom = Math.min(1, cw / compactW);        // true size; only a window narrower than the page scales it down
    else zoom = Math.min(cw / DESIGN_W, 1.5);                     // the drawn 1440 page, fitted to the window
    zoomEl.style.zoom = zoom;
    root.style.setProperty("--sg-z", zoom);          // for a room as tall as the window inside the zoomed page
    root.classList.toggle("sg-col", mode === "phone" && cw > 393 * zoom + 1);
    if (mode === "desktop") {         // the page is as wide as the window; the design stays in its middle
      const w = Math.max(compactW || DESIGN_W, cw / zoom);
      for (const el of [zoomEl, sgRoot, pageRoot]) el.style.width = w + "px";
      root.classList.toggle("sg-wide", w > (compactW || DESIGN_W) + 0.5);
    }
  }

  /* Pictures: each photo and app screen lists the sizes it comes in (srcset), and `sizes` tells the browser how wide it is shown, so
     it fetches the smallest one that is sharp there. The width drawn in the page is not the width shown: the page's zoom, the
     illustrations' own zoom, the browser's zoom and a pinch all change it. Here every picture gets the width it is really shown at,
     times the pinch; pictures in view are asked again as the pinch grows or moves. A size only grows, so nothing is fetched twice. */
  let dprSeen = win.devicePixelRatio;
  function fitPictures(all) {
    const vv = win.visualViewport, s = vv ? vv.scale : 1;
    const vx = vv ? vv.offsetLeft : 0, vy = vv ? vv.offsetTop : 0, vw = vv ? vv.width : win.innerWidth, vh = vv ? vv.height : win.innerHeight;
    const dpr = win.devicePixelRatio, again = dpr !== dprSeen;        // the browser's zoom changed: choose again
    dprSeen = dpr;
    for (const img of app.querySelectorAll("img[srcset]")) {
      const r = img.getBoundingClientRect();
      if (!r.width) continue;
      if (!all && (r.bottom < vy - vh || r.top > vy + 2 * vh || r.right < vx - vw || r.left > vx + 2 * vw)) continue;
      const want = Math.ceil(r.width * s), had = +(img.dataset.sgW || 0);
      if (want > had || !had || again) {
        img.dataset.sgW = Math.max(want, had);
        if (again) img.removeAttribute("sizes");
        img.sizes = img.dataset.sgW + "px";
      }
    }
  }

  /* Every room of the desktop page runs to the window's edges: its ground (white, the grey band, paper and grain, a sheet with its
     rounded corners and shadow) is the full width, and what is drawn in it moves, unchanged, into a 1440 column in the middle. A room
     with a map has paper at its sides, and its map fades into the paper at the column's edges when there is room beside it. */
  const MAP_RE = /\/img\/(a-city|sv-city|sv-close|so-city)/;
  const PAPER = "#FBF7F2";

  function bleed() {
    const main = pageRoot.querySelector(":scope > main");
    let rooms;
    if (main && main.style.position !== "absolute" && !main.style.background) rooms = [...pageRoot.children].flatMap((e) => (e === main ? [...main.children] : [e]));
    else if (main && main.style.position !== "absolute") rooms = [...pageRoot.children];
    else rooms = [pageRoot];
    for (let room of rooms) {
      while (room.children.length === 1 && !room.style.background && room.firstElementChild.style.position !== "absolute") room = room.firstElementChild;
      if (/^(flex|grid|inline)/.test(getComputedStyle(room).display)) continue;
      const box = room.getBoundingClientRect();
      const maps = [...room.querySelectorAll("img")].filter((i) => MAP_RE.test(i.getAttribute("src") || ""));
      const col = doc.createElement("div");
      col.className = "sg-column";
      col.style.cssText = `position: relative; width: ${DESIGN_W}px; margin: 0 auto;${room.style.height ? " height: 100%;" : ""}`;
      col.append(...room.childNodes);
      room.append(col);
      if (room !== pageRoot && room.style.width === DESIGN_W + "px") {
        room.style.width = "auto";
        if (room.style.position === "absolute") room.style.right = "0px";
      }
      if (!maps.length) continue;
      const grain = room.querySelector('[style*="a-grain"]');
      const ground = (el) => {
        el.style.backgroundColor = PAPER;
        if (grain) { el.style.backgroundImage = grain.style.backgroundImage; el.style.backgroundSize = "128px 128px"; }
      };
      ground(room);
      let bottom = box.height;      // the map runs on below its room (under the next sheet's corners): so does its ground
      for (const img of maps) {
        const clip = img.parentElement.closest('[style*="overflow: hidden"]');
        const r = img.getBoundingClientRect(), c = clip && room.contains(clip) ? clip.getBoundingClientRect() : r;
        bottom = Math.max(bottom, Math.min(r.bottom, c.bottom) - box.top);
      }
      if (bottom > box.height + 1) {
        const g = doc.createElement("div");
        g.setAttribute("aria-hidden", "true");
        g.style.cssText = `position: absolute; left: 0; right: 0; top: 0; height: ${Math.round(bottom)}px;`;
        ground(g);
        room.prepend(g);
      }
      for (const img of maps) {       // the fade lies right over the map and its own veils, under the pins, routes and words
        let anchor = img;
        if (img.parentElement !== col && img.parentElement.children.length === 1) anchor = img.parentElement;
        let after = anchor;
        while (after.nextElementSibling && after.nextElementSibling.tagName === "DIV" && after.nextElementSibling.getAttribute("aria-hidden") === "true"
               && !after.nextElementSibling.children.length) after = after.nextElementSibling;
        const edge = doc.createElement("div");
        edge.className = "sg-edge";
        edge.setAttribute("aria-hidden", "true");
        if (grain) edge.style.backgroundImage = grain.style.backgroundImage;
        after.after(edge);
      }
    }
  }

  // 6 + 52 under the phone bar; on the desktop the pinned bar's 64 (where every jump lands), 16 + 52 if it always floats, 20 + 60 on the 1440 page
  const barBottom = () => (mode === "phone" ? 58 : compactW ? (PIN_BAR ? 64 : 68) : 80) * zoom;

  // ---------------------------------------------------------------- the desktop bar: it follows the scroll from the floating pill to the pinned strip
  /* One progress, 0 at the top of the page (the floating glass pill as drawn) to 1 from 120 px scrolled on (a frosted strip at the
     window's top edge, the window's width, 64 tall, its contents on the 1152 column). Everything moves together in proportion: the
     distance from the top, the width, the corners, the height, the glass, the hairline and shadow, and the contents (an empty spacer
     between the links and the button takes the new room). The progress is the scroll's, eased (smoothstep), and the bar follows it
     with a short critically damped lag: a step of the page (a wheel click, Page Down, a short jump) glides over about 240 ms, a slow
     trackpad scroll keeps it under the finger. A page opened already scrolled starts at its place; reduced motion is a plain switch. */
  const PIN_BAR = true;               // the switch: false keeps the bar floating 16 px below the top on every page, as drawn
  const PIN_RANGE = 120;              // window px of scroll from the pill to the strip
  const PIN_ON = 48, PIN_OFF = 16;    // reduced motion: pinned past 48, floating again under 16
  const PIN_K = 27;                   // the follow's rate (1/s), critically damped: 98% of a step in about 230 ms, no overshoot
  const PIN_GLASS = [0.66, 0.94];     // the white of the glass, floating and pinned
  const PIN_COL = 1152;               // the pages' column: the pinned strip's logo and button sit on its edges
  let pinV = 0, pinU = 0, pinRaf = 0, pinPrev = 0, pinDrawn = -1, pinnedNow = false, booting = true, navW0 = 0, pinRange = PIN_RANGE;
  const pinning = () => PIN_BAR && mode === "desktop" && !!compactW;
  const barNav = () => app.querySelector(".sg-nav > nav");
  const smooth = (x) => x * x * (3 - 2 * x);

  function pinTarget() {
    const y = Math.max(0, win.scrollY);
    if (reduced.matches) return y > (pinnedNow ? PIN_OFF : PIN_ON) ? 1 : 0;
    return smooth(Math.min(1, y / pinRange));
  }

  function drawBar(v, force) {        // writes the bar at progress v, only when it changed
    const nav = barNav(), head = nav && nav.parentElement;
    if (!pinning() || !nav) return;
    const k = Math.round(v * 10000) / 10000;
    if (k === pinDrawn && !force) return;
    pinDrawn = k;
    const L = (a, b) => +(a + (b - a) * k).toFixed(3);
    const full = root.clientWidth / zoom, side = (full - PIN_COL) / 2;      // the window in page px, and the column's margin
    head.style.top = L(16, 0) + "px";
    nav.style.width = k > 0 && navW0 ? L(navW0, full) + "px" : "";
    nav.style.height = L(52, 64) + "px";
    nav.style.padding = `0 ${L(8, side)}px 0 ${L(18, side)}px`;
    nav.style.borderRadius = L(26, 0) + "px";
    nav.style.background = `rgba(255,255,255,${L(PIN_GLASS[0], PIN_GLASS[1])})`;
    const glass = `blur(${L(18, 20)}px) saturate(${L(1.5, 1.2)})`;
    nav.style.webkitBackdropFilter = glass;
    nav.style.backdropFilter = glass;
    nav.style.boxShadow = `inset 0 1px 0 rgba(255,255,255,${L(0.95, 0)}), inset 0 0 0 1px rgba(255,255,255,${L(0.6, 0)}), `
      + `0 ${L(0, 1)}px 0 ${L(1, 0)}px rgba(${L(84, 30)},${L(52, 36)},${L(30, 44)},${L(0.05, 0.08)}), `
      + `0 ${L(18, 12)}px ${L(40, 28)}px ${L(-18, -20)}px rgba(84,52,30,0.3)`;
    if ((k >= 1) !== pinnedNow) { pinnedNow = k >= 1; root.classList.toggle("sg-pinned", pinnedNow); }
  }

  function pinFrame(now) {
    pinRaf = 0;
    if (!pinning()) return;
    const t = pinTarget();
    const dt = Math.min(0.064, Math.max(0, (now - pinPrev) / 1000));
    pinPrev = now;
    if (booting || reduced.matches) { pinV = t; pinU = 0; }
    else {                            // the exact step of a critically damped follower towards t, stable at any frame time
      const x = pinV - t, c = pinU + PIN_K * x, e = Math.exp(-PIN_K * dt);
      pinV = t + (x + c * dt) * e;
      pinU = (pinU - PIN_K * c * dt) * e;
      if (Math.abs(pinV - t) < 0.0004 && Math.abs(pinU) < 0.004) { pinV = t; pinU = 0; }
      pinV = Math.min(1, Math.max(0, pinV));
    }
    drawBar(pinV);
    if (pinV !== t || pinU !== 0) pinRaf = requestAnimationFrame(pinFrame);      // until it has settled
  }

  function pinKick() {                // from the (passive) scroll listener, which runs just before the frame is drawn
    if (!pinning()) return;
    if (booting || reduced.matches) return pinSnap();      // a page opening at a scrolled place, a plain switch: no in-between at all
    if (pinRaf) return;
    pinPrev = performance.now();
    pinRaf = requestAnimationFrame(pinFrame);
  }

  function rangeBar() {               // a page that scrolls less than 120 px (the 404 in a short window) is pinned at its foot
    const max = root.scrollHeight - win.innerHeight;
    pinRange = max > 0 ? Math.min(PIN_RANGE, max) : PIN_RANGE;
  }

  function pinSnap() {                // straight to the scroll's place: a page opened scrolled, a new layout, the back button
    if (!pinning()) return;
    pinV = pinTarget(); pinU = 0;
    drawBar(pinV, true);
  }

  function measureBar() {             // the floating pill's own width, which the bar widens from (fonts and the green mark change it)
    const nav = barNav();
    if (!pinning() || !nav) return;
    drawBar(0, true);
    const w = parseFloat(getComputedStyle(nav).width);
    if (w > 0) navW0 = w;             // exactly as wide as it lays itself out
    drawBar(pinV, true);
  }

  function setupBar() {
    root.classList.toggle("sg-pin-on", pinning());
    pinDrawn = -1;
    if (!pinning()) { pinnedNow = false; root.classList.remove("sg-pinned"); return; }
    measureBar();
    rangeBar();
    pinSnap();
  }

  function setup() {
    const main = app.querySelector("main");
    if (main) { if (!main.id) main.id = "main"; main.tabIndex = -1; }
    app.querySelectorAll("form").forEach((f) => { f.noValidate = true; });
    barTop = app.querySelector(".sg-mbar-top");
    barCompact = app.querySelector(".sg-mbar-compact");
    if (barCompact) { barCompact.classList.remove("sg-off"); barCompact.classList.add("sg-hide"); }
    heroAct = null;
    if (DATA.page === "home") {
      for (const uid of ["g", "c"]) {
        const input = doc.getElementById(uid + "e");
        const f = homeForm(uid);
        f.mount = input ? input.closest("form").parentElement : null;
        const slot = f.mount && f.mount.querySelector(".sh-slot");
        f.note = slot ? slot.cloneNode(true) : null;        // the form's own small line, as the page draws it (each form has its own)
        renderHome(f, false);
      }
      heroAct = state.forms.g.mount;
    } else if (DATA.page === "venues") {
      const f = venueForm();
      f.mount = doc.getElementById("join");
      const title = doc.getElementById("join-title");
      f.words = title ? title.parentElement : null;
      f.wordsState = "empty";
      renderVenue(f, false);
      const btn = app.querySelector('#top a.a-btn[href="#join"]');
      heroAct = btn ? btn.parentElement : null;
      setupEstimate();
    }
    applyListed();
    compact();
  }

  // ---------------------------------------------------------------- privacy and terms: the contents mark the part being read
  function contents() {
    const links = [...app.querySelectorAll('nav[aria-label="On this page"] a[href^="#"]')];
    if (!links.length) return;
    const line = barBottom() + 48 * zoom;
    let on = links[0];
    for (const a of links) { const s = doc.getElementById(a.getAttribute("href").slice(1)); if (s && s.getBoundingClientRect().top <= line) on = a; }
    if (win.scrollY + win.innerHeight >= root.scrollHeight - 2) on = links[links.length - 1];
    const cur = links.find((a) => a.hasAttribute("aria-current"));
    if (cur === on) return;
    if (cur) {        // the marked look moves with the mark: the two links trade their looks
      const st = cur.getAttribute("style");
      cur.setAttribute("style", on.getAttribute("style"));
      on.setAttribute("style", st);
      cur.removeAttribute("aria-current");
    }
    on.setAttribute("aria-current", "true");
  }

  // ---------------------------------------------------------------- the phone bar: the compact one once the hero's action is past
  function compact() {
    if (mode !== "phone" || !barTop || !barCompact) return;
    const past = !!heroAct && heroAct.getBoundingClientRect().bottom < barBottom();
    barTop.classList.toggle("sg-hide", past);
    barCompact.classList.toggle("sg-hide", !past);
  }

  // ---------------------------------------------------------------- the top bar: once someone is on the list, the green mark
  function applyListed() {
    const on = store.get(LIST).length > 0;
    app.querySelectorAll(".sg-act").forEach((e) => e.classList.toggle("sg-off", on));
    app.querySelectorAll(".sg-listed").forEach((e) => e.classList.toggle("sg-off", !on));
    measureBar();
  }

  // ---------------------------------------------------------------- jumps down the page, clear of the fixed bar
  function jump(id, smooth, focus) {
    let y = 0, el = null;
    if (id && id !== "top") {
      el = doc.getElementById(id);
      if (!el) return false;
      y = Math.max(0, el.getBoundingClientRect().top + win.scrollY - barBottom() - 16 * zoom);
    }
    win.scrollTo({ top: y, behavior: smooth && !reduced.matches ? "smooth" : "auto" });
    if (focus) {
      const f = focusFor(id, el);
      if (f) f.focus({ preventScroll: true });
    }
    return true;
  }

  function focusFor(id, el) {
    if (!el) { const m = app.querySelector("main"); return m; }
    if (/^(input|textarea|select)$/i.test(el.tagName)) return el;
    if (id === "get") {           // the close's form: the cursor in Email (or the answer, once sent)
      const e = doc.getElementById("ce");
      if (e && !e.disabled) return e;
      return answerTitle(state.forms.c && state.forms.c.mount) || el;
    }
    if (el.tabIndex < 0 && !el.hasAttribute("tabindex")) el.tabIndex = -1;
    return el;
  }

  function clean(p) {
    p = p.replace(/\/index(\.html)?$/, "/").replace(/\.html$/, "");
    return p.length > 1 ? p.replace(/\/+$/, "") : p;
  }

  function onLink(e, a) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (a.target === "_blank" || a.hasAttribute("download")) return;
    let url;
    try { url = new URL(a.getAttribute("href"), location.href); } catch (err) { return; }
    if (url.origin !== location.origin) return;
    if (clean(url.pathname) === clean(location.pathname) && url.hash) {
      e.preventDefault();
      if (a.closest(".sg-menu")) closeMenu(false);
      const id = decodeURIComponent(url.hash.slice(1));
      if (jump(id, true, true)) history.pushState(null, "", location.pathname + location.search + (id === "top" ? "" : url.hash));
      return;
    }
    if (FORCE_PHONE && !url.searchParams.has("view")) {      // the phone view on a laptop stays on from page to page
      e.preventDefault();
      url.searchParams.set("view", "phone");
      location.href = url.href;
    }
  }

  // ---------------------------------------------------------------- the phone menu
  function menuEl() { return doc.getElementById("sg-menu"); }

  function setExpanded(open) {
    app.querySelectorAll(".sg-menu-open").forEach((b) => b.setAttribute("aria-expanded", open ? "true" : "false"));
  }

  function openMenu(btn) {
    const menu = menuEl();
    if (!menu) return;
    menuFrom = btn;
    menu.hidden = false;
    menu.scrollTop = 0;
    menu.classList.add("sg-in");
    root.classList.add("sg-lock");
    setExpanded(true);
    const close = menu.querySelector(".sg-menu-close");
    if (close) close.focus({ preventScroll: true });
  }

  function closeMenu(returnFocus) {
    const menu = menuEl();
    if (!menu || menu.hidden) return;
    menu.hidden = true;
    menu.classList.remove("sg-in");
    root.classList.remove("sg-lock");
    setExpanded(false);
    if (returnFocus && menuFrom && menuFrom.isConnected) menuFrom.focus({ preventScroll: true });
  }

  function trapTab(e) {
    const menu = menuEl();
    if (!menu || menu.hidden) return;
    const items = [...menu.querySelectorAll("a[href], button:not([disabled])")].filter((x) => x.offsetParent !== null);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (!menu.contains(doc.activeElement)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  // ---------------------------------------------------------------- the questions
  function toggleQuestion(btn) {
    const ans = doc.getElementById(btn.getAttribute("aria-controls"));
    if (!ans) return;
    flow(btn);
    const open = btn.getAttribute("aria-expanded") !== "true";
    btn.setAttribute("aria-expanded", open ? "true" : "false");
    ans.classList.toggle("sg-open", open);
  }

  /* The questions sit in a room of fixed height. Before a row first opens or closes, the room is turned into one that follows its
     words: the same top, the same room under the last row, so nothing moves; from then on it grows and shrinks. */
  function flow(btn) {
    let block = btn.closest("ul").parentElement;
    while (block && block.tagName !== "SECTION" && block.style.position !== "absolute") block = block.parentElement;
    if (!block || block.tagName === "SECTION" || block.dataset.sgFlow) return;
    const sec = block.closest("section");
    const H = sec ? parseFloat(sec.style.height) : 0;
    if (!H) return;
    const k = sec.getBoundingClientRect().height / H;
    const top = parseFloat(block.style.top) || 0;
    const inner = block.getBoundingClientRect().height / k;
    const holder = block.parentElement;          // the room, or its centred column
    block.dataset.sgFlow = "1";
    sec.style.height = "auto";
    holder.style.height = "auto";
    holder.style.paddingTop = top + "px";        // a padding moves what flows, not what floats (the banner keeps its place)
    holder.style.paddingBottom = Math.max(0, H - top - inner) + "px";
    block.style.position = "relative";
    block.style.top = "0px";
    for (const el of [sgRoot, pageRoot]) if (el && el.style.height) el.style.height = "auto";
  }

  // ---------------------------------------------------------------- templates of the forms' states
  function frag(name, uid) {
    const t = doc.getElementById(`t-${name.startsWith("verdict") ? "x" : dev()}-${name}`);
    const box = doc.createElement("template");
    box.innerHTML = uid ? t.innerHTML.split("_U_").join(uid) : t.innerHTML;
    return box.content;
  }

  /* What was typed goes into the answer as text (never as markup). Optional rows left empty are dropped. */
  function fill(node, vals) {
    for (const ul of node.querySelectorAll("ul")) {
      let dropped = false;
      for (const li of [...ul.children]) {
        const t = li.textContent;
        let gone = false;
        for (const k of ["PHONE", "ASK"]) if (t.includes(`%%${k}%%`) && !vals[k]) { li.remove(); dropped = gone = true; }
        if (!gone && t.includes("%%ASK%%") && li.lastElementChild) li.lastElementChild.classList.add("sg-clamp");   // a long question: two lines
      }
      if (dropped && ul.lastElementChild) ul.lastElementChild.style.boxShadow = "none";
    }
    const walk = doc.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const texts = [];
    while (walk.nextNode()) texts.push(walk.currentNode);
    for (const t of texts) if (t.data.includes("%%")) t.data = t.data.replace(/%%([A-Z]+)%%/g, (m, k) => (vals[k] == null ? "" : vals[k]));
  }

  function answerTitle(mount) {
    const p = mount && mount.querySelector('[role="status"] p');
    if (p) p.tabIndex = -1;
    return p;
  }

  function inValley(zip) {
    return DATA.valley.zips.includes(zip) || DATA.valley.prefixes.some((p) => zip.startsWith(p));
  }

  async function hash(s) {
    try {
      if (win.crypto && crypto.subtle) {
        const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
        return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
      }
    } catch (e) { /* fall through */ }
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761);
      h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
  }

  const later = (ms) => new Promise((r) => setTimeout(r, ms));

  /* Sending a form: StrollGrid's Google script (an Apps Script web app) answers {"ok": true} once the emails are out. Plain text, so
     the browser sends it without asking first; Google's answer is a redirect the browser follows. A form shows "Sending" for at
     least SEND_MIN, so the state doesn't flash; no answer within 20 s counts as not gone through. */
  const SEND = DATA.send || "";
  const SEND_MIN = 700;
  async function send(payload) {
    const ctl = win.AbortController ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), 20000) : 0;
    try {
      const r = await fetch(SEND, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(payload),
                                    redirect: "follow", signal: ctl ? ctl.signal : undefined });
      if (!r.ok) return false;
      const answer = await r.json();
      return !!(answer && answer.ok);
    } catch (e) {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  // ---------------------------------------------------------------- the Stroller's form: email and ZIP code
  function homeForm(uid) {
    return state.forms[uid] || (state.forms[uid] = { uid, st: "empty", v: { e: "", z: "" }, mount: null, note: null });
  }

  /* The states share one template per layout, which carries the hero's small line; in the states that show the line (not a message
     in its place) each form puts back its own. */
  const NOTED = ["empty", "sending"];
  function ownNote(f, scope) {
    const slot = scope.querySelector(".sh-slot");
    if (f.note && slot) slot.replaceWith(f.note.cloneNode(true));
  }

  function renderHome(f, focus) {
    if (!f.mount) return;
    const answered = ANSWERS.includes(f.st);
    if (answered) {
      const c = frag("hans-" + f.st);
      fill(c, { EMAIL: f.v.e, ZIP: f.v.z });
      f.mount.replaceChildren(c);
      if (focus) { const t = answerTitle(f.mount); if (t) t.focus(); }
    } else {
      const both = f.st === "error_both";
      const c = frag("hform-" + (both ? "error" : f.st), f.uid);
      if (both) {        // both wrong: both fields marked, the email's message in the note's place
        const z = frag("hform-error_zip", f.uid).getElementById(f.uid + "z").closest("label");
        c.getElementById(f.uid + "z").closest("label").replaceWith(z);
      }
      if (NOTED.includes(f.st)) ownNote(f, c);
      f.mount.replaceChildren(c);
      const form = f.mount.querySelector("form");
      const e = doc.getElementById(f.uid + "e"), z = doc.getElementById(f.uid + "z");
      form.noValidate = true;
      e.value = f.v.e;
      z.value = f.v.z;
      form.addEventListener("input", () => { f.v.e = e.value; f.v.z = z.value; recheckHome(f); });
      form.addEventListener("submit", (ev) => { ev.preventDefault(); submitHome(f); });
      if (focus) {
        const bad = f.st === "error" || both ? e : f.st === "error_zip" ? z : f.st === "failed" ? form.querySelector("button") : e;
        bad.focus();
      }
    }
    if (f.uid === "g") {          // on the hero, the answer takes the place of the form, its note and the ticks
      const ticks = app.querySelector('[data-sg="ticks"]');
      if (ticks) ticks.classList.toggle("sg-off", answered);
      // ... and of the owner's link under them when the card ends with its own link for restaurants (on the list, already on the
      // list): those cards end where the link stands, and under them a laptop window's edge would cut it
      const own = app.querySelector('[data-sg="owner"]');
      if (own) own.classList.toggle("sg-off", answered && !!f.mount.querySelector('a[href^="/venues"]'));
    }
  }

  /* Once a field is marked, its mark goes as soon as what is typed in it is whole: in place, so the field being typed in stays. */
  function recheckHome(f) {
    if (!["error", "error_zip", "error_both"].includes(f.st)) return;
    const had = { e: f.st !== "error_zip", z: f.st !== "error" };
    const now = { e: had.e && !EMAIL_RE.test(f.v.e.trim()), z: had.z && !ZIP_RE.test(f.v.z.trim()) };
    const next = now.e && now.z ? "error_both" : now.e ? "error" : now.z ? "error_zip" : "empty";
    if (next === f.st) return;
    for (const k of ["e", "z"]) {
      if (!had[k] || now[k]) continue;
      const input = doc.getElementById(f.uid + k);
      const ring = input.closest("label").firstElementChild;
      if (ring && ring.getAttribute("aria-hidden") === "true") ring.remove();
      input.removeAttribute("aria-invalid");
      input.removeAttribute("aria-describedby");
    }
    const slot = next === "empty" && f.note ? f.note.cloneNode(true) : frag("hform-" + (next === "error_both" ? "error" : next), f.uid).querySelector(".sh-slot");
    f.mount.querySelector(".sh-slot").replaceWith(slot);
    if (next === "empty") { const rule = doc.getElementById(f.uid + "e").closest("label").nextElementSibling; if (rule) rule.style.opacity = ""; }
    f.st = next;
  }

  async function submitHome(f) {
    if (f.st === "sending") return;
    const e = f.v.e.trim(), z = f.v.z.trim();
    const eOk = EMAIL_RE.test(e), zOk = ZIP_RE.test(z);
    if (!eOk || !zOk) {
      f.st = !eOk && !zOk ? "error_both" : !eOk ? "error" : "error_zip";
      return renderHome(f, true);
    }
    f.v.e = e;
    f.v.z = z;
    f.st = "sending";
    renderHome(f, false);
    const sendBtn = f.mount.querySelector("button");
    if (sendBtn) { sendBtn.tabIndex = -1; sendBtn.focus({ preventScroll: true }); }
    if (!SEND) {          // the demo: nothing is sent
      await later(1000);
      if (!navigator.onLine) { f.st = "failed"; return renderHome(f, true); }
      const h = await hash("email:" + e.toLowerCase());
      if (store.get(LIST).includes(h)) f.st = "dupe";
      else { f.st = inValley(z) ? "done" : "done_out"; store.add(LIST, h); }
    } else {
      const h = await hash("email:" + e.toLowerCase());
      const valley = inValley(z);
      if (store.get(LIST).includes(h)) {        // already sent from this browser: not sent again
        await later(SEND_MIN);
        f.st = "dupe";
      } else {
        const [ok] = await Promise.all([send({ form: "stroller", email: e, zip: z, where: valley ? "valley" : "outside", spot: f.uid === "g" ? "top" : "bottom" }),
                                        later(SEND_MIN)]);
        if (!ok) { f.st = "failed"; return renderHome(f, true); }
        f.st = valley ? "done" : "done_out";
        store.add(LIST, h);
      }
    }
    renderHome(f, true);
    applyListed();
  }

  // ---------------------------------------------------------------- the restaurant's form
  const V_FIELDS = ["n", "v", "e", "p", "q", "z"];

  function venueForm() {
    return state.forms.j || (state.forms.j = { uid: "j", st: "empty", errs: [], v: { n: "", v: "", e: "", p: "", q: "", z: "" }, mount: null, words: null });
  }

  function venueVals(f) {
    const v = f.v;
    return { NAME: v.n, FIRST: v.n.split(/\s+/)[0], VENUE: v.v, EMAIL: v.e, PHONE: v.p, ZIP: v.z, ASK: v.q };
  }

  function fieldBox(scope, k) {
    const el = scope.getElementById ? scope.getElementById("j" + k) : scope.querySelector("#j" + k);
    return el.parentElement.parentElement;
  }

  /* A long question in "What you sent" is cut to two lines, ending in an ellipsis inside its quotes. */
  function clampAsk(scope, ask) {
    const el = scope.querySelector(".sg-clamp");
    if (!el || el.scrollHeight <= el.clientHeight + 1) return;
    const cut = (n) => { el.textContent = "\u201c" + ask.slice(0, n).trimEnd() + "\u2026\u201d"; return el.scrollHeight <= el.clientHeight + 1; };
    let lo = 0, hi = ask.length;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (cut(mid)) lo = mid; else hi = mid - 1; }
    const space = ask.lastIndexOf(" ", lo);       // end on a whole word
    cut(space > lo * 0.6 ? space : lo);
  }

  function fixMessage(box, errs) {
    const span = box.lastElementChild;
    const proto = span.querySelector("a");
    span.replaceChildren(doc.createTextNode(DATA.fixHead[String(errs.length)] + " "));
    errs.forEach((k, i) => {
      if (i) span.append(i === errs.length - 1 ? " and " : ", ");
      const a = proto.cloneNode(false);
      a.setAttribute("href", "#j" + k);
      a.textContent = DATA.fix[k];
      span.append(a);
    });
    span.append(".");
  }

  function renderVenue(f, focus) {
    if (!f.mount) return;
    const answered = ANSWERS.includes(f.st);
    const words = f.st === "done_out" ? "done_out" : "empty";
    if (f.words && f.wordsState !== words) {      // outside the valley, the next steps give way to what is true there
      f.words.replaceChildren(frag("vwords-" + words));
      f.wordsState = words;
    }
    if (answered) {
      const c = frag("vans-" + f.st);
      fill(c, venueVals(f));
      f.mount.replaceChildren(c);
      clampAsk(f.mount, f.v.q);
      if (focus) { const t = answerTitle(f.mount); if (t) t.focus(); }
      return;
    }
    const c = frag("vform-" + (f.st === "error" ? "empty" : f.st));
    if (f.st === "error") {       // the fields to fix, each with its message, and the message about the whole form in the note's place
      const all = frag("vform-error_all");
      for (const k of f.errs) fieldBox(c, k).replaceWith(fieldBox(all, k));
      const box = all.querySelector("form").lastElementChild.firstElementChild.firstElementChild;
      fixMessage(box, f.errs);
      c.querySelector("form").lastElementChild.firstElementChild.replaceChildren(box);
    }
    if (f.st === "failed") fill(c, venueVals(f));
    f.mount.replaceChildren(c);
    const form = f.mount.querySelector("form");
    form.noValidate = true;
    for (const k of V_FIELDS) { const el = doc.getElementById("j" + k); if (el) el.value = f.v[k]; }
    form.addEventListener("input", () => { for (const k of V_FIELDS) { const el = doc.getElementById("j" + k); if (el) f.v[k] = el.value; } recheckVenue(f); });
    form.addEventListener("submit", (ev) => { ev.preventDefault(); submitVenue(f); });
    if (focus) {
      const el = f.st === "error" ? doc.getElementById("j" + f.errs[0]) : f.st === "failed" ? form.querySelector('button[type="submit"]') : doc.getElementById("jn");
      if (el) el.focus();
    }
  }

  const venueBad = (f, k) => (k === "n" ? !f.v.n.trim() : k === "v" ? !f.v.v.trim() : k === "e" ? !EMAIL_RE.test(f.v.e.trim()) : !ZIP_RE.test(f.v.z.trim()));

  function recheckVenue(f) {      // a field's mark goes once it is right; the message about the form follows
    if (f.st !== "error") return;
    const errs = f.errs.filter((k) => venueBad(f, k));
    if (errs.length === f.errs.length) return;
    const empty = frag("vform-empty");
    for (const k of f.errs) {
      if (errs.includes(k)) continue;
      const input = doc.getElementById("j" + k);
      input.setAttribute("style", empty.getElementById("j" + k).getAttribute("style"));
      input.removeAttribute("aria-invalid");
      input.removeAttribute("aria-describedby");
      fieldBox(doc, k).lastElementChild.replaceWith(fieldBox(empty, k).lastElementChild);
    }
    f.errs = errs;
    const slot = f.mount.querySelector("form").lastElementChild.firstElementChild;
    if (errs.length) fixMessage(slot.firstElementChild, errs);
    else { slot.replaceChildren(...empty.querySelector("form").lastElementChild.firstElementChild.childNodes); f.st = "empty"; }
  }

  async function submitVenue(f) {
    if (f.st === "sending") return;
    for (const k of V_FIELDS) f.v[k] = f.v[k].trim();
    const v = f.v, errs = [];
    if (!v.n) errs.push("n");
    if (!v.v) errs.push("v");
    if (!EMAIL_RE.test(v.e)) errs.push("e");
    if (!ZIP_RE.test(v.z)) errs.push("z");
    if (errs.length) { f.st = "error"; f.errs = errs; return renderVenue(f, true); }
    f.st = "sending";
    renderVenue(f, false);
    const sendBtn = f.mount.querySelector('button[type="submit"]');
    if (sendBtn) { sendBtn.tabIndex = -1; sendBtn.focus({ preventScroll: true }); }
    const h = await hash("venue:" + v.v.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + "|" + v.z);
    if (!SEND) {          // the demo: nothing is sent
      await later(1000);
      if (!navigator.onLine) { f.st = "failed"; return renderVenue(f, true); }
      if (store.get(VENUES).includes(h)) f.st = "dupe";
      else { f.st = inValley(v.z) ? "done" : "done_out"; store.add(VENUES, h); }
    } else if (store.get(VENUES).includes(h)) {        // already sent from this browser: not sent again
      await later(SEND_MIN);
      f.st = "dupe";
    } else {
      const valley = inValley(v.z);
      const [ok] = await Promise.all([send({ form: "restaurant", name: v.n, venue: v.v, email: v.e, phone: v.p, question: v.q, zip: v.z,
                                             where: valley ? "valley" : "outside" }), later(SEND_MIN)]);
      if (!ok) { f.st = "failed"; return renderVenue(f, true); }
      f.st = valley ? "done" : "done_out";
      store.add(VENUES, h);
    }
    renderVenue(f, true);
  }

  function changeIt(link) {      // "Not your email? Change it": the form again, with what was typed, the cursor in Email
    const f = Object.values(state.forms).find((x) => x.mount && x.mount.contains(link));
    if (!f) return;
    f.st = "empty";
    if (f.uid === "j") renderVenue(f, false);
    else renderHome(f, false);
    const e = doc.getElementById(f.uid + "e");
    if (e) e.focus();
  }

  // ---------------------------------------------------------------- the estimate: whole tables a month, so every line multiplies out
  const roundEven = (x) => {        // halves go to the even neighbour (50 a week is 216 a month)
    const f = Math.floor(x), d = x - f;
    return d > 0.5 ? f + 1 : d < 0.5 ? f : f % 2 === 0 ? f : f + 1;
  };
  const groups = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const money = (n) => (n < 0 ? "−$" + groups(-n) : "$" + groups(n));

  function numbers(tables, check, cost) {
    const month = roundEven(tables * 4.33);
    const sales = month * check, perks = month * cost;
    const even = check > cost ? Math.ceil(DATA.price / (check - cost)) : null;
    return { tables: month, sales, cost: perks, net: sales - perks - DATA.price, even };
  }

  const sg = (name) => app.querySelector(`[data-sg="${name}"]`);

  function setupEstimate() {
    const ids = ["ct", "cc", "cp"];
    const inputs = ids.map((id) => doc.getElementById(id));
    if (inputs.some((x) => !x)) return;
    if (state.est) inputs.forEach((x, i) => { x.value = state.est[i]; });
    inputs.forEach((x) => x.addEventListener("input", updateEstimate));
    updateEstimate();
  }

  function updateEstimate() {
    const [t, c, p] = ["ct", "cc", "cp"].map((id) => doc.getElementById(id));
    const tv = +t.value, cv = +c.value, pv = +p.value;
    state.est = [tv, cv, pv];
    const e = numbers(tv, cv, pv);
    for (const [el, text] of [[t, String(tv)], [c, money(cv)], [p, money(pv)]]) {
      const frac = (+el.value - +el.min) / (+el.max - +el.min);
      const pct = Math.round(frac * 1000) / 10;
      const out = app.querySelector(`output[for="${el.id}"]`);
      if (out) out.textContent = text;
      el.setAttribute("aria-valuetext", text);
      const fillEl = sg(el.id + "-fill"), thumb = sg(el.id + "-thumb");
      if (fillEl) fillEl.style.width = pct + "%";
      if (thumb) thumb.style.left = `calc(${pct}% - ${roundEven(28 * frac)}px)`;
    }
    const hint = sg("ct-hint");
    if (hint) hint.textContent = hint.textContent.replace(/[\d,]+/, groups(e.tables));
    const subS = sg("sales-sub"), subC = sg("cost-sub");
    if (subS) subS.textContent = subS.textContent.replace(/^[\d,]+/, groups(e.tables)).replace(/−?\$[\d,]+$/, money(cv));
    if (subC) subC.textContent = subC.textContent.replace(/^[\d,]+/, groups(e.tables)).replace(/−?\$[\d,]+$/, money(pv));
    const valS = sg("sales-val"), valC = sg("cost-val"), net = sg("net");
    if (valS) valS.textContent = money(e.sales);
    if (valC) valC.textContent = money(-e.cost);
    if (net) net.textContent = money(e.net);
    const verdict = sg("verdict");
    if (verdict) {
      const kind = e.net < 0 ? (e.even ? "low" : "none") : "ok";
      if (verdict.dataset.kind !== kind + e.even) {
        const c2 = frag("verdict-" + kind);
        fill(c2, { EVEN: e.even == null ? "" : String(e.even) });
        const next = c2.firstElementChild;
        next.dataset.kind = kind + e.even;
        verdict.replaceWith(next);
      }
    }
  }

  // ---------------------------------------------------------------- events
  doc.addEventListener("click", (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    const q = t.closest(".sg-q");
    if (q) return toggleQuestion(q);
    const mo = t.closest(".sg-menu-open");
    if (mo) return openMenu(mo);
    if (t.closest(".sg-menu-close")) return closeMenu(true);
    const ch = t.closest('[data-sg="change"]');
    if (ch) { e.preventDefault(); return changeIt(ch); }
    const fix = t.closest('a[href^="#j"]');
    if (fix && fix.closest('[role="alert"]')) {     // "Two things to fix": each names a field and takes you to it
      const field = doc.getElementById(fix.getAttribute("href").slice(1));
      if (field) { e.preventDefault(); field.focus(); return; }
    }
    const a = t.closest("a[href]");
    if (a) onLink(e, a);
  });

  doc.addEventListener("keydown", (e) => {
    const menu = menuEl();
    const open = menu && !menu.hidden;
    if (e.key === "Escape" && open) { e.preventDefault(); closeMenu(true); }
    else if (e.key === "Tab" && open) trapTab(e);
  });

  let ticking = false;
  win.addEventListener("scroll", () => {
    pinKick();
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => { ticking = false; compact(); contents(); if (win.visualViewport && win.visualViewport.scale > 1.01) fitPictures(false); });
  }, { passive: true });

  if (win.visualViewport) {        // a pinch: the pictures in view at the width they are now shown at, once the fingers rest
    let vvRest = 0;
    const onPinch = () => { clearTimeout(vvRest); vvRest = setTimeout(() => fitPictures(false), 150); };
    win.visualViewport.addEventListener("resize", onPinch);
    win.visualViewport.addEventListener("scroll", onPinch);
  }

  let resizing = false;
  win.addEventListener("resize", () => {
    if (resizing) return;
    resizing = true;
    requestAnimationFrame(() => {
      resizing = false;
      const m = wanted();
      if (m !== mode) mount(m);
      else { fit(); fitPictures(true); if (pinning()) { rangeBar(); drawBar(pinV, true); pinKick(); } }
      compact();
    });
  });

  win.addEventListener("pageshow", (e) => { if (e.persisted) pinSnap(); });
  win.addEventListener("popstate", () => { jump(decodeURIComponent(location.hash.slice(1)) || "top", true, false); });

  // ---------------------------------------------------------------- start
  mount(wanted());
  (doc.fonts && doc.fonts.ready ? doc.fonts.ready : Promise.resolve()).then(measureBar);
  {     // the first moments: a page opened scrolled (a reload, a link to a part) starts pinned without the animation
    const settled = () => setTimeout(() => { pinSnap(); booting = false; }, 300);
    if (doc.readyState === "complete") settled(); else win.addEventListener("load", settled, { once: true });
  }
  if (location.hash.length > 1) {
    const go = () => jump(decodeURIComponent(location.hash.slice(1)), false, false);
    go();      // again once the fonts are in and after the browser's own jump to the fragment, so the part ends clear of the bar
    (doc.fonts && doc.fonts.ready ? doc.fonts.ready : Promise.resolve()).then(() => requestAnimationFrame(go));
    if (doc.readyState !== "complete") win.addEventListener("load", () => requestAnimationFrame(go), { once: true });
  }
})();
