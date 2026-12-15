// Saving Leva settings (#31): "save settings" in the Leva "settings" folder
// keeps every slider, toggle and colour in this browser (localStorage), and
// they're put back on the next visit, including in folders that only show
// up later (the editor, the weapon, ...). "copy settings" puts them on the
// clipboard as JSON, to hand over or to make them the code defaults.
import { useEffect } from "react";
import { button, levaStore, useControls } from "leva";

const KEY = "kula-leva-settings";
// controls that do something when changed, rather than tune: never restored
const SKIP = new Set(["level.level", "health.health"]);

const values = () => {
  const out = {};
  for (const [path, item] of Object.entries(levaStore.getData())) {
    if (!item || !("value" in item) || SKIP.has(path)) continue;
    if (/^(BUTTON|BUTTON_GROUP|MONITOR|SEPARATOR)$/.test(item.type)) continue;
    out[path] = item.value;
  }
  return out;
};
const saved = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY)) ?? {};
  } catch {
    return {};
  }
};

export default function LevaSettings() {
  useControls(
    "settings",
    {
      "save settings": button(() => {
        localStorage.setItem(KEY, JSON.stringify(values()));
        window.alert(`Saved ${Object.keys(values()).length} settings in this browser.`);
      }),
      "copy settings (JSON)": button(() => navigator.clipboard?.writeText(JSON.stringify(values(), null, 1))),
      "forget saved settings": button(() => {
        localStorage.removeItem(KEY);
        window.alert("Saved settings cleared. Reload to get the defaults back.");
      }),
    },
    { collapsed: true, order: 100 }
  );

  // Put saved values back whenever a control appears (its folder mounted)
  useEffect(() => {
    let present = new Set();
    const apply = () => {
      const want = saved();
      const data = levaStore.getData();
      const now = new Set(Object.keys(data));
      for (const path of now) {
        if (present.has(path) || !(path in want) || SKIP.has(path)) continue;
        try {
          if (JSON.stringify(data[path].value) !== JSON.stringify(want[path])) levaStore.setValueAtPath(path, want[path], true);
        } catch {
          /* the control changed shape: ignore */
        }
      }
      present = now;
    };
    apply();
    const id = setInterval(apply, 400);
    return () => clearInterval(id);
  }, []);
  return null;
}
