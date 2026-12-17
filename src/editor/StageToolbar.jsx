// Stage mode of the level builder (issue #42), the 2D side: replaces the
// level editor's toolbar while a special stage is being made.
// The strip along the bottom is the track unrolled: distance along it runs
// left to right, across it (round the tube, or side to side on the hill)
// runs top to bottom. Draw holes, crevasses, corkscrews, spikes, boulders and
// coins on it; the 3D view (StageEditor.jsx) rides to wherever the mouse is.
// The band along the top of the strip is the path: tube legs or terraces.
import { useEffect, useMemo, useRef, useState } from "react";
import useStage, { FEATURES, NEW_STAGES } from "./stageStore.js";
import useEditor from "./editorStore.js";
import { startFromLevel, newLevel } from "./actions.js";
import { LEVELS } from "../levels/index.js";
import { STAGE_DESIGNS, SURFACES, RAMP_LEN, BANK_W, buildTrack, setEditedStage, stageToJSON, validStage } from "../special/tracks.js";
import useGame from "../stores/useGame.jsx";

const TOOLS = [
  { id: "select", label: "Select / move", key: "V", icon: "➚" },
  { id: "area", label: "Hole / crevasse", key: "H", icon: "▭" },
  { id: "obstacle", label: "Spikes / boulder", key: "O", icon: "▲" },
  { id: "coin", label: "Coins", key: "C", icon: "◉" },
  { id: "screw", label: "Corkscrew (tube)", key: "S", icon: "➰", tube: true },
  { id: "erase", label: "Erase", key: "E", icon: "⌫" },
];
const HINT = {
  select: "Click to select · drag to move · click the path band for a leg / terrace · drag empty space to scroll",
  area: "Drag a box where the floor opens",
  obstacle: "Click to put one down",
  coin: "Click for a coin · drag for a line of them",
  screw: "Drag along the track: the tube turns a full circle over it (Shift: the other way)",
  erase: "Click something to remove it",
};

const BAND = 22; // path band (legs / terraces)
const SCREW_BAND = 14; // corkscrews (tube)
const COIN_EVERY = 3; // metres between coins in a dragged line
const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

// ------------------------------------------------------------------ actions
export const playStage = () => {
  const d = useStage.getState().design;
  try {
    setEditedStage(d);
  } catch (err) {
    window.alert(`This stage doesn't build: ${err.message}`);
    return;
  }
  useEditor.setState({ editing: false, stageTest: true });
  const g = useGame.getState();
  if (g.phase === "ready") g.start();
  g.enterSpecial("edited");
};
// back to the builder when a test run ends
useGame.subscribe(
  (s) => s.special,
  (special, was) => {
    if (!special && was && useEditor.getState().stageTest) useEditor.setState({ editing: true, stageTest: false });
  }
);

export const startFromStage = (id) => {
  const design = id.startsWith("new:") ? NEW_STAGES[id.slice(4)]() : STAGE_DESIGNS[id];
  if (!design) return;
  useStage.getState().replace(design, id);
  useEditor.getState().setMode("stage");
};

const loadText = (text) => {
  try {
    useStage.getState().replace(validStage(JSON.parse(text)), "file");
  } catch (err) {
    window.alert(`Couldn't load that stage: ${err.message}`);
  }
};
const openFile = () => {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.onchange = () => input.files[0]?.text().then(loadText);
  input.click();
};
const download = () => {
  const d = useStage.getState().design;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([stageToJSON(d)], { type: "application/json" }));
  a.download = `${d.kind}-stage.json`;
  a.click();
  URL.revokeObjectURL(a.href);
};

// ------------------------------------------------------------------ bits
function Num({ value, onChange, step = 0.1, min, max, unit }) {
  const [text, setText] = useState(String(value ?? ""));
  useEffect(() => setText(String(value ?? "")), [value]);
  return (
    <span className="st-num">
      <input
        type="number"
        value={text}
        step={step}
        min={min}
        max={max}
        onChange={(e) => {
          setText(e.target.value);
          const v = parseFloat(e.target.value);
          if (Number.isFinite(v)) onChange(v);
        }}
      />
      {unit && <span className="st-unit">{unit}</span>}
    </span>
  );
}
const Row = ({ label, children }) => (
  <label className="st-row">
    <span>{label}</span>
    {children}
  </label>
);

// The path as distances along the track: legs (scaled to the track's real
// length) or terraces
const pathSegments = (design, track) => track.sections.map(([a, b]) => [a, b]);

// A leg's or terrace's floor surface: a level block's look, or the default
function SurfacePick({ list, i, value }) {
  return (
    <Row label="surface">
      <select value={value ?? ""} onChange={(e) => useStage.getState().setField(list, i, "surface", e.target.value || undefined)}>
        <option value="">{list === "legs" ? "chequer (default)" : "grass (default)"}</option>
        {Object.entries(SURFACES).map(([k, v]) => <option key={k} value={k}>{v.label ?? k}</option>)}
      </select>
    </Row>
  );
}

// ------------------------------------------------------------------ the strip
function Strip({ design, track }) {
  const canvas = useRef();
  const wrap = useRef();
  const [size, setSize] = useState({ w: 800, h: 200 });
  const [scroll, setScroll] = useState({ s0: -5, ppm: 4 }); // left edge (m), pixels per metre
  const [drag, setDrag] = useState(null); // what the mouse is doing
  const [hover, setHover] = useState(null);
  const tool = useStage((s) => s.tool);
  const selected = useStage((s) => s.selected);
  const st = useStage.getState;
  const tube = design.kind === "tube";
  const W = design.width ?? 9;
  const walls = !tube && design.terraces.some((t) => t.walls);

  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(wrap.current);
    return () => ro.disconnect();
  }, []);

  // strip <-> track
  const top = BAND + (tube ? SCREW_BAND : 0) + 4;
  const laneH = size.h - top - 6;
  const side = W / 2 + (walls ? BANK_W : 0) + 0.5; // (banks show either side of the lane)
  const xMin = tube ? -180 : -side, xMax = tube ? 180 : side;
  const toPx = (s, x) => [(s - scroll.s0) * scroll.ppm, top + ((x - xMin) / (xMax - xMin)) * laneH];
  const toTrack = (px, py) => [scroll.s0 + px / scroll.ppm, xMin + ((py - top) / laneH) * (xMax - xMin)];
  const segments = useMemo(() => pathSegments(design, track), [design, track]);

  // what's under the mouse: [list, i] — coins first (they're small)
  const hit = (px, py) => {
    if (py < BAND) {
      const [s] = toTrack(px, py);
      const i = segments.findIndex(([a, b]) => s >= a && s < b);
      return i >= 0 ? { list: tube ? "legs" : "terraces", i } : null;
    }
    if (tube && py < BAND + SCREW_BAND) {
      const [s] = toTrack(px, py);
      const i = (design.screws ?? []).findIndex(([a, b]) => s >= Math.min(a, b) && s <= Math.max(a, b));
      return i >= 0 ? { list: "screws", i } : null;
    }
    const near = (list, r) => {
      const rows = design[list] ?? [];
      for (let i = rows.length - 1; i >= 0; i--) {
        const [x, y] = toPx(rows[i][0], rows[i][1]);
        if (Math.hypot(x - px, y - py) < r) return { list, i };
      }
      return null;
    };
    const area = tube ? "holes" : "pits";
    const box = (design[area] ?? []).findIndex(([s0, s1, x0, x1]) => {
      const [a, b] = toPx(Math.min(s0, s1), Math.min(x0, x1)), [c, d] = toPx(Math.max(s0, s1), Math.max(x0, x1));
      return px >= a - 2 && px <= c + 2 && py >= b - 2 && py <= d + 2;
    });
    return near("coins", 7) ?? near(tube ? "spikes" : "boulders", 9) ?? (box >= 0 ? { list: area, i: box } : null);
  };

  // ---- draw
  useEffect(() => {
    const cv = canvas.current;
    const dpr = window.devicePixelRatio || 1;
    cv.width = size.w * dpr;
    cv.height = size.h * dpr;
    const g = cv.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, size.w, size.h);
    const L = track.length;
    const [x0] = toPx(0, 0), [x1] = toPx(L, 0);
    // lane
    g.fillStyle = tube ? "#2a1a10" : "#1d2a18";
    g.fillRect(x0, top, x1 - x0, laneH);
    if (tube) {
      // floor and walls: a stripe each 90°
      [[-180, "#3a2416"], [-90, "#4a2e1a"], [0, "#6b3e1e"], [90, "#4a2e1a"]].forEach(([a, c]) => {
        const [, ya] = toPx(0, a), [, yb] = toPx(0, a + 90);
        g.fillStyle = c;
        g.fillRect(x0, ya, x1 - x0, yb - ya);
      });
      g.fillStyle = "#e8641e";
      g.fillRect(x0, toPx(0, 0)[1] - 1, x1 - x0, 2);
      g.fillStyle = "#7aa6a1";
      g.font = "10px Share Tech Mono, monospace";
      [["roof", -170], ["wall", -95], ["floor", 5], ["wall", 85]].forEach(([t, a]) => g.fillText(t, Math.max(4, x0 + 4), toPx(0, a)[1] + 10));
    } else {
      const [, ya] = toPx(0, -W / 2), [, yb] = toPx(0, W / 2);
      g.fillStyle = "#4f7a33";
      g.fillRect(x0, ya, x1 - x0, yb - ya);
      g.fillStyle = "#7d9a5a";
      g.fillRect(x0, toPx(0, 0)[1] - 0.5, x1 - x0, 1);
      track.terraces.forEach((t) => {
        const [xa] = toPx(t.a, 0), [xb] = toPx(t.b, 0);
        // wall banks: stone either side
        if (t.walls) {
          g.fillStyle = "#8d826f";
          g.fillRect(xa, toPx(0, -W / 2 - BANK_W)[1], xb - xa, toPx(0, -W / 2)[1] - toPx(0, -W / 2 - BANK_W)[1]);
          g.fillRect(xa, toPx(0, W / 2)[1], xb - xa, toPx(0, W / 2 + BANK_W)[1] - toPx(0, W / 2)[1]);
        }
        // ramp: planks rising to the drop
        if (t.ramp > 0) {
          const [xr] = toPx(t.b - RAMP_LEN, 0);
          const grad = g.createLinearGradient(xr, 0, xb, 0);
          grad.addColorStop(0, "rgba(181,121,61,0.3)");
          grad.addColorStop(1, "rgba(181,121,61,0.95)");
          g.fillStyle = grad;
          g.fillRect(xr, ya, xb - xr, yb - ya);
        }
      });
    }
    // metre ticks
    g.fillStyle = "rgba(255,255,255,0.35)";
    g.font = "10px Share Tech Mono, monospace";
    const every = scroll.ppm > 6 ? 10 : scroll.ppm > 2 ? 50 : 100;
    for (let s = Math.ceil(scroll.s0 / every) * every; s < scroll.s0 + size.w / scroll.ppm; s += every) {
      const [x] = toPx(s, 0);
      g.fillRect(x, top, 1, 5);
      g.fillText(`${s}m`, x + 2, top + 13);
    }
    // path band: legs / terraces, with their turn / drop
    segments.forEach(([a, b], i) => {
      const [xa] = toPx(a, 0), [xb] = toPx(b, 0);
      if (xb < 0 || xa > size.w) return;
      const sel = selected?.list === (tube ? "legs" : "terraces") && selected.i === i;
      g.fillStyle = sel ? "rgba(253,224,71,0.45)" : i % 2 ? "rgba(45,212,191,0.18)" : "rgba(45,212,191,0.3)";
      g.fillRect(xa, 0, xb - xa - 1, BAND);
      g.fillStyle = "#e6f2f1";
      const row = tube ? design.legs[i] : design.terraces[i];
      const label = (tube ? `${round(row.turn ?? 0, 0)}° ↓${round(row.drop ?? 0, 1)}` : `${round(row.length, 0)}m ↓${round(row.drop, 1)}`) +
        (row.ramp ? ` ⟋${round(row.ramp, 1)}` : "") + (row.walls ? " ⊔" : "") + (row.surface ? ` ${SURFACES[row.surface]?.label ?? row.surface}` : "");
      if (xb - xa > 46) g.fillText(label, xa + 4, 15);
      if (!tube && i < segments.length - 1) {
        g.fillStyle = "rgba(0,0,0,0.55)"; // the drop: a dark edge across the lane
        g.fillRect(xb - 2, top, 3, laneH);
      }
    });
    // corkscrews
    if (tube) {
      (design.screws ?? []).forEach(([a, b, dir], i) => {
        const [xa] = toPx(Math.min(a, b), 0), [xb] = toPx(Math.max(a, b), 0);
        const sel = selected?.list === "screws" && selected.i === i;
        g.fillStyle = sel ? "#fde047" : "#a78bfa";
        g.fillRect(xa, BAND + 2, xb - xa, SCREW_BAND - 4);
        g.fillStyle = "#14101f";
        g.fillText(dir < 0 ? "⟲" : "⟳", xa + 3, BAND + 11);
      });
    }
    // holes / crevasses
    (design[tube ? "holes" : "pits"] ?? []).forEach(([s0, s1, a0, a1], i) => {
      const [xa, ya] = toPx(Math.min(s0, s1), Math.min(a0, a1)), [xb, yb] = toPx(Math.max(s0, s1), Math.max(a0, a1));
      const sel = selected?.list === (tube ? "holes" : "pits") && selected.i === i;
      g.fillStyle = "#05080a";
      g.fillRect(xa, ya, xb - xa, yb - ya);
      g.strokeStyle = sel ? "#fde047" : "#ffd400";
      g.lineWidth = sel ? 2 : 1;
      g.setLineDash(sel ? [] : [4, 3]);
      g.strokeRect(xa, ya, xb - xa, yb - ya);
      g.setLineDash([]);
    });
    // spikes / boulders
    (design[tube ? "spikes" : "boulders"] ?? []).forEach(([s, x], i) => {
      const [px, py] = toPx(s, x);
      const sel = selected?.list === (tube ? "spikes" : "boulders") && selected.i === i;
      g.fillStyle = sel ? "#fde047" : tube ? "#ef4444" : "#a8977f";
      g.beginPath();
      if (tube) { g.moveTo(px, py - 7); g.lineTo(px + 6, py + 5); g.lineTo(px - 6, py + 5); }
      else g.arc(px, py, Math.max(4, 0.9 * scroll.ppm * 0.5), 0, Math.PI * 2);
      g.fill();
    });
    // coins (higher ones are paler)
    (design.coins ?? []).forEach(([s, x, y = 0.15], i) => {
      const [px, py] = toPx(s, x);
      const sel = selected?.list === "coins" && selected.i === i;
      g.fillStyle = sel ? "#fde047" : y > 0.6 ? "#fff1a8" : "#ffc93c";
      g.beginPath();
      g.arc(px, py, sel ? 4.5 : 3, 0, Math.PI * 2);
      g.fill();
    });
    // the finish
    g.fillStyle = "#fff";
    g.fillRect(x1 - 1, top, 2, laneH);
    // what a drag will make
    if (drag?.kind === "area" || drag?.kind === "screw") {
      const [ax, ay] = toPx(drag.from[0], drag.from[1]), [bx, by] = toPx(drag.to[0], drag.to[1]);
      g.strokeStyle = "#fde047";
      g.setLineDash([4, 3]);
      if (drag.kind === "area") g.strokeRect(Math.min(ax, bx), Math.min(ay, by), Math.abs(bx - ax), Math.abs(by - ay));
      else g.strokeRect(Math.min(ax, bx), BAND + 2, Math.abs(bx - ax), SCREW_BAND - 4);
      g.setLineDash([]);
    }
    if (drag?.kind === "coins") {
      g.fillStyle = "rgba(255,201,60,0.7)";
      coinLine(drag.from, drag.to).forEach(([s, x]) => {
        const [px, py] = toPx(s, x);
        g.beginPath();
        g.arc(px, py, 3, 0, Math.PI * 2);
        g.fill();
      });
    }
    // the cursor
    if (hover) {
      g.fillStyle = "rgba(45,212,191,0.8)";
      g.fillRect(hover[0], 0, 1, size.h);
    }
  }); // every render: cheap, and always in step

  const coinLine = (a, b) => {
    const n = Math.max(1, Math.round(Math.abs(b[0] - a[0]) / COIN_EVERY));
    return Array.from({ length: n + 1 }, (_, k) => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  };
  const clampX = (x) => Math.max(tube ? -180 : -W / 2, Math.min(tube ? 180 : W / 2, x));
  const local = (e) => {
    const r = canvas.current.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  // ---- mouse
  const down = (e) => {
    const [px, py] = local(e);
    const [s, x] = toTrack(px, py);
    const at = [round(s, 1), round(clampX(x), tube ? 0 : 2)];
    // the bands along the top are the path and the corkscrews: only the
    // select tool (and the corkscrew tool) work there
    const inBands = py < top - 4;
    if (inBands && tool !== "select" && tool !== "screw" && tool !== "erase") return;
    if (tool === "select") {
      const h = hit(px, py);
      st().select(h);
      if (h && h.list !== "legs" && h.list !== "terraces") {
        st().beginStroke();
        setDrag({ kind: "move", start: [s, x], row: [...design[h.list][h.i]], sel: h });
      } else setDrag({ kind: "pan", px, s0: scroll.s0 });
    } else if (tool === "erase") {
      const h = hit(px, py);
      if (h) {
        st().select(h);
        st().removeSelected();
      }
    } else if (tool === "obstacle") st().add(tube ? "spikes" : "boulders", at);
    else if (tool === "area") setDrag({ kind: "area", from: at, to: at });
    else if (tool === "coin") setDrag({ kind: "coins", from: at, to: at });
    else if (tool === "screw" && tube) setDrag({ kind: "screw", from: at, to: at, dir: e.shiftKey ? -1 : 1 });
  };
  const move = (e) => {
    const [px, py] = local(e);
    const [s, x] = toTrack(px, py);
    setHover([px, py]);
    st().setCursor(Math.max(0, Math.min(track.length, s)));
    if (!drag) return;
    if (drag.kind === "pan") setScroll((v) => ({ ...v, s0: drag.s0 - (px - drag.px) / scroll.ppm }));
    else if (drag.kind === "move") {
      const ds = s - drag.start[0], dx = x - drag.start[1];
      const r = drag.row;
      const { list, i } = drag.sel;
      st().edit((d) => {
        const row = d[list][i];
        if (list === "holes" || list === "pits") {
          row[0] = round(r[0] + ds, 1); row[1] = round(r[1] + ds, 1);
          const dd = tube ? Math.round(dx) : round(dx, 2);
          row[2] = round(r[2] + dd, 2); row[3] = round(r[3] + dd, 2);
        } else if (list === "screws") {
          row[0] = round(r[0] + ds, 1); row[1] = round(r[1] + ds, 1);
        } else {
          row[0] = round(r[0] + ds, 1);
          row[1] = round(clampX(r[1] + dx), tube ? 0 : 2);
        }
      });
    } else setDrag({ ...drag, to: [round(s, 1), round(clampX(x), tube ? 0 : 2)] });
  };
  const up = () => {
    if (!drag) return;
    const { kind, from, to } = drag;
    if (kind === "area") {
      const s0 = Math.min(from[0], to[0]), s1 = Math.max(from[0], to[0]);
      const a0 = Math.min(from[1], to[1]), a1 = Math.max(from[1], to[1]);
      const minS = 1.5, minX = tube ? 20 : 1;
      st().add(tube ? "holes" : "pits", [s0, Math.max(s1, s0 + minS), a1 - a0 < minX ? round(a0 - minX / 2, 2) : a0, a1 - a0 < minX ? round(a0 + minX / 2, 2) : a1]);
    } else if (kind === "coins") {
      const line = Math.abs(to[0] - from[0]) < 1.5 ? [from] : coinLine(from, to);
      st().edit((d) => {
        d.coins ??= [];
        line.forEach(([s, x]) => d.coins.push([round(s, 1), round(x, tube ? 0 : 2), 0.15]));
      }, { selected: { list: "coins", i: design.coins?.length ?? 0 } });
    } else if (kind === "screw") {
      const a = Math.min(from[0], to[0]), b = Math.max(from[0], to[0]);
      if (b - a > 10) st().add("screws", [a, b, drag.dir]);
    }
    st().endStroke();
    setDrag(null);
  };
  // wheel: scroll along; Ctrl / ⌘ (or a pinch): zoom round the mouse
  useEffect(() => {
    const cv = canvas.current;
    const onWheel = (e) => {
      e.preventDefault();
      const [px] = local(e);
      setScroll((v) => {
        if (e.ctrlKey || e.metaKey) {
          const ppm = Math.max(0.6, Math.min(40, v.ppm * Math.exp(-e.deltaY * 0.01)));
          const s = v.s0 + px / v.ppm;
          return { ppm, s0: s - px / ppm };
        }
        return { ...v, s0: v.s0 + (e.deltaX + e.deltaY) / v.ppm };
      });
    };
    cv.addEventListener("wheel", onWheel, { passive: false });
    return () => cv.removeEventListener("wheel", onWheel);
  }, []);

  return (
    <div className="st-strip" ref={wrap}>
      <canvas
        ref={canvas}
        style={{ width: size.w, height: size.h, cursor: tool === "select" ? (drag?.kind === "pan" ? "grabbing" : "default") : "crosshair" }}
        onMouseDown={down}
        onMouseMove={move}
        onMouseUp={up}
        onMouseLeave={() => { up(); setHover(null); }}
      />
      <div className="st-zoom">
        <button onClick={() => setScroll((v) => ({ ...v, ppm: Math.min(40, v.ppm * 1.4) }))}>＋</button>
        <button onClick={() => setScroll((v) => ({ ...v, ppm: Math.max(0.6, v.ppm / 1.4) }))}>－</button>
        <button onClick={() => setScroll({ s0: -5, ppm: Math.max(0.6, (size.w - 20) / (track.length + 10)) })} title="See the whole track">⤢</button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ inspector
function Inspector({ design, track }) {
  const selected = useStage((s) => s.selected);
  const st = useStage.getState;
  const tube = design.kind === "tube";
  const features = FEATURES[design.kind];
  const row = selected && design[selected.list]?.[selected.i];

  let sel = null;
  if (row && features[selected.list]) {
    const f = features[selected.list];
    sel = (
      <>
        <div className="ed-sub">{f.label}</div>
        {f.fields.map(([name, unit], k) => (
          <Row key={k} label={name}>
            <Num value={row[k] ?? (selected.list === "coins" && k === 2 ? 0.15 : 0)} unit={unit} step={unit === "°" ? 5 : 0.5} onChange={(v) => st().setField(selected.list, selected.i, k, v)} />
          </Row>
        ))}
        <button onClick={() => st().removeSelected()}>Delete</button>
      </>
    );
  } else if (row && selected.list === "legs") {
    sel = (
      <>
        <div className="ed-sub">Leg {selected.i + 1} of {design.legs.length}</div>
        <Row label="turn"><Num value={row.turn ?? 0} unit="°" step={5} onChange={(v) => st().setField("legs", selected.i, "turn", v)} /></Row>
        <Row label="drop"><Num value={row.drop ?? 0} unit="m" step={0.5} onChange={(v) => st().setField("legs", selected.i, "drop", v)} /></Row>
        <SurfacePick list="legs" i={selected.i} value={row.surface} />
        <div className="st-buttons">
          <button onClick={() => st().duplicate("legs", selected.i)}>Copy after</button>
          <button onClick={() => st().removeSelected()} disabled={design.legs.length < 2}>Delete</button>
        </div>
      </>
    );
  } else if (row && selected.list === "terraces") {
    sel = (
      <>
        <div className="ed-sub">Terrace {selected.i + 1} of {design.terraces.length}</div>
        <Row label="length"><Num value={row.length} unit="m" step={1} min={4} onChange={(v) => v >= 4 && st().setField("terraces", selected.i, "length", v)} /></Row>
        <Row label="drop at end"><Num value={row.drop} unit="m" step={0.5} min={0} onChange={(v) => st().setField("terraces", selected.i, "drop", Math.max(0, v))} /></Row>
        <Row label="ramp (0 = none)"><Num value={row.ramp ?? 0} unit="m" step={0.25} min={0} max={3} onChange={(v) => st().setField("terraces", selected.i, "ramp", v > 0 ? Math.min(3, v) : undefined)} /></Row>
        <Row label="wall ride">
          <input type="checkbox" checked={!!row.walls} onChange={(e) => st().setField("terraces", selected.i, "walls", e.target.checked || undefined)} />
        </Row>
        <SurfacePick list="terraces" i={selected.i} value={row.surface} />
        <div className="st-buttons">
          <button onClick={() => st().duplicate("terraces", selected.i)}>Copy after</button>
          <button onClick={() => st().removeSelected()} disabled={design.terraces.length < 2}>Delete</button>
        </div>
      </>
    );
  }

  return (
    <div className="ed-panel st-panel">
      <div className="ed-head">{tube ? "Tube run" : "Downhill"}</div>
      <Row label="name"><input className="st-text" value={design.name ?? ""} onChange={(e) => st().setStage("name", e.target.value)} /></Row>
      <div className="st-facts">
        {Math.round(track.length)} m · {track.coins.length} coins · target {track.target}
      </div>
      <Row label="coins to clear"><Num value={Math.round((design.target ?? 0.5) * 100)} unit="%" step={5} min={0} max={100} onChange={(v) => st().setStage("target", Math.max(0, Math.min(1, v / 100)))} /></Row>
      <Row label="start speed"><Num value={design.start?.speed} unit="m/s" step={1} onChange={(v) => st().setStart("speed", v)} /></Row>
      <Row label="top speed"><Num value={design.start?.max} unit="m/s" step={1} onChange={(v) => st().setStart("max", v)} /></Row>
      <Row label="steering"><Num value={design.steer} unit="m/s" step={0.5} onChange={(v) => st().setStage("steer", v)} /></Row>
      {tube ? (
        <>
          <Row label="tube radius"><Num value={design.radius} unit="m" step={0.25} min={1.5} onChange={(v) => v >= 1.5 && st().setStage("radius", v)} /></Row>
          <Row label="leg length"><Num value={design.legLength} unit="m" step={2} min={6} onChange={(v) => v >= 6 && st().setStage("legLength", v)} /></Row>
        </>
      ) : (
        <>
          <Row label="width"><Num value={design.width} unit="m" step={1} min={3} onChange={(v) => v >= 3 && st().setStage("width", v)} /></Row>
          <Row label="tilt"><Num value={design.tilt} step={0.01} min={0} onChange={(v) => st().setStage("tilt", Math.max(0, v))} /></Row>
        </>
      )}
      <div className="ed-head">Path</div>
      <div className="st-help">Click a {tube ? "leg" : "terrace"} in the band along the top of the strip.</div>
      <button onClick={() => st().edit((d) => { (tube ? d.legs : d.terraces).push(tube ? { turn: 0, drop: 5 } : { length: 24, drop: 3 }); })}>
        + {tube ? "leg" : "terrace"} at the end
      </button>
      <div className="ed-head">Selected</div>
      {sel ?? <div className="st-help">Nothing selected.</div>}
    </div>
  );
}

// ------------------------------------------------------------------ toolbar
export default function StageToolbar() {
  const design = useStage((s) => s.design);
  const tool = useStage((s) => s.tool);
  const view = useStage((s) => s.view);
  const canUndo = useStage((s) => s.past.length > 0);
  const canRedo = useStage((s) => s.future.length > 0);
  const st = useStage.getState;
  const last = useRef(null);
  const track = useMemo(() => {
    try {
      last.current = buildTrack(design);
    } catch {
      /* keep the last one that built */
    }
    return last.current;
  }, [design]);
  const tube = design.kind === "tube";
  const tools = TOOLS.filter((t) => !t.tube || tube);

  // keys: tools, undo / redo, delete
  useEffect(() => {
    const onKey = (e) => {
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target?.tagName ?? "")) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.code === "KeyZ") {
        e.preventDefault();
        if (e.shiftKey) st().redo();
        else st().undo();
        return;
      }
      if (mod) return;
      if (e.code === "Delete" || e.code === "Backspace") return st().removeSelected();
      const t = tools.find((t) => `Key${t.key}` === e.code);
      if (t) st().setTool(t.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tools]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!track) return null;
  return (
    <div className="ed-ui st-ui">
      <div className="ed-top">
        <span className="ed-title">STAGE EDITOR</span>
        <button disabled={!canUndo} onClick={() => st().undo()} title="Undo (⌘Z)">↶ Undo</button>
        <button disabled={!canRedo} onClick={() => st().redo()} title="Redo (⇧⌘Z)">↷ Redo</button>
        <span className="ed-sep" />
        <span className="ed-label">View</span>
        <button className={view === "ride" ? "on" : ""} onClick={() => st().setView("ride")} title="Ride the track where the mouse is on the strip">Ride</button>
        <button className={view === "overview" ? "on" : ""} onClick={() => st().setView("overview")} title="See the whole stage (drag to orbit)">Overview</button>
        <span className="ed-sep" />
        <button className="ed-play" onClick={playStage} title="Play the stage, then come back here">▶ Play</button>
        <span className="ed-grow" />
        <select value="" onChange={(e) => {
          const v = e.target.value;
          e.target.value = "";
          if (v.startsWith("level:")) {
            useEditor.getState().setMode("level");
            if (v === "level:new") newLevel();
            else startFromLevel(v.slice(6));
          } else startFromStage(v);
        }} title="Start from a stage or a level">
          <option value="" disabled>Start from…</option>
          <optgroup label="Special stages">
            <option value="tube">Tube Run</option>
            <option value="downhill">Downhill Race</option>
            <option value="new:tube">New tube run</option>
            <option value="new:downhill">New downhill</option>
          </optgroup>
          <optgroup label="Levels">
            <option value="level:new">New blank level</option>
            {Object.entries(LEVELS).filter(([id]) => id !== "edited").map(([id, l]) => (
              <option key={id} value={`level:${id}`}>{l.name ?? id}</option>
            ))}
          </optgroup>
        </select>
        <button onClick={() => useEditor.getState().setMode("level")} title="Back to the level you were building">Level ↩</button>
        <button onClick={openFile}>Open…</button>
        <button onClick={() => { const t = window.prompt("Paste stage JSON"); if (t) loadText(t); }}>Paste</button>
        <button onClick={download}>Save</button>
        <button onClick={() => navigator.clipboard?.writeText(stageToJSON(design))}>Copy JSON</button>
        <button className="ed-exit" onClick={() => { useEditor.getState().setEditing(false); useGame.getState().loadLevel(useGame.getState().levelId); }} title="Back to the game (`)">✕ Exit</button>
      </div>

      <div className="ed-tools">
        {tools.map((t) => (
          <button key={t.id} className={tool === t.id ? "on" : ""} onClick={() => st().setTool(t.id)} title={`${t.label} (${t.key})`}>
            <span className="ed-icon">{t.icon}</span>
            <span className="ed-key">{t.key}</span>
          </button>
        ))}
      </div>

      <Inspector design={design} track={track} />
      <Strip design={design} track={track} />

      <div className="ed-status">
        <span className="ed-tool-name">{tools.find((t) => t.id === tool)?.label}</span>
        <span>{HINT[tool]}</span>
        <span className="ed-grow" />
        <span>Gates: give a block the “Edited stage” aspect to lead here</span>
      </div>
    </div>
  );
}
