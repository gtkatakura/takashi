/* Artifact kit behaviours. Each one is opt-in by markup; nothing runs without its hook. */
(() => {
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  };
  const page = location.pathname;

  // Theme: <button class="theme-btn" data-theme-toggle>
  const root = document.documentElement;
  const saved = store.get("theme");
  if (saved) root.dataset.theme = saved;
  $$("[data-theme-toggle]").forEach((b) => b.addEventListener("click", () => {
    const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    root.dataset.theme = dark ? "light" : "dark";
    store.set("theme", root.dataset.theme);
  }));

  // Stack tables on mobile: fill data-l from the header cells.
  $$("table.stack").forEach((t) => {
    const heads = $$("thead th", t).map((th) => th.textContent.trim());
    $$("tbody tr", t).forEach((tr) => [...tr.cells].forEach((td, i) => td.dataset.l ??= heads[i] ?? ""));
  });

  // Sortable: <th aria-sort="none"><button class="sort">Col</button></th>; numbers sort by data-v or text.
  $$("th > button.sort").forEach((btn) => btn.addEventListener("click", () => {
    const th = btn.parentElement, table = th.closest("table"), body = table.tBodies[0];
    const i = [...th.parentElement.children].indexOf(th);
    const dir = th.getAttribute("aria-sort") === "ascending" ? "descending" : "ascending";
    $$("th[aria-sort]", table).forEach((x) => x.setAttribute("aria-sort", "none"));
    th.setAttribute("aria-sort", dir);
    const key = (tr) => { const c = tr.cells[i]; const v = c?.dataset.v ?? c?.textContent.trim() ?? ""; const n = parseFloat(v.replace(/[^\d.-]/g, "")); return isNaN(n) ? v.toLowerCase() : n; };
    const rows = [...body.rows].sort((a, b) => { const x = key(a), y = key(b); return (x > y) - (x < y); });
    if (dir === "descending") rows.reverse();
    body.append(...rows);
  }));

  // Filter chips: <div class="chips" data-filter="#list"> <button class="chip" data-f="all|tag">
  // Items carry data-tags="a b". Search: <input class="search" data-search="#list">.
  const applyFilter = (list) => {
    const chip = list._chip ?? "all", q = (list._q ?? "").toLowerCase();
    let shown = 0;
    $$("[data-tags]", list).forEach((el) => {
      const ok = (chip === "all" || el.dataset.tags.split(" ").includes(chip)) && (!q || el.textContent.toLowerCase().includes(q));
      el.hidden = !ok; shown += ok;
    });
    const out = document.querySelector(`[data-count-for="#${list.id}"]`);
    if (out) out.textContent = shown;
  };
  $$("[data-filter]").forEach((bar) => {
    const list = document.querySelector(bar.dataset.filter);
    $$(".chip[data-f]", bar).forEach((c) => {
      c.setAttribute("aria-pressed", String(c.dataset.f === "all"));
      const n = c.dataset.f === "all" ? $$("[data-tags]", list).length : $$(`[data-tags~="${c.dataset.f}"]`, list).length;
      c.insertAdjacentHTML("beforeend", ` <span class="n">${n}</span>`);
      c.addEventListener("click", () => {
        $$(".chip[data-f]", bar).forEach((x) => x.setAttribute("aria-pressed", String(x === c)));
        list._chip = c.dataset.f; applyFilter(list);
      });
    });
  });
  $$("[data-search]").forEach((inp) => {
    const list = document.querySelector(inp.dataset.search);
    inp.addEventListener("input", () => { list._q = inp.value; applyFilter(list); });
  });

  // Segmented control: <div class="seg" data-seg="name"><button data-v="x">; toggles [data-show-name] blocks.
  $$("[data-seg]").forEach((seg) => {
    const name = seg.dataset.seg, btns = $$("button[data-v]", seg);
    const pick = (v) => {
      btns.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === v)));
      $$(`[data-show-${name}]`).forEach((el) => (el.hidden = el.getAttribute(`data-show-${name}`) !== v));
    };
    btns.forEach((b) => b.addEventListener("click", () => pick(b.dataset.v)));
    pick(btns.find((b) => b.getAttribute("aria-pressed") === "true")?.dataset.v ?? btns[0]?.dataset.v);
  });

  // Tabs with hash routing: [role=tab][aria-controls] inside [role=tablist].
  $$("[role=tablist]").forEach((list) => {
    const tabs = $$("[role=tab]", list);
    const show = (tab, push) => {
      tabs.forEach((t) => {
        const on = t === tab;
        t.setAttribute("aria-selected", String(on)); t.tabIndex = on ? 0 : -1;
        document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
      });
      if (push) history.replaceState(null, "", "#" + tab.getAttribute("aria-controls"));
    };
    tabs.forEach((t, i) => {
      t.addEventListener("click", () => show(t, true));
      t.addEventListener("keydown", (e) => {
        const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (d) { const n = tabs[(i + d + tabs.length) % tabs.length]; n.focus(); show(n, true); }
      });
    });
    const fromHash = tabs.find((t) => "#" + t.getAttribute("aria-controls") === location.hash);
    show(fromHash ?? tabs[0], false);
  });

  // Copy: every <pre> gets a button; [data-copy="#id"] copies that element's data-md or text.
  $$("pre").forEach((pre) => {
    const b = Object.assign(document.createElement("button"), { className: "copy-btn", textContent: "copiar" });
    b.addEventListener("click", () => navigator.clipboard.writeText(pre.innerText.replace(/copiar$/, "").trim()).then(() => { b.textContent = "copiado"; setTimeout(() => (b.textContent = "copiar"), 1200); }));
    pre.append(b);
  });
  $$("[data-copy]").forEach((b) => b.addEventListener("click", () => {
    const el = document.querySelector(b.dataset.copy);
    navigator.clipboard.writeText(el.dataset.md ?? el.innerText).then(() => { const t = b.textContent; b.textContent = "copiado"; setTimeout(() => (b.textContent = t), 1200); });
  }));

  // Checklists persist per page: <input type="checkbox" data-keep="id">.
  $$("input[data-keep]").forEach((c) => {
    const k = `${page}#${c.dataset.keep}`;
    c.checked = store.get(k) === "1";
    c.addEventListener("change", () => store.set(k, c.checked ? "1" : "0"));
  });

  // Lightbox: any img[data-zoom]; arrows move within the page's zoomable images.
  const zoom = $$("img[data-zoom]");
  if (zoom.length) {
    const dlg = document.createElement("dialog"); dlg.className = "lightbox";
    const img = document.createElement("img"); dlg.append(img); document.body.append(dlg);
    let at = 0;
    const open = (i) => { at = (i + zoom.length) % zoom.length; img.src = zoom[at].currentSrc || zoom[at].src; img.alt = zoom[at].alt; if (!dlg.open) dlg.showModal(); };
    zoom.forEach((z, i) => { z.style.cursor = "zoom-in"; z.addEventListener("click", () => open(i)); });
    dlg.addEventListener("click", () => dlg.close());
    dlg.addEventListener("keydown", (e) => { if (e.key === "ArrowRight") open(at + 1); if (e.key === "ArrowLeft") open(at - 1); });
  }

  // Scroll-spy for nav/toc anchors.
  const links = $$(".topbar nav a[href^='#'], .toc a[href^='#']");
  const targets = links.map((a) => document.querySelector(a.getAttribute("href"))).filter(Boolean);
  if (targets.length && "IntersectionObserver" in window) {
    const io = new IntersectionObserver((es) => es.forEach((e) => {
      if (!e.isIntersecting) return;
      links.forEach((a) => a.toggleAttribute("aria-current", a.getAttribute("href") === "#" + e.target.id));
    }), { rootMargin: "-30% 0px -60% 0px" });
    targets.forEach((t) => io.observe(t));
  }
})();
