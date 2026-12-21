# Codex 확장서랍 0.2.1

VS Code에서 Codex 대화를 찾고 정리하는 비공식 확장입니다. 왼쪽은 Codex 확장서랍, 오른쪽 첫 번째 편집기 그룹은 OpenAI의 공식 Codex 대화창입니다. 모델 선택, 메시지 전송, 작업 승인 등은 공식 확장이 담당합니다.

## 설치

1. 평소 사용하던 SSH 창에서 OpenAI의 Codex 확장을 설치하고 로그인합니다.
2. Ctrl+Shift+P → **Extensions: Install from VSIX…**에서 codex-extension-drawer-0.2.1.vsix를 선택합니다. SSH 환경에서는 두 확장이 모두 같은 원격 호스트에 설치됐는지 확인합니다. 작업 폴더는 신뢰 상태여야 합니다.
3. 활동 표시줄에서 **Codex 확장서랍** 말풍선을 선택합니다. 보이지 않으면 명령 팔레트의 **View: Open View…**에서 Codex 확장서랍을 찾습니다.
4. 대화를 누르면 공식 편집기 탭이 열립니다. 화면 아래 출력 창은 Ctrl+J로 접을 수 있습니다.

## 정리

- **상단 그룹**은 프로젝트와 무관한 바로가기입니다. 상단 폴더 아이콘으로 만들거나 대화 우클릭 → 그룹에 추가 또는 제외에서 만듭니다. 여러 그룹에 같은 대화를 넣을 수 있습니다. 그룹 삭제는 원본 대화에 영향을 주지 않습니다.
- **고정 대화**는 그룹 아래, 최근 대화 위에 표시됩니다. 핀을 눌러 고정하거나 해제합니다. 그룹과 고정 대화의 순서는 우클릭 → 위로 이동 / 아래로 이동으로 바꿉니다.
- **최근 대화**는 개별 고정한 항목을 제외하고 마지막 활동 시각 순입니다. 그룹에만 추가한 대화는 최근 목록에도 보입니다. 목록을 보는 동안 15초마다 갱신합니다. 검색은 제목과 경로를 대상으로 합니다.
- 기본 범위는 현재 호스트의 Codex가 현재 계정에 반환하는 보관되지 않은 로컬 대화입니다. 다른 작업 폴더의 제목도 보일 수 있습니다. 설정에서 shelfKR.workspaceOnly를 켜면 시작 경로가 현재 폴더와 일치하는 대화만 표시합니다. 계정을 바꾼 뒤에는 창을 다시 로드하세요.

## 동작 범위

공식 확장에 포함된 Codex 실행 파일(없으면 PATH의 codex)로 별도 app-server를 실행하여 thread/list를 조회합니다. 그룹과 고정 ID는 VS Code 작업 영역 상태에 저장합니다. 대화 본문이나 인증 정보를 별도 파일로 복사하지 않습니다. 0.1 탭 책갈피와는 별개입니다. ChatGPT 웹이나 다른 서버의 대화를 동기화하지 않습니다.

공식 확장의 openai-codex://route/local/ 주소와 chatgpt.conversationEditor를 사용합니다. 공식 확장 업데이트로 이 내부 주소가 바뀔 수 있습니다. 전용 사이드바에서만 제공되는 기능은 기존 Codex 아이콘으로 접근하세요. 다른 작업 폴더에서 시작된 대화는 명령을 보내기 전 경로를 확인하세요.

## 검증

- Node.js 22 이상에서 npm test
- VS Code 1.151.1 Linux x64, OpenAI 확장 26.51215.61830, Codex CLI 0.179.0으로 합성 대화 27개를 조회하고 고정/해제, 공식 편집기 탭의 ID를 검사했습니다. Windows Remote SSH, 실제 계정의 메시지 전송 및 모든 공식 메뉴는 미검증입니다.
- 통합 테스트는 별도 VS Code 프로필에 공식 확장을 설치한 뒤 프로젝트 루트에서 아래와 같이 실행합니다. 테스트용 빈 폴더를 사용하세요.

```sh
CODEX_HOME="$(python3 fixture.py)" code --extensionDevelopmentPath="$PWD" --extensionTestsPath="$PWD/integration.cjs" /path/to/empty-folder
```

패키징은 vsce package --no-dependencies --allow-missing-repository --skip-license 명령을 사용합니다.
