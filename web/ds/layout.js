import { el, cx } from './dom.js'
import { Icon } from './icon.js'
import { options, is, invariant, viewClass } from './contract.js'
import { Button, IconButton } from './button.js'
import { Menu } from './overlay.js'

// Building blocks for property panels and toolbars. A panel reads top to
// bottom as PanelHeader → PanelSection* and every labelled control sits in a
// PropertyRow, so all inspectors share one rhythm.

/** Title area of a side panel: what is selected and what can be done to it. */
export function PanelHeader(props) {
  const o = options('PanelHeader', props, {
    eyebrow: is.string().required,
    icon: is.string(),
    title: is.content().required,
    actions: is.children(),
    description: is.content(),
  })
  return el(
    'header',
    { class: 'ui-panel-header' },
    el(
      'div',
      { class: 'ui-panel-header__top' },
      el(
        'span',
        { class: 'ui-panel-header__eyebrow' },
        o.icon ? Icon(o.icon, 'xs') : null,
        o.eyebrow,
      ),
      o.actions.length
        ? el('div', { class: 'ui-panel-header__actions' }, ...o.actions)
        : null,
    ),
    typeof o.title === 'string'
      ? el('h2', { class: 'ui-panel-header__title' }, o.title)
      : o.title,
    o.description
      ? el('p', { class: 'ui-panel-header__description' }, o.description)
      : null,
  )
}

/** A titled group of rows inside a panel. */
export function PanelSection(props) {
  const o = options('PanelSection', props, {
    title: is.string().required,
    meta: is.string(),
    children: is.children().required,
  })
  return el(
    'section',
    { class: 'ui-panel-section' },
    el(
      'h3',
      { class: 'ui-panel-section__title' },
      o.title,
      o.meta ? el('span', { class: 'ui-panel-section__meta' }, o.meta) : null,
    ),
    el('div', { class: 'ui-panel-section__body' }, ...o.children),
  )
}

/**
 * Label on the left, one or more controls on the right.
 *
 * Values can be inherited from a wider scope (a Blender original, the model's
 * own material, later the world defaults). When this row's value replaces the
 * inherited one, pass `override: { from, onReset }`: the row is marked and
 * offers a reset to the inherited value. Pass nothing (or a falsy value) while
 * the row still follows its source, so every editor shows overrides the same
 * way.
 */
export function PropertyRow(props) {
  const o = options('PropertyRow', props, {
    label: is.string(''),
    children: is.children().required,
    stack: is.boolean(),
    override: is.any(),
  })
  const override = o.override
    ? options('PropertyRow.override', o.override, {
        from: is.string().required,
        onReset: is.func().required,
        subject: is.string(),
      })
    : null
  invariant(
    !override || o.label || override.subject,
    'PropertyRow',
    '덮어쓴 행에는 label 또는 override.subject가 필요합니다.',
  )
  const subject = override?.subject || o.label
  const reset = override
    ? el(
        'span',
        { class: 'ui-property__reset' },
        IconButton({
          icon: 'reset',
          label: subject + ' ' + override.from + ' 값으로 되돌리기',
          size: 'sm',
          onClick: override.onReset,
        }),
      )
    : null
  return el(
    'div',
    {
      class: cx(
        'ui-property',
        o.stack && 'ui-property--stack',
        override && 'ui-property--overridden',
      ),
    },
    el(
      'span',
      {
        class: 'ui-property__label',
        title: override ? override.from + ' 값을 덮어썼습니다' : null,
      },
      o.label,
    ),
    // A stacked row keeps its reset on the label line, beside the subject
    // it resets, instead of wrapping under a full-width control.
    o.stack ? reset : null,
    el(
      'div',
      { class: 'ui-property__controls' },
      ...o.children,
      o.stack ? null : reset,
    ),
  )
}

/** Collapsible extra settings. `onToggle` receives the next open state. */
export function Disclosure(props) {
  const o = options('Disclosure', props, {
    summary: is.string().required,
    open: is.boolean(),
    onToggle: is.func(),
    children: is.children().required,
  })
  const details = el(
    'details',
    { class: 'ui-disclosure', open: o.open },
    el(
      'summary',
      {
        class: 'ui-disclosure__summary',
        // Record the choice on click: a pending re-render may replace this
        // element before its toggle event fires.
        onclick: () => o.onToggle?.(!details.open),
      },
      Icon('chevron-right', 'xs'),
      o.summary,
    ),
    el('div', { class: 'ui-disclosure__body' }, ...o.children),
  )
  return details
}

/**
 * A row of controls. `floating` sits over the 3D canvas, `inverse` is the
 * dark selection toolbar, `bar` is the application top bar.
 */
export function Toolbar(props) {
  const o = options('Toolbar', props, {
    label: is.string().required,
    children: is.children().required,
    appearance: is.oneOf(['floating', 'inverse', 'bar'], 'floating'),
    className: is.string(),
    hidden: is.boolean(),
  })
  return el(
    'div',
    {
      role: 'toolbar',
      'aria-label': o.label,
      class: cx(
        'ui-toolbar',
        'ui-toolbar--' + o.appearance,
        viewClass('Toolbar', o.className),
      ),
      hidden: o.hidden,
    },
    ...o.children,
  )
}

export const ToolbarDivider = () =>
  el('span', {
    class: 'ui-toolbar__divider',
    role: 'separator',
    'aria-orientation': 'vertical',
  })

/** Compact clickable token that jumps to a related object. */
export function Chip(props) {
  const o = options('Chip', props, {
    label: is.string().required,
    icon: is.string(),
    key: is.string(),
    onClick: is.func().required,
  })
  return el(
    'button',
    { type: 'button', class: 'ui-chip', 'data-key': o.key, onclick: o.onClick },
    o.icon ? Icon(o.icon, 'xs') : null,
    el('span', {}, o.label),
  )
}

/**
 * Files kept in a library (a model, a motion): one row each with an icon,
 * the name, a detail line and an optional delete button. A row with
 * `onSelect` is a toggle button; `selected` marks the one whose settings are
 * open. `empty` shows when there are none.
 */
export function FileList(props) {
  const o = options('FileList', props, {
    label: is.string().required,
    items: is.array().required,
    empty: is.string('파일이 없습니다.'),
  })
  if (!o.items.length) return el('p', { class: 'ui-file-list__empty' }, o.empty)
  return el(
    'ul',
    { class: 'ui-file-list', 'aria-label': o.label },
    ...o.items.map((item) => {
      const i = options('FileList.item', item, {
        name: is.string().required,
        icon: is.string().required,
        detail: is.string(),
        removeLabel: is.string(),
        onRemove: is.func(),
        onSelect: is.func(),
        selected: is.boolean(),
        key: is.string(),
      })
      invariant(
        !i.onRemove || i.removeLabel,
        'FileList',
        'onRemove에는 removeLabel이 필요합니다.',
      )
      const text = el(
        'span',
        { class: 'ui-file-list__text' },
        el('span', { class: 'ui-file-list__name' }, i.name),
        i.detail
          ? el('span', { class: 'ui-file-list__detail' }, i.detail)
          : null,
      )
      const body = i.onSelect
        ? el(
            'button',
            {
              type: 'button',
              class: 'ui-file-list__select',
              'aria-pressed': String(!!i.selected),
              'data-key': i.key && i.key + '-select',
              onclick: () => i.onSelect(),
            },
            Icon(i.icon, 'sm'),
            text,
          )
        : [Icon(i.icon, 'sm'), text]
      return el(
        'li',
        {
          class: cx(
            'ui-file-list__item',
            i.onSelect && 'ui-file-list__item--selectable',
            i.selected && 'ui-file-list__item--selected',
          ),
        },
        ...[body].flat(),
        i.onRemove
          ? IconButton({
              icon: 'delete',
              label: i.removeLabel,
              size: 'sm',
              key: i.key,
              onClick: i.onRemove,
            })
          : null,
      )
    }),
  )
}

/**
 * A short ordered list the operator edits in place: every row holds the
 * same control and the same row menu (move up, move down, duplicate,
 * remove), and an add menu appends to the end. The list owns how rows move
 * and how many fit; the view only turns the values it gets back into its
 * own format. `marker: 'shuffle'` says the order does not matter.
 */
export function OrderedList(props) {
  const o = options('OrderedList', props, {
    label: is.string().required,
    items: is.array().required,
    onChange: is.func().required,
    key: is.string(),
    marker: is.oneOf(['number', 'shuffle'], 'number'),
    limit: is.number(Infinity),
    empty: is.string('항목이 없습니다.'),
    add: is.any(),
  })
  const items = o.items.map((item) =>
    options('OrderedList.item', item, {
      value: is.any(),
      control: is.node().required,
    }),
  )
  const values = items.map((i) => i.value)
  const full = values.length >= o.limit
  const change = (edit) => {
    const next = [...values]
    edit(next)
    o.onChange(next)
  }
  const move = (from, to) =>
    change((next) => next.splice(to, 0, ...next.splice(from, 1)))
  const rows = items.map((item, i) => {
    const n = i + 1
    const trigger = IconButton({
      icon: 'more',
      label: o.label + ' ' + n + '번 메뉴',
      size: 'sm',
      key: o.key && o.key + '-' + i + '-menu',
    })
    return el(
      'li',
      { class: 'ui-ordered-list__item' },
      el(
        'span',
        { class: 'ui-ordered-list__marker', 'aria-hidden': 'true' },
        o.marker === 'number' ? String(n) : Icon('shuffle', 'xs'),
      ),
      item.control,
      Menu({
        trigger,
        label: o.label + ' ' + n + '번',
        items: [
          i > 0 && {
            label: '위로 옮기기',
            icon: 'arrow-up',
            onSelect: () => move(i, i - 1),
          },
          i < items.length - 1 && {
            label: '아래로 옮기기',
            icon: 'arrow-down',
            onSelect: () => move(i, i + 1),
          },
          {
            label: '복제',
            icon: 'copy',
            disabled: full,
            onSelect: () => change((next) => next.splice(i + 1, 0, values[i])),
          },
          {
            label: '빼기',
            icon: 'delete',
            danger: true,
            onSelect: () => change((next) => next.splice(i, 1)),
          },
        ].filter(Boolean),
      }).element,
    )
  })
  let add = null
  if (o.add) {
    const a = options('OrderedList.add', o.add, {
      label: is.string().required,
      sections: is.any().required,
      empty: is.string(),
    })
    add = full
      ? el(
          'p',
          { class: 'ui-ordered-list__note' },
          '최대 ' + o.limit + '개까지 넣을 수 있습니다.',
        )
      : Menu({
          trigger: Button({
            label: a.label,
            icon: 'add',
            size: 'sm',
            variant: 'ghost',
            key: o.key && o.key + '-add',
          }),
          label: a.label,
          width: 'md',
          placement: 'bottom-start',
          empty: a.empty,
          sections: () =>
            [].concat(a.sections()).map((s) => ({
              heading: s.heading,
              items: s.items.map((entry) => ({
                label: entry.label,
                onSelect: () => change((next) => next.push(entry.value)),
              })),
            })),
        }).element
  }
  return el(
    'div',
    { class: 'ui-ordered-list' },
    rows.length
      ? el(
          'ol',
          { class: 'ui-ordered-list__items', 'aria-label': o.label },
          ...rows,
        )
      : el('p', { class: 'ui-ordered-list__empty' }, o.empty),
    add,
  )
}

export function ChipList(children) {
  return el('div', { class: 'ui-chip-list' }, ...children)
}

export function SceneCaption(props) {
  const o = options('SceneCaption', props, {
    title: is.content().required,
    description: is.content().required,
    eyebrow: is.string(),
    icon: is.string(),
    className: is.string(),
  })
  return el(
    'header',
    { class: cx('ui-scene-caption', viewClass('SceneCaption', o.className)) },
    o.eyebrow
      ? el(
          'span',
          { class: 'ui-scene-caption__eyebrow' },
          o.icon ? Icon(o.icon, 'xs') : null,
          o.eyebrow,
        )
      : null,
    el('h1', { class: 'ui-scene-caption__title' }, o.title),
    el('p', { class: 'ui-scene-caption__description' }, o.description),
  )
}

// `size: 'stage'` fills a large area with one tall subject (a character
// being made) instead of sitting above a property panel.
const previewSizes = Object.freeze({
  panel: [480, 248],
  stage: [800, 1000],
})
export function ObjectPreview(props) {
  const o = options('ObjectPreview', props, {
    label: is.string().required,
    onOrbit: is.func(),
    size: is.oneOf(Object.keys(previewSizes), 'panel'),
  })
  const hint = o.onOrbit && '드래그하거나 방향키를 눌러 모델을 돌려보세요.'
  const [width, height] = previewSizes[o.size]
  const canvas = el('canvas', {
    class: cx('ui-object-preview', 'ui-object-preview--' + o.size),
    role: 'img',
    'aria-label': o.label,
    'aria-description': hint,
    title: hint,
    tabindex: o.onOrbit ? 0 : null,
    width,
    height,
    hidden: true,
  })
  if (!o.onOrbit) return canvas
  let drag = null
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || drag) return
    canvas.setPointerCapture(e.pointerId)
    canvas.focus({ preventScroll: true })
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY }
  })
  canvas.addEventListener('pointermove', (e) => {
    if (drag?.id !== e.pointerId) return
    o.onOrbit(
      ((e.clientX - drag.x) / canvas.clientWidth) * 2 * Math.PI,
      (-(e.clientY - drag.y) / canvas.clientHeight) * Math.PI,
    )
    drag.x = e.clientX
    drag.y = e.clientY
  })
  canvas.addEventListener('lostpointercapture', (e) => {
    if (drag?.id === e.pointerId) drag = null
  })
  canvas.addEventListener('keydown', (e) => {
    const step = Math.PI / 12
    const delta = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }[e.key]
    if (!delta) return
    e.preventDefault()
    e.stopPropagation()
    o.onOrbit(...delta)
  })
  return canvas
}
