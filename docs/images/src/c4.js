/*
 * Tiny C4 renderer: absolute-positioned boxes + SVG lines, from a spec with explicit coordinates (CSS px).
 *   C4.render({ width, height, title, boundaries, nodes, notes, edges })
 * node  { id, type: person|system|container|component|external|db|table, x, y, w, h, title, kind, desc, list, cols, browser, ext }
 * edge  { path: [point, ...], label, sub, at: [x, y], w, dashed }   point = [x, y] or "nodeId.side[+-offset]" (side t|b|l|r)
 * After rendering, window.C4_PROBLEMS lists overlapping labels, labels over boxes and text that overflows its box.
 */
(function () {
  const NS = "http://www.w3.org/2000/svg";
  const el = (tag, cls, parent) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (parent) parent.appendChild(e);
    return e;
  };
  const svgEl = (tag, attrs, parent) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (parent) parent.appendChild(e);
    return e;
  };
  /** text with `code` spans: "CALL `sp_*`" → CALL <code>sp_*</code>, never innerHTML */
  const rich = (parent, text) => {
    String(text).split(/(`[^`]+`)/).forEach((part) => {
      if (part.startsWith("`") && part.endsWith("`") && part.length > 1) el("code", "", parent).textContent = part.slice(1, -1);
      else if (part) parent.appendChild(document.createTextNode(part));
    });
  };
  const lines = (parent, text) => {
    String(text).split("\n").forEach((l, i) => {
      if (i) el("br", "", parent);
      rich(parent, l);
    });
  };

  const KIND = {
    person: "Person",
    system: "Software System",
    external: "Software System",
  };

  function render(spec) {
    const root = document.getElementById("diagram");
    root.style.width = spec.width + "px";
    root.style.height = spec.height + "px";
    const byId = {};
    spec.nodes.forEach((n) => (byId[n.id] = n));

    const under = svgEl("svg", { class: "layer", width: spec.width, height: spec.height }, root);

    if (spec.title) {
      const t = el("div", "title", root);
      t.textContent = spec.title;
      if (spec.subtitle) el("small", "", t).textContent = spec.subtitle;
    }

    // boundaries (dashed, label bottom-left)
    for (const b of spec.boundaries || []) {
      const group = b.group === true;
      svgEl("rect", {
        x: b.x, y: b.y, width: b.w, height: b.h, rx: group ? 12 : 16,
        fill: b.fill || "none", stroke: group ? "#9a9a9a" : "var(--boundary)", "stroke-width": group ? 1.6 : 2,
        "stroke-dasharray": group ? "8 6" : "12 7",
      }, under);
      const l = el("div", "blabel" + (group ? " group" : ""), root);
      l.style.left = (b.labelX ?? b.x + 16) + "px";
      l.style.bottom = spec.height - (b.y + b.h) + 12 + "px";
      el("b", "", l).textContent = b.title;
      if (b.kind) el("span", "", l).textContent = b.kind;
      l.dataset.check = "label";
    }

    // nodes
    for (const n of spec.nodes) {
      const box = el("div", "", root);
      box.style.left = n.x + "px";
      box.style.top = n.y + "px";
      box.style.width = n.w + "px";
      box.style.height = n.h + "px";
      box.style.position = "absolute";
      box.dataset.node = n.id;
      let text;
      if (n.type === "person" || n.type === "db") {
        const s = svgEl("svg", { class: "shape", width: n.w, height: n.h, viewBox: `0 0 ${n.w} ${n.h}` }, box);
        text = el("div", "node", box);
        text.style.position = "absolute";
        text.style.left = "0";
        text.style.right = "0";
        if (n.type === "person") {
          const fill = n.ext ? "var(--external)" : "var(--person)";
          const line = n.ext ? "var(--external-line)" : "var(--person-line)";
          const d = Math.min(n.w * 0.42, n.h * 0.46);
          const top = d * 0.62;
          const bh = n.h - top;
          svgEl("rect", { x: 1, y: top, width: n.w - 2, height: bh - 1, rx: Math.min(64, bh * 0.36), fill, stroke: line, "stroke-width": 1.5 }, s);
          svgEl("circle", { cx: n.w / 2, cy: d / 2 + 1, r: d / 2, fill, stroke: line, "stroke-width": 1.5 }, s);
          text.style.top = top + d * 0.42 + "px";
          text.style.bottom = "6px";
          text.style.padding = "0 18px";
        } else {
          const ry = n.ry || 16;
          const fill = n.alt === false ? "var(--container)" : "var(--container-alt)";
          const line = n.alt === false ? "var(--container-line)" : "var(--container-alt-line)";
          const w = n.w - 2;
          svgEl("path", {
            d: `M1 ${ry} A ${w / 2} ${ry} 0 0 1 ${n.w - 1} ${ry} V ${n.h - ry - 1} A ${w / 2} ${ry} 0 0 1 1 ${n.h - ry - 1} Z`,
            fill, stroke: line, "stroke-width": 1.5,
          }, s);
          svgEl("path", { d: `M1 ${ry} A ${w / 2} ${ry} 0 0 0 ${n.w - 1} ${ry}`, fill: "none", stroke: line, "stroke-width": 1.5 }, s);
          text.style.top = ry * 2 + 2 + "px";
          text.style.bottom = ry + 4 + "px";
        }
      } else {
        text = box;
        const cls = n.type === "table" ? "component table" : n.type;
        box.className = "node rect " + cls + (n.browser ? " browser" : "");
        if (n.browser) {
          [0, 1, 2].forEach((i) => {
            const dot = el("i", "", box);
            dot.style.right = 12 + i * 16 + "px";
          });
        }
      }
      text.dataset.fit = n.id;
      const t = el("div", "t", text);
      lines(t, n.title);
      const kind = n.kind === undefined ? KIND[n.type] : n.kind;
      if (kind) lines(el("div", "k", text), `[${kind}]`);
      if (n.desc) {
        const d = el("div", "d" + (n.mono ? " mono" : ""), text);
        if (n.descSize) d.style.fontSize = n.descSize + "px";
        lines(d, n.desc);
      }
      if (n.list) {
        const l = el("div", "list", text);
        if (n.cols) l.style.setProperty("--cols", n.cols);
        n.list.forEach((item) => (el("div", "", l).textContent = item));
      }
      if (n.align) text.style.justifyContent = n.align;
    }

    if (spec.legend) legend(root, spec.legend);

    // notes
    for (const nt of spec.notes || []) {
      const d = el("div", "note", root);
      Object.assign(d.style, { left: nt.x + "px", top: nt.y + "px", width: nt.w + "px" });
      if (nt.h) d.style.height = nt.h + "px";
      if (nt.head) el("b", "", d).textContent = nt.head;
      if (nt.head) el("br", "", d);
      lines(d, nt.text);
      d.dataset.check = "note";
      d.dataset.fit = "note";
    }

    // edges
    const over = svgEl("svg", { class: "layer", width: spec.width, height: spec.height }, root);
    const defs = svgEl("defs", {}, over);
    const marker = svgEl("marker", { id: "arrow", viewBox: "0 0 12 12", refX: 11, refY: 6, markerWidth: 11, markerHeight: 11, orient: "auto-start-reverse", markerUnits: "userSpaceOnUse" }, defs);
    svgEl("path", { d: "M0 0 L12 6 L0 12 Z", fill: "var(--line)" }, marker);

    const pt = (p) => {
      if (Array.isArray(p)) return p;
      const m = /^([\w-]+)\.([tblr])([+-]\d+)?$/.exec(p);
      if (!m) throw new Error("bad point " + p);
      const n = byId[m[1]];
      if (!n) throw new Error("no node " + m[1]);
      const off = m[3] ? Number(m[3]) : 0;
      const cx = n.x + n.w / 2 + off;
      const cy = n.y + n.h / 2 + off;
      // persons and cylinders: start/stop on the visible outline, not the bounding box corners
      if (m[2] === "t") return [cx, n.y + (n.type === "db" ? 0 : 0)];
      if (m[2] === "b") return [cx, n.y + n.h];
      if (m[2] === "l") return [n.x, cy];
      return [n.x + n.w, cy];
    };

    for (const e of spec.edges) {
      const pts = e.path.map(pt);
      svgEl("polyline", {
        points: pts.map((p) => p.join(",")).join(" "),
        fill: "none", stroke: "var(--line)", "stroke-width": 1.6,
        "stroke-dasharray": e.dashed ? "7 5" : "none",
        "marker-end": e.noArrow ? "" : "url(#arrow)",
        "marker-start": e.both ? "url(#arrow)" : "",
      }, over);
      if (!e.label) continue;
      let at = e.at;
      if (!at) {
        // midpoint along the polyline
        const seg = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
        let half = seg.reduce((a, b) => a + b, 0) / 2;
        for (let i = 0; i < seg.length; i++) {
          if (half <= seg[i]) {
            const f = half / seg[i];
            at = [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f];
            break;
          }
          half -= seg[i];
        }
      }
      const l = el("div", "label", root);
      l.style.left = at[0] + "px";
      l.style.top = at[1] + "px";
      l.style.maxWidth = (e.w || 230) + "px";
      if (e.w) l.style.width = e.w + "px";
      lines(l, e.label);
      if (e.sub) lines(el("em", "", l), e.sub);
      l.dataset.check = "edge";
    }

    window.C4_PROBLEMS = check(root);
  }

  /**
   * The key: { x, y, w, cols, items: [{ type, text }] }, type = person | system | external | container | db |
   * component | library | boundary | arrow | note. One small sample per element type, drawn like the diagram's own.
   */
  function legend(root, lg) {
    const box = el("div", "legend", root);
    Object.assign(box.style, { left: lg.x + "px", top: lg.y + "px", width: lg.w + "px" });
    el("div", "legend__t", box).textContent = "Key";
    const grid = el("div", "legend__grid", box);
    grid.style.gridTemplateColumns = `repeat(${lg.cols || 1}, minmax(0, 1fr))`;
    for (const it of lg.items) {
      const row = el("div", "legend__row", grid);
      const sw = el("span", "sw sw--" + it.type, row);
      const W = 52, H = 32;
      if (it.type === "person" || it.type === "db" || it.type === "arrow") {
        const s = svgEl("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, sw);
        if (it.type === "person") {
          svgEl("rect", { x: 9, y: 12, width: 34, height: 19, rx: 8, fill: "var(--person)", stroke: "var(--person-line)" }, s);
          svgEl("circle", { cx: 26, cy: 9, r: 8, fill: "var(--person)", stroke: "var(--person-line)" }, s);
        } else if (it.type === "db") {
          svgEl("path", { d: "M8 6 A 18 5 0 0 1 44 6 V 26 A 18 5 0 0 1 8 26 Z", fill: "var(--container-alt)", stroke: "var(--container-alt-line)" }, s);
          svgEl("path", { d: "M8 6 A 18 5 0 0 0 44 6", fill: "none", stroke: "var(--container-alt-line)" }, s);
        } else {
          svgEl("line", { x1: 4, y1: 16, x2: 44, y2: 16, stroke: "var(--line)", "stroke-width": 1.6 }, s);
          svgEl("path", { d: "M38 10 L48 16 L38 22 Z", fill: "var(--line)" }, s);
        }
      }
      lines(el("span", "legend__x", row), it.text);
    }
    box.dataset.check = "legend";
  }

  function check(root) {
    const problems = [];
    const rb = root.getBoundingClientRect();
    const rect = (e) => e.getBoundingClientRect();
    const hit = (a, b, pad = 0) => a.left < b.right - pad && b.left < a.right - pad && a.top < b.bottom - pad && b.top < a.bottom - pad;
    const labels = [...root.querySelectorAll("[data-check]")];
    const nodes = [...root.querySelectorAll("[data-node]")];
    labels.forEach((a, i) => {
      const ra = rect(a);
      if (ra.left < rb.left || ra.right > rb.right || ra.top < rb.top || ra.bottom > rb.bottom) problems.push(`outside canvas: "${a.textContent.slice(0, 40)}"`);
      labels.slice(i + 1).forEach((b) => {
        if (hit(ra, rect(b), 1)) problems.push(`labels overlap: "${a.textContent.slice(0, 30)}" / "${b.textContent.slice(0, 30)}"`);
      });
      nodes.forEach((n) => {
          if (hit(ra, rect(n), 1)) problems.push(`label over box ${n.dataset.node}: "${a.textContent.slice(0, 40)}"`);
        });
    });
    nodes.forEach((n, i) => {
      const r = rect(n);
      if (r.right > rb.right + 0.5 || r.bottom > rb.bottom + 0.5) problems.push(`box outside canvas: ${n.dataset.node}`);
      nodes.slice(i + 1).forEach((m) => {
        if (hit(r, rect(m), 0)) problems.push(`boxes overlap: ${n.dataset.node} / ${m.dataset.node}`);
      });
    });
    root.querySelectorAll("[data-fit]").forEach((t) => {
      if (t.scrollHeight > t.clientHeight + 1 || t.scrollWidth > t.clientWidth + 1)
        problems.push(`text overflows ${t.dataset.fit}: ${t.scrollWidth}x${t.scrollHeight} in ${t.clientWidth}x${t.clientHeight}`);
    });
    return problems;
  }

  window.C4 = { render };
})();
