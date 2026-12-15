import { useRef, useEffect, useState, Suspense } from "react";
import { Physics } from "@react-three/rapier";
import Lights from "./Lights.jsx";
import Level from "./Level.jsx";
import useGame from "./stores/useGame.jsx";
import { useControls, button } from "leva";
import { LEVELS } from "./levels/index.js";

// Level picker: the original test level plus the themed levels
const LEVEL_OPTIONS = {
  "Test level": "test",
  ...Object.fromEntries(Object.entries(LEVELS).map(([id, l]) => [l.name, id])),
};

export default function Experience() {

  const blocksCount = useGame((state) => state.blocksCount);
  const blocksSeed = useGame((state) => state.blocksSeed);
  const levelId = useGame((state) => state.levelId);
  const setLevelId = useGame((state) => state.setLevelId);
  const [, setLevelControls] = useControls("level", () => ({
    level: { value: levelId, options: LEVEL_OPTIONS, onChange: (id) => setLevelId(id) },
    // TEMP until the end block finishes levels (#23)
    "finish level (test)": button(() => useGame.getState().finishLevel()),
  }));
  // keep the picker in step when "next level" changes the level
  useEffect(() => { setLevelControls({ level: levelId }); }, [levelId]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      {/* <Timer/> */}

      <Suspense>
        <group> 

          <Lights />
          <Level
            key={levelId} // a new level loads fresh (player back at the start)
            levelId={levelId}
            count={blocksCount}
            seed={blocksSeed}
          />

          </group>

      </Suspense>
    </>
  );
}
