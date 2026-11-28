# Tasks

## 1. 경로 계약의 주인 정리

- [x] 1.1 `shared/character-route.mjs`에 `routeLegs(route)`·`routeShape(route)`를 두고, 시간표의 정거장 순서를 `routeLegs`로 만든다. `routeTimeline`은 `radius` 대신 `scale`을 받아 모서리 반지름 규칙을 혼자 가진다.
  - 걷는 선 표본 `routeLine(timeline, spacing)`(표본마다 `leg` 포함)을 옮겨 오고, `web/route-guide.js`의 표본 코드와 `web/characters/cast.js`의 `radius` 계산을 지운다.
  - 검증: 기존 `tests/character-route.test.mjs`가 그대로 통과하고, `routeLegs`·`routeShape`·`routeLine` 시험을 더한다.
- [x] 1.2 `shared/character-body.mjs`에 다음을 둔다.
  - `STAND_IN_HEIGHT`
  - `characterHeight(c, model)`
  - `characterBody(height)`: 반지름은 키의 13%, 단 높이는 10%
  - `web/characters/view.js`·`index.js`는 이 모듈을 부르고, 옛 정의는 지운다. 그림자 0.24는 그대로 둔다.
  - 검증: `npm test`(캐릭터 시험 포함)가 통과하고, `rg "STAND_IN_HEIGHT ="`가 한 곳만 찾는다.
- [x] 1.3 `server/layout.mjs`의 경로에 `avoid`와 `path`(`shape`·`basis`·`y`·`legs`)를 더한다.
  - 거부할 경우: `shape`가 `routeShape`와 다를 때, 구간 수가 `routeLegs`와 다를 때, 한도(구간당 48개, 전체 256개)를 넘을 때.
  - `web/edit-ops.js`의 `setRoute`는 받은 `path`를 버리고, `patchRoute`는 `path` 키를 받으면 예외를 던진다.
  - 검증: `npm test`로 다음을 확인한다. 기존 초안 통과, 올바른 `path` 저장, 지점과 어긋난 `path` 거부, 편집 명령으로 `path`를 쓸 수 없음.
- [x] 1.4 시간표가 유효한 `path`의 꺾임점을 멈추지 않는 정거장으로 펼치고, 높이 `y`를 보간하게 한다. 캐릭터 레이어의 `settle`은 `position[1] + y`에 캐릭터를 세운다.
  - 보간 규칙: 직선은 선형, 원호는 양 끝 사이, 멈춤은 그 지점 높이. 왕복은 거꾸로 걷는다.
  - 경로 안내는 같은 `routeLine`으로 높이를 포함해 그린다.
  - 검증: 단위 시험으로 꺾임점의 둥근 모서리, 높이 보간, 무효한 `path` 무시를 확인한다.

## 2. 칸 지도와 경로 계획(`shared/route-terrain.mjs`)

- [x] 2.1 `walkMap(...)`을 만든다. 얼린 객체이고, 내부 배열은 내보내지 않는다.
  - `map.withItems(boxes)`: 가구 칸을 막은 새 지도를 돌려준다(원본 불변).
  - `map.forBody(body)`: 높이 차에 따른 막힘, 여유 거리, `heightAt`·`clear`·`segmentClear`·`nearestOpen`을 가진 조회기를 돌려준다.
  - 가구 상자 투영은 `itemFootprint(item, box)`로 한다.
  - 검증: 손으로 만든 높이(벽, 탁자, 단상, 계단)와 45° 돌린 가구로 단위 시험한다. 다음도 확인한다. `withItems`가 원본을 바꾸지 않는다. 지도의 칸 배열에 밖에서 손댈 수 없다.
- [x] 2.2 `planRoute(route, { walk, origin })`을 만든다.
  - 단계: 곧은 선 → A\* → 줄 당기기 → 높이 단면 → `routeLine`으로 모서리 검사와 모따기
  - 끈 경로(`avoid: false`)와 길이 없는 경우의 경고도 다룬다.
  - 검증: 단위 시험으로 다음을 확인한다. 벤치를 돌아가는 길이 몸 반지름 여유를 지킨다. 걷는 선이 막힌 칸에 닿지 않는다. 길이 없거나 지점이 막혔을 때 경고를 낸다. 단상 단면이 적은 꺾임점으로 준다.
- [x] 2.3 `routeBasis(...)`(계획기 판본 포함)와 `refreshRoutePaths(layout, terrain)`을 만든다.
  - 검증: 가짜 `terrain`으로 단위 시험한다.
    - 같은 입력이면 아무것도 쓰지 않는다(멱등).
    - 조명 편집은 무시한다.
    - 같은 방 가구가 바뀌면 다시 계산하고, 다른 방 가구는 영향이 없다.
    - 월드 판본이 바뀌면 다시 계산한다.
    - 돌려준 경고가 구간·지점을 가리킨다.

## 3. 스튜디오 연결

- [x] 3.1 `web/scene.js`가 가구 종류별 자기 좌표 상자 `itemBox(kind)`를 알려 주게 한다. `web/route-terrain.js`에 방 형상 표본 수집과 `routeTerrain(world, …)`(`refresh`·`report`)을 만든다.
  - 표본 방법은 광선 대신 삼각형을 칸 기둥으로 자르는 `surfaceHeights`(순수 함수, 단위 시험 포함)로 정하고 `design.md`에 적었다.
  - 실제 사우나에서 확인한 것: 벤치를 따라가는 경로가 벤치 옆으로 돌아간다. 벽 안에 놓인 캐릭터는 벽 윗면(6.2m)이 아니라 제 바닥 높이에 선다. 높이가 다른 바닥이 있는 방은 아직 찾지 않았다. 높이는 단위 시험(단상·계단)과 캐릭터 레이어 시험으로만 확인했다.
- [x] 3.2 `studio.js`의 `change`·`preview`가 `terrain.refresh`를 거치게 한다. 스튜디오를 열 때 낡은 경로가 있으면 기록 한 단계로 다시 계산하고 알림을 띄운다. `editor.routeInfo(id)`에 `warnings`를 더한다.
  - 검증: 브라우저에서 확인한다.
    - 가구를 경로 위로 놓으면 선이 바뀌고, 되돌리기 한 번에 함께 돌아간다.
    - 자동 저장된 초안에 `path`가 실린다.
    - 낡은 경로가 든 초안을 열면 알림이 뜬다.
- [x] 3.3 경로 안내가 경고 구간을 빨간 선으로 그리게 하고, 경로 구역에 **가구와 벽 피하기** `Toggle`과 경고 `Callout`을 더한다(기존 디자인 시스템 컴포넌트).
  - 검증: 브라우저 시험에 선택자를 더한다.
- [x] 3.4 문서를 고친다.
  - `docs/world/README.md`의 캐릭터 경로 항목: 피하기, 경고, 높이, 다시 계산 시점, 열 때 다시 계산을 적고, 가구 충돌 문장을 지운다.
  - `walk-character-routes/design.md`의 비목표·위험 가운데 높이와 가구 회피가 이 변경을 가리키게 한다.
  - 검증: `openspec validate walk-character-routes --strict`와 `openspec validate avoid-route-obstacles --strict`를 통과한다.

## 4. 통합 확인

- [x] 4.1 `tests/character-route-browser.mjs`의 `checkRouteTerrain`이 다음을 확인한다. `npm test`, `npm run build`, `npm run test:browser`를 통과했다.
  - 사우나 벤치를 따라가는 경로를 계획 없이 저장하고 스튜디오를 열면, 알림과 함께 벤치를 돌아가는 `path`가 저장된다. 다시 열면 아무것도 기록하지 않는다.
  - 피하기를 끄면 경고 문구와 곧은 구간이 되고, 켜면 같은 계획으로 돌아온다.
  - 벤치를 옮기면 계획이 바뀌고, 되돌리기 한 번에 벤치와 계획이 함께 돌아온다.
  - 확인하지 않은 것: 공개한 뒤 관람 화면에서 걷는 자리를 표본으로 재는 검사, 실제 방의 높이가 다른 바닥(높이는 단위 시험과 캐릭터 레이어 시험으로만 확인), 빨간 경고 선의 보임새(1px 선이라 주황 바닥에서 잘 보이지 않는다).
