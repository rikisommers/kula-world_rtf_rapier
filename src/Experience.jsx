import { useRef, useEffect, useState, Suspense } from "react";
import { Physics } from "@react-three/rapier";
import Lights from "./Lights.jsx";
import Level from "./Level.jsx";
import useGame from "./stores/useGame.jsx";
import { useControls, button } from "leva";
import { LEVELS } from "./levels/index.js";
import { THEMES } from "./levels/themes.js";
import { difficultyLabel, MAX_TIER } from "./levels/difficulty.js";
import { generateLevel } from "./levels/generate.js";
import LevelEditor from "./editor/LevelEditor.jsx";
import StageEditor from "./editor/StageEditor.jsx";
import useEditor from "./editor/editorStore.js";
import SpecialStage from "./special/SpecialStage.jsx";
import { SPECIAL_LABELS } from "./special/tracks.js";
import { MudPoolControls } from "./HazardMudPool.jsx";

// Difficulty of each level (issue #21, measured in levels/index.js), shown in
// the picker: "Sand: Dune Steps · difficulty 2 (3.4)"
const rated = (l) => `${l.name} · ${difficultyLabel(l.difficulty)}`;

// A generated level (issue #21): made from the "generate level" panel, kept
// under one id so it can be picked again. Starts as a difficulty 3 sand level.
const generate = (themeId, tier, seed) => {
  const theme = THEMES[themeId];
  const g = generateLevel({ theme, tier, seed });
  if (!g) return null;
  LEVELS.generated = { name: "Generated", theme, blocks: g.blocks, difficulty: g.measure };
  return g;
};
generate("sand", 3, 1);

// Level picker: the original test level, then the levels easiest to hardest
const LEVEL_OPTIONS = {
  "Test level": "test",
  ...Object.fromEntries(Object.entries(LEVELS).filter(([id]) => id !== "generated").map(([id, l]) => [rated(l), id])),
  "Generated (see generate level)": "generated",
  // Bonus stages (#42): played from wherever the ball is, then back to it
  ...Object.fromEntries(Object.entries(SPECIAL_LABELS).map(([id, label]) => [`Bonus: ${label}`, `special:${id}`])),
};
const pickLevel = (id) => {
  const g = useGame.getState();
  if (id.startsWith("special:")) {
    if (g.phase === "ready") g.start();
    return g.enterSpecial(id.slice(8));
  }
  if (id !== g.levelId) g.setLevelId(id); // (also skips the picker being set back after a bonus stage)
};

const toggleEditor = () => {
  const { editing, setEditing } = useEditor.getState();
  setEditing(!editing);
  if (editing) useGame.getState().loadLevel(useGame.getState().levelId); // back to a fresh play
};

export default function Experience() {

  const blocksCount = useGame((state) => state.blocksCount);
  const blocksSeed = useGame((state) => state.blocksSeed);
  const levelId = useGame((state) => state.levelId);
  const levelVersion = useGame((state) => state.levelVersion);
  const editing = useEditor((s) => s.editing);
  const editMode = useEditor((s) => s.mode);
  const loadLevel = useGame((state) => state.loadLevel);
  const special = useGame((state) => state.special);
  // Special stages (#42): normally reached through a gate block; these
  // buttons go straight in (and come back to where the ball is)
  useControls("special stages", () => Object.fromEntries(
    Object.entries(SPECIAL_LABELS).map(([id, label]) => [`play ${label}`, button(() => {
      const g = useGame.getState();
      if (g.phase === "ready") g.start();
      g.enterSpecial(id);
    })])
  ), { collapsed: true });
  const [, setLevelControls] = useControls("level", () => ({
    level: { value: levelId, options: LEVEL_OPTIONS, onChange: pickLevel },
    "edit level (`)": button(() => toggleEditor()),
    // TEMP until the end block finishes levels (#23)
    "finish level (test)": button(() => useGame.getState().finishLevel()),
  }));
  // Level editor (issue #22): ` toggles it. Leaving it goes back to playing
  // the level you were on (play-test from the editor loads "edited").
  useEffect(() => {
    const onKey = (e) => {
      if (e.code === "Backquote" && e.target.tagName !== "INPUT" && e.target.tagName !== "TEXTAREA") toggleEditor();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Generator: pick a theme and a difficulty (1 easiest .. 7 hardest)
  const genValues = useRef();
  const [genControls, setGen] = useControls("generate level", () => ({
    theme: { value: "sand", options: Object.keys(THEMES) },
    difficulty: { value: 3, min: 1, max: MAX_TIER, step: 1 },
    seed: { value: 1, step: 1 },
    generate: button(() => {
      const { theme, difficulty, seed } = genValues.current;
      const g = generate(theme, difficulty, seed);
      if (!g) return setGen({ result: "couldn't build one: try another seed" });
      const m = g.measure;
      setGen({ result: `${difficultyLabel(m)}, par ${m.par}s, ${m.metrics.jumps} jumps, ${g.blocks.length} blocks` });
      loadLevel("generated");
    }),
    "new seed": button(() => setGen({ seed: Math.floor(Math.random() * 10000) })),
    result: { value: "", editable: false },
  }), { collapsed: true });
  genValues.current = genControls;

  // keep the picker in step when "next level" changes the level
  // (and back to the level once a bonus stage picked here is over)
  useEffect(() => { if (!special) setLevelControls({ level: levelId }); }, [levelId, special]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      {/* <Timer/> */}

      <Suspense>
        <group> 

          <Lights />
          <MudPoolControls />
          {/* the level stays loaded (hidden) during a special stage, so it
              carries on where it left off when the ball comes back */}
          <group visible={!special}>
            {editing ? (editMode === "stage" ? <StageEditor /> : <LevelEditor />) : <Level
              key={`${levelId}:${levelVersion}`} // a new level loads fresh (player back at the start)
              levelId={levelId}
              count={blocksCount}
              seed={blocksSeed}
            />}
          </group>
          {special && !editing && <SpecialStage key={special.startedAt} id={special.id} />}

          </group>

      </Suspense>
    </>
  );
}
