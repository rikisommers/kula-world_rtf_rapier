// Leva "inca stone" (#43): tune the interlocking stone live. Shape settings
// rebuild every Inca block's mesh; pecks are shader-only.
import { useEffect } from "react";
import { useControls } from "leva";
import useGame from "./stores/useGame.jsx";
import { INCA, incaUniforms, clearIncaCache } from "./incaStone.js";

export function IncaControls() {
  const c = useControls("inca stone", {
    jog: { value: INCA.jog, min: 0, max: 0.25, step: 0.005, label: "joint steps" },
    jogUp: { value: INCA.jogUp, min: 0, max: 0.2, step: 0.005, label: "course steps" },
    round: { value: INCA.round, min: 0.002, max: 0.1, step: 0.002, label: "edge round" },
    facets: { value: INCA.facets, min: 0, max: 4, step: 0.05 },
    facetSize: { value: INCA.facetSize, min: 0.1, max: 1, step: 0.01, label: "facet size" },
    pecks: { value: INCA.pecks, min: 0, max: 3, step: 0.05 },
    seed: { value: INCA.seed, min: 0, max: 100, step: 1 },
  }, { collapsed: true });
  useEffect(() => {
    incaUniforms.uPecks.value = c.pecks;
    const shape = ["jog", "jogUp", "round", "facets", "facetSize", "seed"];
    if (shape.every((k) => INCA[k] === c[k])) return;
    shape.forEach((k) => (INCA[k] = c[k]));
    INCA.version += 1;
    clearIncaCache();
    useGame.setState({ incaVersion: INCA.version });
  }, [c]);
  return null;
}
