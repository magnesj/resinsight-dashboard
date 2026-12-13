"use strict";

const SVG_NS = "http://www.w3.org/2000/svg";
const WIDTH = 320;
const HEIGHT = 140;
const PAD = { left: 52, right: 10, top: 10, bottom: 22 };

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === "class") node.className = value;
    else node.setAttribute(key, value);
  }
  for (const child of children) {
    if (child != null) node.append(child);
  }
  return node;
}

function svg(tag, attrs = {}, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  for (const child of children) node.append(child);
  return node;
}

function isHttps(url) {
  return /^https:\/\//.test(url || "");
}

function formatDay(iso) {
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}`;
}

function formatValue(value, unit) {
  if (unit === "s") {
    if (value === 0) return "0";
    if (value >= 1) return `${value.toFixed(2)} s`;
    if (value >= 0.001) return `${(value * 1000).toFixed(1)} ms`;
    return `${(value * 1e6).toFixed(0)} µs`;
  }
  return `${Number(value.toPrecision(4))} ${unit || ""}`.trim();
}

// One series per metric: [{timestamp, value, commit, url}] in time order
function seriesByMetric(points) {
  const metrics = new Map();
  for (const point of points) {
    for (const [id, m] of Object.entries(point.metrics || {})) {
      if (!metrics.has(id)) metrics.set(id, { unit: m.unit, points: [] });
      metrics.get(id).points.push({ timestamp: point.timestamp, value: m.value, commit: point.commit, url: point.url });
    }
  }
  return metrics;
}

function chart(series) {
  const pts = series.points;
  const times = pts.map((p) => new Date(p.timestamp).getTime());
  const values = pts.map((p) => p.value);
  const tMin = Math.min(...times);
  const tMax = Math.max(...times);
  const vMin = 0;
  // Zero-based so run-to-run noise is not blown up into apparent trends
  const vMax = Math.max(...values) * 1.1 || 1;

  const x = (t) => PAD.left + (tMax === tMin ? (WIDTH - PAD.left - PAD.right) / 2 : ((t - tMin) / (tMax - tMin)) * (WIDTH - PAD.left - PAD.right));
  const y = (v) => HEIGHT - PAD.bottom - ((v - vMin) / (vMax - vMin)) * (HEIGHT - PAD.top - PAD.bottom);

  const root = svg("svg", { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, class: "chart", role: "img" });
  for (const v of [vMin, vMax]) {
    root.append(svg("line", { x1: PAD.left, x2: WIDTH - PAD.right, y1: y(v), y2: y(v), class: "grid" }));
    const label = svg("text", { x: PAD.left - 4, y: y(v) + 3, class: "axis", "text-anchor": "end" });
    label.textContent = formatValue(v, series.unit);
    root.append(label);
  }
  const first = svg("text", { x: PAD.left, y: HEIGHT - 6, class: "axis" });
  first.textContent = formatDay(times[0]);
  root.append(first);
  if (tMax !== tMin) {
    const last = svg("text", { x: WIDTH - PAD.right, y: HEIGHT - 6, class: "axis", "text-anchor": "end" });
    last.textContent = formatDay(tMax);
    root.append(last);
  }

  if (pts.length > 1) {
    root.append(svg("polyline", { class: "line", points: pts.map((p, i) => `${x(times[i]).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ") }));
  }
  pts.forEach((p, i) => {
    const tip = svg("title");
    tip.textContent = `${new Date(p.timestamp).toLocaleString()}\n${formatValue(p.value, series.unit)}\ncommit ${p.commit}`;
    const dot = svg("circle", { cx: x(times[i]).toFixed(1), cy: y(p.value).toFixed(1), r: 3, class: "point" }, tip);
    if (isHttps(p.url)) {
      const a = svg("a", { href: p.url, target: "_blank", rel: "noopener" }, dot);
      root.append(a);
    } else {
      root.append(dot);
    }
  });
  return root;
}

function metricCard(id, series) {
  const latest = series.points[series.points.length - 1];
  const previous = series.points[series.points.length - 2];
  let change = "";
  if (previous && previous.value > 0) {
    const pct = ((latest.value - previous.value) / previous.value) * 100;
    change = ` (${pct >= 0 ? "+" : ""}${pct.toFixed(1)} % vs previous run)`;
  }
  const [test, ...rest] = id.split(":");
  return el("div", { class: "card" },
    el("h3", {}, rest.join(":") || test),
    el("div", { class: "muted metric-test" }, rest.length ? test : ""),
    el("div", { class: "muted" }, `Latest ${formatValue(latest.value, series.unit)}${change}`),
    chart(series));
}

async function main() {
  let history;
  try {
    const response = await fetch("data/perf-history.json", { cache: "no-cache" });
    if (!response.ok) throw new Error(response.statusText);
    history = await response.json();
  } catch (error) {
    document.getElementById("summary").textContent = "No performance history available yet";
    return;
  }

  const points = history.points || [];
  const metrics = seriesByMetric(points);
  document.getElementById("summary").textContent = `${metrics.size} metrics · ${points.length} runs`;
  if (history.generated_at) document.getElementById("updated").textContent = `Updated ${new Date(history.generated_at).toLocaleString()}`;

  const container = document.getElementById("charts");
  for (const id of [...metrics.keys()].sort()) container.append(metricCard(id, metrics.get(id)));
}

main();
