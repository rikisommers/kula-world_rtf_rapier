import { useEffect, useState } from "react";
import useGame, { ROUND_SECONDS, LEVEL_ORDER } from "./stores/useGame.jsx";
import { LEVELS } from "./levels/index.js";

// Level review screen (issue #19): shown when a level is finished, before
// moving on. Rows tally in one after another; Enter = next level, R = retry.
const pad = (n, width) => String(n).padStart(width, "0");
const clock = (s) => `${Math.floor(s / 60)}:${pad(s % 60, 2)}`;

function CountUp({ to, delay, width = 0 }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    let raf;
    const t0 = performance.now() + delay;
    const tick = (now) => {
      const t = Math.min(1, Math.max(0, (now - t0) / 600));
      setN(Math.round(to * (1 - (1 - t) ** 3)));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, delay]);
  return width ? pad(n, width) : n;
}

function Row({ label, children, i, full }) {
  return (
    <div className={`review-row ${full ? "full" : ""}`} style={{ animationDelay: `${0.25 + i * 0.18}s` }}>
      <span className="review-row-label">{label}</span>
      <span className="review-row-value">{children}</span>
    </div>
  );
}

export default function LevelReview() {
  const r = useGame((state) => state.review);
  const nextLevel = useGame((state) => state.nextLevel);
  const retryLevel = useGame((state) => state.retryLevel);

  useEffect(() => {
    const onKey = (e) => {
      if (e.code === "Enter") nextLevel();
      if (e.code === "KeyR") retryLevel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [nextLevel, retryLevel]);

  if (!r) return null;
  const level = LEVELS[r.levelId];
  const next = LEVELS[LEVEL_ORDER[(LEVEL_ORDER.indexOf(r.levelId) + 1) % LEVEL_ORDER.length]];
  const ratio = ([got, total]) => (
    <>
      {got}
      <span className="hud-dim"> / {total}</span>
    </>
  );
  const rows = [
    ["Time", <>{clock(r.used)}<span className="hud-dim"> / {clock(ROUND_SECONDS)}</span></>, false],
    ["Coins", ratio(r.coins), r.coins[0] >= r.coins[1]],
    ["Keys", ratio(r.keys), r.keys[0] >= r.keys[1]],
    ["Secrets", ratio(r.secrets), r.secrets[0] >= r.secrets[1]],
    ["Time bonus", <>+<CountUp to={r.bonus} delay={1000} /></>, false],
  ];

  return (
    <div className="review">
      <div className="review-card hud-panel">
        <span className="hud-corner tl" />
        <span className="hud-corner br" />
        <div className="hud-label">Level complete</div>
        <div className="review-title">{level?.name ?? "Test level"}</div>

        <div className="review-stars">
          {[0, 1, 2].map((i) => (
            <svg key={i} viewBox="0 0 24 24" className={`review-star ${i < r.stars ? "got" : ""}`} style={{ animationDelay: `${1.4 + i * 0.2}s` }}>
              <path d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7-6.2-3.7-6.2 3.7 1.6-7L2 9.2l7.1-.6Z" />
            </svg>
          ))}
        </div>

        <div className="review-rows">
          {rows.map(([label, value, full], i) => (
            <Row key={label} label={label} i={i} full={full}>{value}</Row>
          ))}
        </div>

        <div className="review-total">
          <span className="hud-label">Points</span>
          <span className="hud-value big"><CountUp to={r.points} delay={1200} width={6} /></span>
        </div>

        <div className="review-actions">
          <button className="review-button" onClick={retryLevel}>
            <span className="hud-hint">R</span> Retry
          </button>
          <button className="review-button primary" onClick={nextLevel}>
            Next: {next?.name ?? "first level"} <span className="hud-hint">Enter</span>
          </button>
        </div>
      </div>
    </div>
  );
}
