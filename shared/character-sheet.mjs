import { characterClips } from "./character-route.mjs";

// Only rendering consumers resolve display files. Source tools and publication
// planning use the catalog as returned, including when a display cache is warm.
export function displayLibrary(library) {
  const drawable = (entry) =>
    entry.display ? { ...entry, ...entry.display } : entry;
  return {
    ...library,
    models: library.models.map(drawable),
    motions: library.motions.map(drawable),
  };
}

export function characterSheet(layout, library) {
  const list = layout?.characters ?? [];
  if (!list.length) return null;
  const models = {};
  for (const c of list) {
    const id = c.model ?? library.fallback;
    const m = library.models.find((x) => x.id === id);
    if (m)
      models[id] = {
        file: m.file,
        height: m.height,
        measured: m.measured,
        ...(m.stride ? { stride: m.stride } : {}),
        wearables: m.wearables,
        lods: m.lods ?? [],
        protect: m.protect,
      };
  }
  const clips = [layout.defaults?.character, ...list].flatMap(characterClips);
  const motionFiles = [...new Set(clips.map((clip) => clip.split("/")[0]))];
  const aliases = Object.fromEntries(
    library.motions
      .filter((m) => m.file && motionFiles.includes(m.id))
      .map((m) => [m.id, m.file]),
  );
  return {
    models,
    ...(Object.keys(aliases).length ? { motionFiles: aliases } : {}),
    fallback: library.fallback,
    files: [
      ...new Set([
        ...Object.values(models).map((m) => m.file),
        ...motionFiles
          .filter((f) => library.motions.some((m) => m.id === f))
          .map((f) => aliases[f] ?? f),
      ]),
    ],
  };
}
