import {test} from 'node:test'
import assert from 'node:assert/strict'
import {motionChoices, routeWalkChoice} from '../shared/motion-picker.mjs'
const model='clay'
const file=(id,name,clips,compatible=true)=>({id,name,matched:{clay:compatible?23:0},clips:clips.map(name=>({name,duration:2}))})
const old='ba0c1d9f809a385a/Kimodo · 천천히 걷기'
const fresh='70d71e825ca265b1/Kimodo · 가벼운 기본 걷기'
const base=file('ba0c1d9f809a385a','원본',['Kimodo · 천천히 걷기'])
const last=file('70d71e825ca265b1','교정',['Kimodo · 가벼운 기본 걷기'])
test('explicit replacements are hidden for new choices but never change the saved value',()=>{
 const library={motions:[base,last]}
 assert.deepEqual(motionChoices(library,{model}).map(x=>x.value),[fresh])
 const selected=motionChoices(library,{model,current:old})
 assert.ok(selected.find(x=>x.value===old).previous)
 assert.ok(!motionChoices(library,{model,query:'천천히 걷기'}).some(x=>x.value===old))
 assert.equal(routeWalkChoice(library,model),fresh)
 assert.equal(routeWalkChoice({motions:[base,{...last,matched:{clay:0}}]},model),old)
})
test('two intentional groove variants are searchable by a common name',()=>{
 const library={motions:[file('b12c58de69aadd34','파티',['옥상 춤 · 느긋한 그루브']),file('928ca3d9ccefdf1b','파티',['옥상 춤 · 상하 바운스 강한 실험'])]}
 assert.deepEqual(motionChoices(library,{model,room:'rooftop',query:'그루브'}).map(x=>x.label),['옥상 그루브 · 기본','옥상 그루브 · 강한 바운스'])
})
test('unrelated duplicates with equal titles are not deduplicated and have identifiable labels',()=>{
 const rows=motionChoices({motions:[file('11111111','동일',['인사']),file('22222222','동일',['인사'])]},{model})
 assert.equal(rows.length,2)
 assert.notEqual(rows[0].label,rows[1].label)
 assert.ok(rows.every(x=>!x.previous && !x.label.includes('(2)')))
})

test('club and festival choreography is listed with dances and recommended for the rooftop',()=>{
 const titles=['하우스 잭 · 낮게 타는 잭','하우스 크로스 · 뒤 교차 후 앞 대각선','상체 펌프 · 낮고 높게 교대','러닝맨 셔플 · 일정한 교대','페스티벌 드롭 · 양팔 두 번 올리기']
 const library={motions:[file('c94904ed16ae706c','클럽과 페스티벌 · 옥상 춤',titles)]}
 assert.ok(motionChoices(library,{model}).every(x=>x.group==='춤·파티' && !x.recommended))
 assert.ok(motionChoices(library,{model,room:'rooftop'}).every(x=>x.recommended))
})
