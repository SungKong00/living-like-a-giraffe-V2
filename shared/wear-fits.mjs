// Fit controls a wearable can offer: shape keys of its mesh, exported as
// glTF morph targets under these names. Other morph targets (corrective
// shapes driven by a joint, say) are not fit and stay hidden. A new fit is
// one more entry here; the library, the studio, the server and the scene all
// read this table. Lengths and widths run from -1 (shorter, narrower) to 1.
export const wearFits = Object.freeze({
  leg_width: { label: '바지통', min: -1, max: 1 },
  leg_length: { label: '바지 기장', min: -1, max: 1 },
  hem_length: { label: '기장', min: -1, max: 1 },
  sleeve_length: { label: '소매 길이', min: -1, max: 1 },
  collar_length: { label: '깃 길이', min: -1, max: 1 },
  lapel_width: { label: '라펠 폭', min: -1, max: 1 },
  body_ease: { label: '품', min: 0, max: 1 },
})

/** True when `name` is a fit key some wearable may carry. */
export const isFit = (name) => Object.hasOwn(wearFits, name)
