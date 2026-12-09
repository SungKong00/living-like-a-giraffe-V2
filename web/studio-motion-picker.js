import { Button, Dialog, FileList, Select, TextInput, el } from './ds/index.js'
import { motionChoices, motionGroups } from '../shared/motion-picker.mjs'

export function openMotionPicker(editor, { model, actor, onSelect }) {
  let query = '', group = '', choice = null
  const list = el('div', { class: 'studio-motion-picker__list' })
  const preview = el('div', { class: 'studio-motion-picker__preview' })
  const selection = el('p', { role: 'status' }, actor ? '동작을 고르면 여기서 재생돼요.' : '적용할 동작을 골라 주세요.')
  const apply = Button({ label:'적용', variant:'primary', disabled:true, onClick:() => {
    if (!choice) return
    const id = choice.value
    dialog.close()
    onSelect(id)
  } })
  const previewSession = actor ? editor.motionAudition(actor, preview) : null
  const stamp = c => typeof c.duration === 'number' ? c.duration.toFixed(1)+'초' : ''
  function render() {
    const focused = list.contains(document.activeElement)
    const focusedKey = focused ? document.activeElement.dataset.key : null
    const choices = motionChoices(editor.characterLibrary, {model,room:previewSession?.room,query})
      .filter(row => !group || row.group === group)
    const groups = !group && !query ? ['이 방 추천', ...motionGroups] : motionGroups
    list.replaceChildren(...groups.flatMap(g => {
      const rows = choices.filter(row => g === '이 방 추천' ? row.recommended
        : row.group === g && !(!group && !query && row.recommended))
      if (!rows.length) return []
      return [el('section', { 'aria-label':g },
        el('h3', {}, g),
        FileList({
          label:g,items:rows.map(row => ({
            icon:'motion',name:row.label,key:'pick-motion-'+row.value,
            detail:stamp(row),selected:choice?.value===row.value,
            onSelect:()=>{
              choice=row
              selection.textContent=row.label + (stamp(row) ? ' · '+stamp(row) : '')
              apply.disabled=false
              previewSession?.play(row.value)
              render()
            },
          })),
        })
      )]
    }))
    if (!list.childElementCount)
      list.append(el('p', { role:'status' }, '조건에 맞는 동작이 없어요.'))
    if (focusedKey)
      Array.from(list.querySelectorAll('[data-key]')).find(x=>x.dataset.key===focusedKey)?.focus()
  }
  const dialog = Dialog({
    title:'동작 고르기', description:'골라서 확인한 뒤 적용하면 재생 목록에 추가돼요.', size:'lg',
    children:[
      TextInput({label:'동작 검색',type:'search',placeholder:'예: 방석, 그루브, DJ',onInput:v=>{query=v;render()}}),
      Select({label:'동작 분류',value:'',options:[{value:'',label:'전체'},...motionGroups.map(v=>({value:v,label:v}))],onChange:v=>{group=v;render()}}),
      el('div',{class:'studio-motion-picker'},list,el('div',{},selection,preview)),
    ],
    footer:[Button({label:'취소',variant:'ghost',onClick:()=>dialog.close()}),apply],
    onClose:()=>previewSession?.close(),
  })
  render()
  dialog.open()
}
