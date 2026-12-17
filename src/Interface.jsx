import { useEffect, useRef, useState } from "react";
import { H } from "./health.js";
import useGame, { BALLS, playerTracker, ROUND_SECONDS } from "./stores/useGame.jsx";
import { useSpecialHud } from "./special/SpecialStage.jsx";
import { SPECIAL_LABELS } from "./special/tracks.js";
import LevelReview from "./LevelReview.jsx";
import { AFTER } from "./deaths.js";
import useEditor from "./editor/editorStore.js";
import EditorToolbar from "./editor/EditorToolbar.jsx";
import StageToolbar from "./editor/StageToolbar.jsx";

// ------------------------------------------------------------------ panels

function Panel({ label, className = "", children }) {
  return (
    <div className={`hud-panel ${className}`}>
      <span className="hud-corner tl" />
      <span className="hud-corner br" />
      {label && <div className="hud-label">{label}</div>}
      {children}
    </div>
  );
}

const pad = (n, width) => String(n).padStart(width, "0");

function Timer() {
  const phase = useGame((state) => state.phase);
  const [left, setLeft] = useState(ROUND_SECONDS);
  // rations put seconds back on the clock (#31)
  const timeAdded = useGame((state) => state.timeAdded);
  const lastAdded = useRef(0);
  useEffect(() => {
    const d = timeAdded - lastAdded.current;
    lastAdded.current = timeAdded;
    if (d > 0) setLeft((s) => s + d);
  }, [timeAdded]);

  useEffect(() => {
    if (phase === "ready") setLeft(ROUND_SECONDS);
    if (phase !== "playing") return;
    const id = setInterval(() => {
      setLeft((s) => {
        if (useGame.getState().special) return s; // the clock stops in a special stage (#42)
        if (s <= 1) {
          clearInterval(id);
          useGame.getState().end();
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [phase]);

  const low = left <= 20 && phase === "playing";
  return (
    <Panel label="Time" className={`hud-time ${low ? "low" : ""}`}>
      <div className="hud-value big">
        {Math.floor(left / 60)}:{pad(left % 60, 2)}
      </div>
      <div className="hud-bar">
        <div style={{ width: `${(left / ROUND_SECONDS) * 100}%` }} />
      </div>
    </Panel>
  );
}

// Weapon-select style: small slots for the others, a large slot for the
// current ball. Q / E cycle, 1-4 pick, or click.
function PlayerSelect() {
  const ball = useGame((state) => state.ball);
  const setBall = useGame((state) => state.setBall);
  const cycleBall = useGame((state) => state.cycleBall);
  const [flash, setFlash] = useState(0);

  useEffect(() => {
    const onKey = (e) => {
      if (e.repeat) return;
      if (e.code === "KeyQ") cycleBall(-1);
      else if (e.code === "KeyE") cycleBall(1);
      else if (/^Digit[1-4]$/.test(e.code)) setBall(BALLS[Number(e.code.slice(5)) - 1]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cycleBall, setBall]);

  useEffect(() => setFlash((f) => f + 1), [ball]);

  return (
    <Panel label="Player" className="hud-select">
      <div className="hud-select-row">
        <div className="hud-slots">
          {BALLS.map((b, i) => (
            <button
              key={b}
              className={`hud-slot ${b === ball ? "active" : ""}`}
              onClick={() => setBall(b)}
              title={b}
            >
              <img src={`./hud/ball-${b}.png`} alt={b} draggable={false} />
              <span className="hud-slot-key">{i + 1}</span>
            </button>
          ))}
        </div>
        <div className="hud-current" key={flash}>
          <img src={`./hud/ball-${ball}.png`} alt={ball} draggable={false} />
        </div>
      </div>
      <div className="hud-select-name">
        <span className="hud-hint">Q</span>
        {ball}
        <span className="hud-hint">E</span>
      </div>
    </Panel>
  );
}

function Secrets() {
  const found = useGame((state) => state.secretsFound);
  // keys count as secrets (issue #16)
  const total = useGame((state) => state.levelBlocks.filter((b) => b[3] === "secret" || b[3] === "key").length);
  return (
    <Panel label="Secrets" className="hud-secrets">
      <div className="hud-value">
        {pad(found, 2)}
        <span className="hud-dim"> / {pad(total, 2)}</span>
      </div>
    </Panel>
  );
}

function Points() {
  const points = useGame((state) => state.points);
  return (
    <Panel label="Points" className="hud-points">
      <div className="hud-value big">{pad(points, 6)}</div>
    </Panel>
  );
}

// Generic prize glyphs (placeholders until the real prize items exist)
const PRIZE_ICONS = [
  <path key="0" d="M12 2 22 12 12 22 2 12Z" />,
  <path key="1" d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7-6.2-3.7-6.2 3.7 1.6-7L2 9.2l7.1-.6Z" />,
  <circle key="2" cx="12" cy="12" r="9" />,
  <path key="3" d="M12 3 22 20H2Z" />,
  <path key="4" d="M7 3h10l5 9-5 9H7l-5-9Z" />,
];

function Prizes() {
  const prizes = useGame((state) => state.prizes);
  const keysFound = useGame((state) => state.keysFound);
  const keysTotal = useGame((state) => state.levelBlocks.filter((b) => b[3] === "key").length);
  return (
    <Panel label="Level prizes" className="hud-prizes">
      <div className="hud-prize-row">
        {prizes.map((got, i) => (
          <svg key={i} viewBox="0 0 24 24" className={`hud-prize ${got ? "got" : ""}`}>
            {PRIZE_ICONS[i % PRIZE_ICONS.length]}
          </svg>
        ))}
      </div>
      <div className="hud-keys">
        Keys <b>{keysFound}</b>
        <span className="hud-dim"> / {keysTotal}</span>
      </div>
    </Panel>
  );
}

// Health bar and active ration effects (issue #31), plus the red vignette
// that pulses at critical health and flashes when the ball is hurt
function Health() {
  const health = useGame((state) => state.health);
  const effects = useGame((state) => state.effects);
  const hitAt = useGame((state) => state.hitAt);
  const [, tick] = useState(0);
  const [hit, setHit] = useState(false);
  useEffect(() => {
    if (!hitAt) return;
    setHit(true);
    const id = setTimeout(() => setHit(false), 120);
    return () => clearTimeout(id);
  }, [hitAt]);
  // count the effects down once a second
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const t = performance.now() / 1000;
  const active = Object.entries(effects).filter(([, until]) => until > t);
  const state = health < H.critical ? "critical" : health < H.weak ? "weak" : "";
  return (
    <>
      <div className={`hud-vignette ${state === "critical" ? "critical" : ""} ${hit ? "hit" : ""}`} />
      <Panel label="Health" className={`hud-health ${state}`}>
        <div className="hud-value big">{pad(Math.round(health), 3)}</div>
        <div className="bar"><div className="fill" style={{ width: `${health}%` }} /></div>
        {active.length > 0 && (
          <div className="effects">
            {active.map(([name, until]) => `${name === "steady" ? "STEADY" : "HIGH"} ${Math.ceil(until - t)}s`).join(" · ")}
          </div>
        )}
      </Panel>
    </>
  );
}

// Rounds left (issues #29, #30): shown once a supply crate has been opened
function Ammo() {
  const gun = useGame((state) => state.gun);
  const ammo = useGame((state) => state.ammo);
  const holstered = useGame((state) => state.holstered);
  const dropped = useGame((state) => !!state.droppedGun);
  const [bump, setBump] = useState(0);
  useEffect(() => setBump((b) => b + 1), [ammo]);
  if (!gun && !dropped && ammo === 0) return null;
  const label = gun ? (holstered ? "Rifle · slung (H)" : "Rifle") : dropped ? "Rifle dropped" : "Ammo";
  return (
    <Panel label={label} className={`hud-ammo ${ammo === 0 ? "empty" : ""} ${holstered || dropped ? "slung" : ""}`}>
      <div key={bump} className="hud-value big hud-pop">
        {pad(ammo, 2)}
        <span className="hud-dim"> rds</span>
      </div>
    </Panel>
  );
}

// Top-down map of the level around the player, redrawn every frame.
function Map() {
  const canvas = useRef();
  const blocks = useGame((state) => state.levelBlocks);

  useEffect(() => {
    const c = canvas.current;
    const ctx = c.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    const size = 132;
    c.width = c.height = size * dpr;
    ctx.scale(dpr, dpr);
    const cell = 9; // px per block
    let raf;

    const draw = () => {
      const { x: px, y: py, z: pz, fx, fz } = playerTracker;
      ctx.clearRect(0, 0, size, size);

      // grid
      ctx.strokeStyle = "rgba(13, 148, 136, 0.12)";
      ctx.lineWidth = 1;
      for (let i = 0; i <= size; i += cell) {
        ctx.beginPath(); ctx.moveTo(i + 0.5, 0); ctx.lineTo(i + 0.5, size); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, i + 0.5); ctx.lineTo(size, i + 0.5); ctx.stroke();
      }

      // blocks: brighter when on the player's level
      for (const [bx, by, bz, type, , , opts] of blocks) {
        const sx = size / 2 + (bx - px) * cell;
        const sy = size / 2 + (bz - pz) * cell;
        if (sx < -cell || sy < -cell || sx > size + cell || sy > size + cell) continue;
        const near = Math.abs(by + 1 - py) < 0.5;
        ctx.fillStyle =
          opts?.drop ? "rgba(176, 138, 82, 0.95)"
          : type === "key" ? "rgba(234, 88, 12, 0.95)"
          : type === "end" ? "rgba(250, 204, 21, 0.95)"
          : near ? "rgba(13, 148, 136, 0.75)" : "rgba(13, 148, 136, 0.25)";
        ctx.fillRect(sx - cell / 2 + 1, sy - cell / 2 + 1, cell - 2, cell - 2);
      }

      // player arrow
      const a = Math.atan2(fz, fx);
      ctx.save();
      ctx.translate(size / 2, size / 2);
      ctx.rotate(a);
      ctx.fillStyle = "#ea580c";
      ctx.beginPath(); ctx.moveTo(7, 0); ctx.lineTo(-5, 5); ctx.lineTo(-2, 0); ctx.lineTo(-5, -5); ctx.closePath(); ctx.fill();
      ctx.restore();

      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [blocks]);

  return (
    <Panel label="Map" className="hud-map">
      <canvas ref={canvas} style={{ width: 132, height: 132 }} />
    </Panel>
  );
}

// ------------------------------------------------------------------ HUD

// After death (#27): a dim, washed-out view with an R.I.P. card, then a
// white-out into the restart (timed to the after-death scene's length)
function Afterlife() {
  const a = useGame((state) => state.afterlife);
  if (!a || !AFTER.overlay) return null;
  return (
    <div key={a.at} className="hud-afterlife" style={{ "--len": `${a.duration}s` }}>
      <div className="hud-afterlife-card">
        <div className="hud-afterlife-title">R.I.P.</div>
        <div className="hud-afterlife-cause">{a.label}</div>
        <div className="hud-afterlife-skip">press any key to restart</div>
      </div>
      <div className="hud-afterlife-white" />
    </div>
  );
}

// Special stage HUD (#42): coins against the target, how far along, and the
// big messages (GO!, STAGE CLEAR...). Back in the level, the result shows
// for a few seconds.
function SpecialHud() {
  const special = useGame((state) => state.special);
  const result = useGame((state) => state.specialResult);
  const { coins, target, progress, message, hit } = useSpecialHud();
  const [, tick] = useState(0);
  useEffect(() => {
    if (!result) return;
    const id = setTimeout(() => tick((n) => n + 1), 4000);
    return () => clearTimeout(id);
  }, [result]);
  if (!special) {
    if (!result || Date.now() - result.at > 4000) return null;
    return (
      <div className="hud-special-result">
        <div className="hud-special-title">{SPECIAL_LABELS[result.id]}</div>
        <div className="hud-special-big">{result.cleared ? "Clear!" : "Back"}</div>
        <div className="hud-special-sub">{result.coins} coins · +{result.points} points</div>
      </div>
    );
  }
  return (
    <div className="hud-special">
      <Panel label={SPECIAL_LABELS[special.id]} className="hud-special-panel">
        <div className={`hud-value big ${coins >= target ? "hud-special-met" : ""}`} key={hit}>
          {pad(coins, 3)}
          <span className="hud-dim"> / {pad(target, 3)}</span>
        </div>
        <div className="hud-bar">
          <div style={{ width: `${Math.min(1, progress) * 100}%` }} />
        </div>
      </Panel>
      {message && <div className="hud-special-message" key={message}>{message}</div>}
      <div className="hud-special-keys">A / D steer · Space jump</div>
    </div>
  );
}

export default function Interface() {
  const phase = useGame((state) => state.phase);
  const restart = useGame((state) => state.restart);
  const editing = useEditor((state) => state.editing);
  const editMode = useEditor((state) => state.mode);
  const inSpecial = useGame((state) => !!state.special);

  // Level editor (PR #33): artist tools instead of the game HUD
  if (editing) return editMode === "stage" ? <StageToolbar /> : <EditorToolbar />;

  return (
    <div className={`interface hud ${inSpecial ? "hud-in-special" : ""}`}>
      <div className="hud-top">
        <Timer />
      </div>
      <div className="hud-top-right">
        <PlayerSelect />
      </div>
      <div className="hud-bottom-left">
        <Health />
        <Ammo />
        <Secrets />
      </div>
      <div className="hud-bottom-center">
        <Points />
      </div>
      <div className="hud-bottom-right">
        <Prizes />
        <Map />
      </div>

      <SpecialHud />
      {phase === "review" && <LevelReview />}
      <Afterlife />

      {phase === "ended" && (
        <div className="hud-restart" onClick={restart}>
          <Panel label="Round over">
            <div className="hud-value big">Restart</div>
          </Panel>
        </div>
      )}
    </div>
  );
}
