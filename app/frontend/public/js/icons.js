export function createLineSvg(kind, size = 24) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");

  const paths = {
    ledger: [
      { tag: "path", d: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" },
      { tag: "polyline", points: "14 2 14 8 20 8" },
      { tag: "line", x1: "8", y1: "13", x2: "16", y2: "13" },
      { tag: "line", x1: "8", y1: "17", x2: "13", y2: "17" },
    ],
    search: [
      { tag: "circle", cx: "11", cy: "11", r: "8" },
      { tag: "line", x1: "21", y1: "21", x2: "16.65", y2: "16.65" },
    ],
    shield: [
      { tag: "path", d: "M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3z" },
      { tag: "path", d: "M9 12l2 2 4-4" },
    ],
  };

  for (const spec of paths[kind] || paths.ledger) {
    const el = document.createElementNS(ns, spec.tag);
    for (const [k, v] of Object.entries(spec)) {
      if (k !== "tag") el.setAttribute(k, v);
    }
    svg.appendChild(el);
  }
  return svg;
}
