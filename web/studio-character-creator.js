import { giraffeDimensions } from '../shared/giraffe-proportions.mjs'
import { wearFits } from '../shared/wear-fits.mjs'
import {
  el,
  Button,
  Callout,
  Chip,
  ChipList,
  EmptyState,
  PanelHeader,
  PanelSection,
  PropertyRow,
  RadioCards,
  Slider,
  Steps,
  SwatchPicker,
  Tabs,
  Toggle,
} from './ds/index.js'
import { labelInput } from './studio-inspectors.js'

// 캐릭터 만들기. A character's values split in two: its look (종 · 키 ·
// 체형 · 의상), edited here while the stage shows the character alone, and
// its placement (방 · 위치 · 동작 · 경로 · 관람), edited in the character
// inspector. The inspector starts with lookSummary() and a button back here.
// A new kind of look (몸 색, say) is one more tab in `tabs`.

const MODEL = '모델 원본'
const meters = (v) => (Math.round(v * 100) / 100).toString() + 'm'
const percent = (v) => Math.round(v * 100) + '%'
const muted = (text) => el('p', { class: 'studio-muted' }, text)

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

const tabs = [
  { id: 'kind', label: '종', build: kindTab },
  { id: 'body', label: '체형', build: bodyTab },
  {
    id: 'wear',
    label: '의상',
    count: (c, model) =>
      (c.wear ?? []).filter((id) => model?.wearables.some((w) => w.id === id))
        .length,
    build: wearTab,
  },
]

/** The inspector while the stage shows character `c` alone. */
export function creatorPanel(c, editor) {
  const model = editor.characterLibrary.models.find(
    (m) => m.id === editor.characterModel(c),
  )
  const tab = tabs.find((t) => t.id === editor.view.creatorTab) ?? tabs[0]
  return [
    PanelHeader({
      eyebrow: editor.creating?.fresh ? '새 캐릭터 만들기' : '생김새 편집',
      icon: 'character',
      title: labelInput('캐릭터 이름', c.label, (label) =>
        editor.patch('characters', c.id, { label }),
      ),
    }),
    el(
      'div',
      { class: 'studio-creator__tabs' },
      Tabs({
        label: '생김새',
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
              title: '생김새 만들기',
              description: '종 · 체형 · 의상을 고릅니다.',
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

// ---- 종 ----
function kindTab(c, editor, model) {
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
        model &&
          editor.characterState(c) === 'ready' &&
          muted(
            {
              vertices: '점토 얼굴 보호 · 모델의 정점 그룹',
              giraffe: '점토 얼굴 보호 · 기린 머리 높이 기준',
            }[editor.clayProtection(c.id)] ?? '점토 얼굴 보호 없음',
          ),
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

// ---- 체형 ----
function bodyTab(c, editor) {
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
        title,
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
function wearTab(c, editor, model) {
  const wearables = model?.wearables ?? []
  if (!wearables.length)
    return [
      EmptyState({
        icon: 'character',
        title: '이 종에는 입힐 옷이 없습니다',
        description:
          'Blender에서 옷 노드 이름을 Wear.으로 시작해 내보낸 모델을 자료실에 올리면 여기에 옷이 보입니다.',
      }),
    ]
  const worn = c.wear ?? []
  return [
    PanelSection({
      title: '옷',
      meta:
        worn.filter((id) => wearables.some((w) => w.id === id)).length +
        '/' +
        wearables.length +
        ' 입음',
      children: wearables.flatMap((w) => {
        const on = worn.includes(w.id)
        return [
          Toggle({
            label: w.label,
            key: 'wear-' + w.id,
            pressed: on,
            onChange: (next) => editor.setCharacterWear(c.id, w.id, next),
          }),
          on ? garment(c, editor, w) : null,
        ].filter(Boolean)
      }),
    }),
    muted(
      '체형을 바꾸면 옷도 몸에 맞춰집니다. 벗은 옷의 색과 핏은 남아 다시 입으면 돌아옵니다.',
    ),
  ]
}

// Colour and fit of one worn garment, right under its switch.
function garment(c, editor, w) {
  const color = c.colors?.[w.id]
  const fit = c.fit?.[w.id] ?? {}
  const rows = [
    PropertyRow({
      label: '색',
      stack: true,
      override: !!color && {
        from: MODEL,
        subject: w.label + ' 색',
        onReset: () => editor.setWearColor(c.id, w.id, null),
      },
      children: w.paint
        ? [
            SwatchPicker({
              label: w.label + ' 색',
              key: 'wear-color-' + w.id,
              value: color ?? 'original',
              colors: ['original', ...clothColors],
              allowCustom: true,
              customFallback: w.paint.color,
              onPreview: (v) => editor.setWearColor(c.id, w.id, v, true),
              onChange: (v) =>
                editor.setWearColor(c.id, w.id, v === 'original' ? null : v),
            }),
          ]
        : [
            muted(
              '이 옷의 색 재질 정보가 없습니다. 자료실에서 모델의 새 버전을 올리면 생깁니다.',
            ),
          ],
    }),
  ]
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
/** The look of a placed character at a glance, and the way back here. */
export function lookSummary(c, editor) {
  const model = editor.characterLibrary.models.find(
    (m) => m.id === editor.characterModel(c),
  )
  const scale = c.scale ?? 1
  const dimensions = editor.proportionDimensions(c.id) ?? []
  const shaped = Object.entries(c.proportions ?? {}).filter(
    ([k, v]) => dimensions.includes(k) && v !== 1,
  )
  const worn = (model?.wearables ?? []).filter((w) => c.wear?.includes(w.id))
  const open = (tab) => editor.openCreator(c.id, tab)
  return PanelSection({
    title: '생김새',
    meta: model?.name ?? '모델 없음',
    children: [
      PropertyRow({
        label: '키',
        children: [
          el(
            'span',
            { class: 'studio-creator__value' },
            percent(scale) +
              (model ? ' · ' + meters(scale * model.height) : ''),
          ),
        ],
      }),
      PropertyRow({
        label: '체형',
        children: [
          el(
            'span',
            { class: 'studio-creator__value' },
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
            : el('span', { class: 'studio-creator__value' }, '입은 옷 없음'),
        ],
      }),
      Button({
        label: '생김새 편집',
        icon: 'character',
        size: 'sm',
        wide: true,
        key: 'look-edit',
        onClick: () => open(),
      }),
    ],
  })
}
