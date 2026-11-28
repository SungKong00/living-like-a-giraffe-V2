# Tasks

## 1. 옷의 색과 핏 (자료실·서버·장면)

- [x] 1.1 `shared/wear-fits.mjs`에 핏 키·이름·범위 표를 두고, `modelFacts`의 착용물에 `paint`와 `fits`를 더한다. 정장 GLB의 다섯 옷에 주된 재질과 원본 색이 나오고 핏은 비어 있는 것으로 확인한다.
- [x] 1.2 `server/layout.mjs`의 캐릭터에 `colors`·`fit`을 더하고 형식과 범위를 검증한다. 단위 테스트로 잘못된 색·키·범위가 거부되는 것을 확인한다.
- [x] 1.3 `web/characters/view.js`가 캐릭터마다 색 재질을 복제하고 핏 모프 영향값을 적용한다. 같은 모델 두 캐릭터 중 하나만 색이 바뀌고, 핏 키를 더한 시험 GLB에서 슬라이더 값이 메시에 반영되는 것으로 확인한다.

## 2. 디자인 시스템

- [x] 2.1 `ObjectPreview`에 무대 크기(`size: 'stage'`)를 더하고 문서 표를 갱신한다. (`edit-motion-playlist`의 디자인 시스템 변경이 들어간 뒤)

## 3. 만들기 화면

- [x] 3.1 `web/studio-character-creator.js`에 종·체형·의상 탭 패널과 무대 막대를 만든다. 체형은 머리·몸 묶음과 되돌리기, 의상은 입기·색·핏을 보인다.
- [x] 3.2 `web/studio.js`에 만들기 상태, 무대 미리보기, `openCreator`·`finishCreating` 명령을 더하고, `addCharacter`(추가 메뉴)가 만들기 화면을 열게 한다. 배치·완료·취소·Esc·선택 변경이 명세대로 동작하는 것으로 확인한다.
- [x] 3.3 `characterInspector`를 생김새 요약 + 배치·동작·경로·관람·점토로 정리한다. (`edit-motion-playlist`의 `studio-inspectors.js` 변경이 들어간 뒤)

## 4. 문서와 검증

- [x] 4.1 `docs/world/README.md` 의상 베이스 절에 핏 키를 웹에서 조절하는 조건(모프 타깃으로 남기기, `colorMaterials`)을 적는다. `docs/design-system/README.md` 표와 `web/AGENTS.md` 스튜디오 절을 갱신한다.
- [ ] 4.2 브라우저 테스트의 캐릭터 추가 흐름을 만들기 화면에 맞게 고치고 `npm test`, `npm run build`, `npm run test:browser`를 통과한다.
