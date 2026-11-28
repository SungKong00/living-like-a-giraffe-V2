// How big a placed character is in the scene, for anything that has to
// make room for it. The visible shadow under it is a separate, softer rule
// (see web/characters/view.js).

/** Height of the placeholder shown while a model loads or is missing. */
export const STAND_IN_HEIGHT = 4.6

/**
 * Height in metres character `c` stands in the scene: its model's height at
 * 100% (`model` is the library entry; none means the stand-in) times its
 * size.
 */
export const characterHeight = (c, model) =>
  (model?.height ?? STAND_IN_HEIGHT) * c.scale

/**
 * The room a character `height` metres tall takes up: the `radius` of the
 * circle its body fills on the floor and the tallest `step` it walks up.
 * The biped giraffe (3.53 m, 0.9 m across) keeps 0.46 m from a wall and
 * steps up 0.35 m.
 */
export function characterBody(height) {
  return Object.freeze({ height, radius: 0.13 * height, step: 0.1 * height })
}
