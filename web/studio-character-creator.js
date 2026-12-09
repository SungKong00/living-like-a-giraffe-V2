import { accessoryGroups } from '../shared/wear-groups.mjs'
import { wearColor, wearColorParts } from '../shared/wear-colors.mjs'
import { giraffeDimensions } from '../shared/giraffe-proportions.mjs'
import { wearFits } from '../shared/wear-fits.mjs'
import { dressWith, slotted, wearCategories } from '../shared/wear-slots.mjs'
import {
  el,
  Button,
  Callout,
  Chip,
  ChipList,
  ChoiceList,
  EmptyState,
  FileButton,
  PanelHeader,
  PanelSection,
  PropertyRow,
  RadioCards,
  Segmented,
  Slider,
  Steps,
  SwatchPicker,
  Tabs,
} from './ds/index.js'
import { characterMotionSection, labelInput } from './studio-inspectors.js'

// 캐릭터 편집. An operator adds a character, sets it up here while the stage
// shows it alone — 생김새 (종 · 키 · 체형), 동작, 의상 — and then places it.
// Where it stands, its route and its page stay in the character inspector,
// which starts with characterSummary() and a button back here. A new kind of
// setting is one more entry in `tabs`.

const MODEL = '모델 원본'
const meters = (v) => (Math.round(v * 100) / 100).toString() + 'm'
const percent = (v) => Math.round(v * 100) + '%'
const muted = (text) => el('p', { class: 'studio-muted' }, text)
const clipName = (value) => value.split('/').slice(1).join('/')

// Colours offered for clothes: warm clay neutrals first, then dyes.
const clothColors = [
  '#f2efe6',
  '#d9c3a5',
  '#e0b44c',
  '#c94f3d',
  '#884422',
  '#6b4a35',
  '#5f7f45',
  '#226655',
  '#3d5a80',
  '#2b2b3a',
]

// Body dimensions grouped as an operator reads a character: head, then body.
const bodyGroups = [
  { title: '머리', keys: ['head', 'ears', 'muzzle'] },
  { title: '몸', keys: ['neck', 'body', 'legs'] },
]

const modelOf = (c, editor) =>
  editor.characterLibrary.models.find((m) => m.id === editor.characterModel(c))
// The model's wearables with where each is worn (see wear-slots.mjs).
const wardrobe = (model) => (model?.wearables ?? []).map(slotted)

const tabs = [
  { id: 'look', label: '생김새', build: lookTab },
  {
    id: 'motion',
    label: '동작',
    build: (c, editor) => [characterMotionSection(c, editor)],
  },
  {
    id: 'wear',
    label: '의상',
    count: (c, model) =>
      wardrobe(model).filter((w) => c.wear?.includes(w.id)).length,
    build: wearTab,
  },
]

/** The inspector while the stage shows character `c` alone. */
export function creatorPanel(c, editor) {
  const model = modelOf(c, editor)
  const tab = tabs.find((t) => t.id === editor.view.creatorTab) ?? tabs[0]
  return [
    PanelHeader({
      eyebrow: editor.creating?.fresh ? '새 캐릭터' : '캐릭터 편집',
      icon: 'character',
      title: labelInput('캐릭터 이름', c.label, (label) =>
        editor.patch('characters', c.id, { label }),
      ),
    }),
    el(
      'div',
      { class: 'studio-creator__tabs' },
      Tabs({
        label: '캐릭터 설정',
        value: tab.id,
        appearance: 'underline',
        items: tabs.map((t) => ({
          id: t.id,
          label: t.label,
          count: t.count?.(c, model),
        })),
        onChange: (id) => editor.setCreatorTab(id),
      }),
    ),
    ...tab.build(c, editor, model),
  ].filter(Boolean)
}

/** What sits on the stage: where the operator is, and how to leave. */
export function creatorStage(editor) {
  const fresh = editor.creating?.fresh
  return {
    steps: fresh
      ? Steps({
          label: '캐릭터 추가 단계',
          steps: [
            {
              title: '캐릭터 설정',
              description: '생김새 · 동작 · 의상을 정합니다.',
              state: 'current',
            },
            {
              title: '장면에 배치',
              description: '방 바닥을 클릭해 놓습니다.',
            },
          ],
        })
      : null,
    actions: fresh
      ? [
          Button({
            label: '취소',
            variant: 'ghost',
            key: 'creator-cancel',
            onClick: () => editor.finishCreating('cancel'),
          }),
          Button({
            label: '장면에 배치',
            icon: 'pointer',
            variant: 'primary',
            key: 'creator-place',
            onClick: () => editor.finishCreating('place'),
          }),
        ]
      : [
          Button({
            label: '완료',
            icon: 'check',
            variant: 'primary',
            key: 'creator-done',
            onClick: () => editor.finishCreating('done'),
          }),
        ],
  }
}

// ---- 생김새 ----
function lookTab(c, editor, model) {
  return [...kindSections(c, editor, model), ...bodySections(c, editor)]
}

function kindSections(c, editor, model) {
  const { models } = editor.characterLibrary
  const scale = c.scale ?? 1
  return [
    PanelSection({
      title: '종',
      meta: model ? '' : '모델 없음',
      children: [
        RadioCards({
          legend: '자료실의 모델',
          name: 'creator-model-' + c.id,
          value: model?.id,
          options: models.map((m) => ({
            value: m.id,
            title: m.name,
            content: [
              '키 ' + meters(m.height),
              m.wearables.length
                ? '옷 ' + m.wearables.length + '벌'
                : '옷 없음',
            ].join(' · '),
          })),
          onChange: (id) => editor.setCharacterModel(c.id, id),
        }),
        !model &&
          Callout({
            tone: 'warning',
            message:
              '이 캐릭터의 모델을 열 수 없습니다. 자료실에서 지워졌거나 파일이 손상되었습니다. 다른 종을 고르세요.',
          }),
        muted('새 종은 월드 › 캐릭터 자료실에서 모델 파일을 올려 더합니다.'),
      ].filter(Boolean),
    }),
    PanelSection({
      title: '크기',
      children: [
        PropertyRow({
          label: '키',
          override: scale !== 1 && {
            from: '모델 기본 키',
            subject: '키',
            onReset: () => editor.patch('characters', c.id, { scale: 1 }),
          },
          children: [
            Slider({
              label: '캐릭터 키',
              key: 'creator-scale',
              min: 0.25,
              max: 3,
              step: 0.05,
              value: scale,
              // The model's default height is 100%.
              format: (v) =>
                percent(v) + (model ? ' · ' + meters(v * model.height) : ''),
              onInput: (v) =>
                editor.preview((d) => {
                  d.characters.find((x) => x.id === c.id).scale = v
                }),
              onCommit: (scale) => editor.patch('characters', c.id, { scale }),
            }),
          ],
        }),
      ],
    }),
  ]
}

function bodySections(c, editor) {
  const state = editor.characterState(c)
  const dimensions = editor.proportionDimensions(c.id)
  if (state === 'loading')
    return [
      muted('모델을 여는 중입니다. 열리면 조절할 수 있는 부위가 보입니다.'),
    ]
  if (!dimensions?.length)
    return [
      Callout({
        message:
          '이 종은 체형을 조절할 수 없습니다. 목·머리·다리·몸통 비율은 리라지 점토 기린과 같은 관절 구성에서 조절합니다.',
      }),
    ]
  const values = c.proportions ?? {}
  const changed = Object.keys(values).filter((k) => dimensions.includes(k))
  const set = (key, value, temporary) =>
    editor.setCharacterProportion(c.id, key, value, temporary)
  return [
    ...bodyGroups.map(({ title, keys }) => {
      const shown = keys.filter((k) => dimensions.includes(k))
      if (!shown.length) return null
      return PanelSection({
        title: '체형 · ' + title,
        children: shown.map((key) => {
          const { label, min, max } = giraffeDimensions[key]
          const value = values[key] ?? 1
          return PropertyRow({
            label,
            override: value !== 1 && {
              from: MODEL,
              subject: label,
              onReset: () => set(key, null),
            },
            children: [
              Slider({
                key: 'giraffe-shape-' + key,
                label,
                min: Math.round(100 * min),
                max: Math.round(100 * max),
                value: Math.round(100 * value),
                format: (v) => v + '%',
                onInput: (v) => set(key, v / 100, true),
                onCommit: (v) => set(key, v / 100),
              }),
            ],
          })
        }),
      })
    }),
    el(
      'div',
      { class: 'studio-creator__footer' },
      Button({
        label: '체형 모두 되돌리기',
        icon: 'undo',
        size: 'sm',
        variant: 'ghost',
        key: 'creator-body-reset',
        disabled: !changed.length,
        onClick: () => editor.resetProportions(c.id),
      }),
      muted('옷은 바뀐 체형에 맞춰 함께 늘고 줄어듭니다.'),
    ),
  ].filter(Boolean)
}

// ---- 의상 ----
// Read top to bottom: what the character wears, the category being dressed,
// its garments to pick from, then the colour and size of what is picked.
// What a pick takes off is decided by dressWith (wear-slots.mjs) alone.
function wearTab(c, editor, model) {
  const all = wardrobe(model)
  const upload = model && !model.builtin && FileButton({
    label: '이 모델에 파일 추가',
    accept: '.glb,model/gltf-binary',
    key: 'creator-character-file',
    onFile: (file) => editor.importCharacterFile(file, { target: model.id }),
  })
  if (!all.length)
    return [
      EmptyState({
        icon: 'character',
        title: '이 종에는 입힐 옷이 없습니다',
        description:
          '옷이나 액세서리의 GLB를 등록하면 여기서 골라 입힐 수 있습니다.',
      }),
      upload,
    ].filter(Boolean)
  const worn = c.wear ?? []
  const wearing = all.filter((w) => worn.includes(w.id))
  const present = wearCategories.filter((cat) =>
    all.some((w) => w.category === cat.id),
  )
  const category =
    present.find((cat) => cat.id === editor.view.wearCategory) ?? present[0]
  const garments = all.filter((w) => w.category === category.id)
  const picked = garments.filter((w) => worn.includes(w.id))
  // Accessories cover only their own areas, so several can be worn.
  const several = category.areas === null
  const takesOff = (w) =>
    worn.includes(w.id)
      ? []
      : dressWith(worn, w.id, all).removed.map(
          (id) => all.find((x) => x.id === id).label,
        )
  const choose = (value, on) => {
    if (value === '')
      return editor.takeOffWear(
        c.id,
        picked.map((w) => w.id),
      )
    if (on) editor.wearItem(c.id, value)
    else if (several) editor.takeOffWear(c.id, [value])
  }
  const groups = several
    ? accessoryGroups(garments)
    : [{ id: category.id, label: category.label + ' 목록', items: garments }]
  const choice = (w) => {
    const off = takesOff(w)
    return {
      value: w.id,
      label: w.label,
      detail: garmentDetail(w),
      note: off.length ? '입으면 벗음: ' + off.join(', ') : undefined,
      selected: worn.includes(w.id),
      thumbnail: () => editor.wearThumbnail(model, w),
    }
  }
  return [
    PanelSection({
      title: '입은 옷',
      meta: wearing.length ? wearing.length + '벌' : '없음',
      children: [
        wearing.length
          ? ChipList(
              wearing.map((w) =>
                Chip({
                  label: w.label,
                  key: 'worn-' + w.id,
                  onClick: () => editor.setWearCategory(w.category),
                }),
              ),
            )
          : muted(
              '아직 입은 옷이 없습니다. 아래에서 카테고리를 골라 입힙니다.',
            ),
      ],
    }),
    PanelSection({
      title: '옷 고르기',
      children: [
        ...(upload ? [upload] : []),
        Segmented({
          label: '옷 카테고리',
          key: 'wear-category',
          size: 'sm',
          value: category.id,
          options: present.map((cat) => {
            const n = wearing.filter((w) => w.category === cat.id).length
            return { value: cat.id, label: cat.label + (n ? ' ' + n : '') }
          }),
          onChange: (id) => editor.setWearCategory(id),
        }),
        ...groups.map(({ id, label, items }) =>
          ChoiceList({
            label,
            heading: several,
            key: 'wear-' + (several ? category.id + '-' + id : category.id),
            multiple: several,
            items: [
              ...(several
                ? []
                : [{
                    value: '',
                    label: '없음',
                    detail: '이 부위에 아무것도 착용하지 않습니다.',
                    selected: !picked.length,
                  }]),
              ...items.map(choice),
            ],
            onChange: choose,
          }),
        ),
        several ? muted('같은 곳에 쓰는 소품끼리는 하나만 남습니다.') : null,
      ].filter(Boolean),
    }),
    ...picked.map((w) =>
      PanelSection({
        title: w.label,
        meta: '색 · 사이즈',
        children: [garment(c, editor, w)],
      }),
    ),
    muted('벗은 옷의 색과 사이즈는 남아 다시 입으면 돌아옵니다.'),
  ]
}

// The detail line of a garment row: what can be adjusted on it.
function garmentDetail(w) {
  const parts = w.colorParts?.length ?? (w.paint ? 1 : 0)
  return [
    parts ? '색 ' + parts + '곳' : '색 고정',
    w.fits?.length ? '사이즈 조절' : '사이즈 고정',
  ].join(' · ')
}

// Colour parts and size of one worn garment, under the garment list.
function garment(c, editor, w) {
  const fit = c.fit?.[w.id] ?? {}
  const rows = wearColorParts(w).map((part) => {
    const color = wearColor(c.colors?.[w.id], part.id)
    const subject = w.label + ' ' + part.label
    const set = (value, temporary = false) =>
      editor.setWearColor(
        c.id,
        w.id,
        part.id,
        value === 'original' ? null : value,
        temporary,
      )
    return PropertyRow({
      label: part.label,
      stack: true,
      override: !!color && { from: MODEL, subject, onReset: () => set(null) },
      children: [
        SwatchPicker({
          label: subject,
          key: 'wear-color-' + JSON.stringify([w.id, part.id]),
          value: color ?? 'original',
          colors: ['original', ...clothColors],
          allowCustom: true,
          customFallback: part.color,
          onPreview: (v) => set(v, true),
          onChange: (v) => set(v),
        }),
      ],
    })
  })
  if (!rows.length) rows.push(muted('이 옷의 색 재질 정보가 없습니다.'))
  if (w.fits?.length)
    for (const key of w.fits) {
      const { label, min, max } = wearFits[key]
      const value = fit[key] ?? 0
      rows.push(
        PropertyRow({
          label,
          override: value !== 0 && {
            from: MODEL,
            subject: w.label + ' ' + label,
            onReset: () => editor.setWearFit(c.id, w.id, key, null),
          },
          children: [
            Slider({
              label: w.label + ' ' + label,
              key: 'wear-fit-' + w.id + '-' + key,
              min,
              max,
              step: 0.05,
              value,
              format: (v) => (v > 0 ? '+' : '') + v.toFixed(2),
              onInput: (v) => editor.setWearFit(c.id, w.id, key, v, true),
              onCommit: (v) => editor.setWearFit(c.id, w.id, key, v),
            }),
          ],
        }),
      )
    }
  else
    rows.push(
      PropertyRow({
        label: '핏',
        children: [muted('모델 파일에 이 옷의 핏 조절 키가 없습니다.')],
      }),
    )
  return el('div', { class: 'studio-creator__garment' }, ...rows)
}

// ---- 배치 속성 패널의 요약 ----
/** A placed character's settings at a glance, and the way back here. */
export function characterSummary(c, editor) {
  const model = modelOf(c, editor)
  const scale = c.scale ?? 1
  const dimensions = editor.proportionDimensions(c.id) ?? []
  const shaped = Object.entries(c.proportions ?? {}).filter(
    ([k, v]) => dimensions.includes(k) && v !== 1,
  )
  const worn = wardrobe(model).filter((w) => c.wear?.includes(w.id))
  const clips = [editor.characterMotion(c).motion ?? []].flat()
  const open = (tab) => editor.openCreator(c.id, tab)
  const value = (text) => el('span', { class: 'studio-creator__value' }, text)
  return PanelSection({
    title: '캐릭터 설정',
    meta: model?.name ?? '모델 없음',
    children: [
      PropertyRow({
        label: '키',
        children: [
          value(
            percent(scale) +
              (model ? ' · ' + meters(scale * model.height) : ''),
          ),
        ],
      }),
      PropertyRow({
        label: '체형',
        children: [
          value(
            shaped.length
              ? shaped
                  .map(
                    ([k, v]) => giraffeDimensions[k].label + ' ' + percent(v),
                  )
                  .join(' · ')
              : MODEL,
          ),
        ],
      }),
      PropertyRow({
        label: '동작',
        children: [
          value(
            c.route
              ? '경로를 걷는 중'
              : clips.length
                ? clipName(clips[0]) +
                  (clips.length > 1 ? ' 외 ' + (clips.length - 1) : '') +
                  (c.motion === undefined ? ' · 월드 기본' : '')
                : '정지',
          ),
        ],
      }),
      PropertyRow({
        label: '의상',
        stack: !!worn.length,
        children: [
          worn.length
            ? ChipList(
                worn.map((w) =>
                  Chip({
                    label: w.label,
                    key: 'look-wear-' + w.id,
                    onClick: () => open('wear'),
                  }),
                ),
              )
            : value('입은 옷 없음'),
        ],
      }),
      Button({
        label: '캐릭터 편집',
        icon: 'character',
        size: 'sm',
        wide: true,
        key: 'look-edit',
        onClick: () => open(),
      }),
    ],
  })
}
