# 마크업 노트

[![Windows용 다운로드](docs/download-windows.svg)](https://github.com/sangria-kim/artifact-feedback/releases/download/v1.0.1-rc.7/MarkupNote-1.0.1-rc.7-win-x64-setup.exe)

**Windows 11 x64 · 1.0.1-rc.7 시험판 · 설치 파일(.exe)**

버튼을 눌러 받은 파일을 실행한 뒤 **설치 위치**에서 폴더를 고르세요. 압축을 풀거나 Git 명령을 실행할 필요가 없습니다. 비공개 저장소 접근 권한이 있는 GitHub 계정으로 로그인해야 합니다.

이 시험판은 HTML·PNG/JPG·Markdown을 지원합니다. 화면 클릭으로 점 메모, 빈 곳 드래그로 영역 메모를 추가합니다. 번호를 끌면 이동하고 우클릭하면 삭제합니다. 이 파일은 서명되지 않았으며, 기존 마크업 노트가 있으면 같은 위치에 업데이트됩니다. 다른 폴더로 옮기려면 기존 앱을 먼저 제거하세요. 회사 실행 정책을 따르세요.

설치 폴더의 **samples**에는 예제가 들어 있고, **feedback**은 파일 저장의 기본 위치입니다. 탐색기에서 복사한 전체 파일 경로를 앱 상단에 붙여넣고 Enter로 열 수 있습니다. 기존 피드백 파일은 업데이트·제거 시 보존합니다.

오른쪽 상단 **파일 저장**을 누른 뒤 이름을 입력하고 Enter를 누르면 기본 **feedback** 폴더 안에 새 저장본을 만듭니다. 다른 폴더에 저장하려면 **위치 변경**을 누르세요.

AI에 전달할 때는 저장 폴더에서 표시 없는 `original-001.png`, 번호 표시 `screen-001.png`, 대상·좌표·변경 요청이 들어 있는 `feedback.md`를 함께 사용하세요. `project.afreview`는 앱에서 다시 열 때 사용합니다. 수정 대상 입력은 선택입니다. 일반 이미지 파일 외에는 주석 없는 화면 캡처를 원본으로 저장하며, 앱에서 자동 전송하지 않습니다.

## 기존 버전 1.0.0 안내

Windows 11 x64에서 이미지, HTML 화면, PowerPoint 슬라이드 위에 번호로 표시하고 메모하는 로컬 데스크톱 앱입니다. 오프라인으로 설치하고 사용할 수 있습니다.

## 다른 PC에 설치하기

**[Windows 11 x64 설치 ZIP 다운로드 (1.0.0)](https://github.com/sangria-kim/artifact-feedback/releases/download/v1.0.0/MarkupNote-1.0.0-win-x64.zip)** · [릴리스 페이지](https://github.com/sangria-kim/artifact-feedback/releases/tag/v1.0.0)

1. 저장소 읽기 권한이 있는 GitHub 계정으로 로그인해 ZIP을 받습니다. 사내 PC에서 GitHub에 접속할 수 없다면 회사에서 승인한 경로로 ZIP을 옮깁니다.
2. ZIP을 우클릭하고 **모두 압축 풀기**를 선택합니다. 압축을 푼 폴더에서 `MarkupNote-1.0.0-win-x64-setup.exe`를 실행합니다.
3. 시작 메뉴에서 **마크업 노트**를 엽니다. ZIP 안의 `MarkupNote-1.0.0-Guide-KO.pdf`에는 화면 예시와 설치·사용 순서가 있습니다. 설치 및 실행은 오프라인으로 가능합니다. PPTX는 PC에 설치된 데스크톱 Microsoft PowerPoint를 사용합니다.

다운로드 링크에서 404가 보이면 계정과 저장소 권한을 확인하세요. 설치 파일은 코드 서명이 없어 사내 보안 정책이 실행을 제한할 수 있습니다. 차단될 때는 사내 IT에 배포 승인을 요청하세요. 원본·프로젝트·내보낸 이미지와 메모는 사내에서만 사용합니다.

## 작업 브랜치의 새 편집 화면

시험판 설치 마법사에서 폴더를 고를 수 있습니다. 기본 위치는 로컬 앱 데이터의 Programs\MarkupNote입니다. 기존 설치를 업데이트하면 현재 위치를 유지합니다. 다른 곳에 설치하려면 기존 앱을 먼저 제거합니다. 저장한 프로젝트와 출력 파일은 그대로 두세요.

위의 1.0.0 설치 링크는 기존 릴리스입니다. 이 브랜치에서 빌드한 시험판에서는 다음 절차를 사용합니다.

1. **파일 열기**로 PNG·JPG/JPEG, HTML/HTM, Markdown(MD)을 엽니다. 파일을 창에 놓아도 됩니다. PDF·Word·PowerPoint 원본은 이번 범위에서 제외했습니다.
2. 일반 화면을 누르면 번호와 메모 입력칸이 생깁니다. 번호를 왼쪽 버튼으로 끌어 위치를 옮기거나, 번호 위를 우클릭해 삭제합니다.
3. **파일 저장**으로 폴더를 선택합니다. 새 하위 폴더에 `project.afreview`, `feedback.md`와 번호 표시 PNG를 저장합니다. 기존 원본과 저장본은 덮어쓰지 않습니다. 복사한 폴더의 `project.afreview`를 **파일 열기**로 다시 편집할 수 있습니다.
4. HTML은 기존 로컬 캡처 방식입니다. 원하는 위치로 스크롤한 뒤 캡처합니다. 스크립트와 외부 요청은 기존대로 차단합니다. Markdown의 제목·목록·인용·코드 블록을 화면으로 표시하며, 링크나 HTML 코드를 실행하지 않습니다.

## 지원 범위

| 파일 | 사용 조건 |
| --- | --- |
| PNG · JPG · JPEG | 한 장씩 엽니다. 긴 변 최대 16,384px, 전체 3,200만 픽셀입니다. |
| HTML · HTM | 정적 HTML, CSS 및 같은 폴더·하위 폴더의 지원 이미지·글꼴을 표시합니다. 자바스크립트, 원격 리소스, 다른 페이지 이동, 팝업, 프레임, 심볼릭 링크는 차단합니다. 스크립트로만 생성하는 화면은 브라우저에서 PNG로 저장한 뒤 여세요. |
| PPTX | Windows에 데스크톱 Microsoft PowerPoint가 설치되어 있어야 합니다. 임시 사본에서 일반 외부 하이퍼링크를 제거하고, 매크로·외부 콘텐츠 연결·포함 개체가 있는 파일은 안내와 함께 중단합니다. PowerPoint가 사본을 읽기 전용으로 열어 최대 500장까지 이미지로 변환합니다. 암호가 걸려 있거나 대화 상자가 필요한 파일은 일반 PPTX 사본으로 준비하세요. |
| AFREVIEW | 버전 1 JSON 프로젝트입니다. 원본 파일과 별도로 로컬 폴더에 보관하세요. 입력과 프로젝트는 최대 200MiB, HTML 개별 리소스는 64MiB입니다. |

앱에는 서버, 로그인, 자동 업데이트, 분석 통신 또는 외부 AI 전송 기능이 없습니다. Windows 메모 복사는 시스템 클립보드 기록과 클라우드 동기화에서 제외하는 표식을 함께 기록합니다. 공유하려는 사람이나 도구에 PNG와 메모를 전달하는 단계는 사용자가 직접 진행합니다.

## 개발 및 오프라인 빌드

실행에는 Electron 45.0.0을 사용합니다. 앱 코드는 외부 npm 런타임 패키지 없이 동작합니다. 아래 명령은 프로젝트 루트에서 실행합니다.

```sh
# 이미 설치한 Electron으로 로컬 실행
electron .

# Node.js 내장 테스트
npm test

# Playwright와 Electron이 설치된 개발 PC에서 GUI 검사
ELECTRON_EXECUTABLE="/path/to/electron" npm run test:ui

# macOS 또는 Linux에서 캐시된 Electron Windows x64 ZIP, unzip, NSIS 3 사용
npm run build:win -- "/path/to/electron-v45.0.0-win32-x64.zip"
```

빌드 스크립트는 ZIP의 SHA-256과 버전을 검사하고 `dist/`에 Windows 설치 EXE 및 `.sha256` 파일을 생성합니다. 설치나 패키징 시 다운로드를 수행하지 않습니다. PowerShell에서 `Get-FileHash .\MarkupNote-1.0.0-win-x64-setup.exe`로 배포본의 SHA-256을 확인할 수 있습니다. 설치 파일에는 코드 서명이 없습니다.

- `desktop/` — 입력 변환, 로컬 미리보기 격리, 프로젝트 검증과 원자적 저장, IPC
- `native/` — Windows PowerPoint COM 변환과 클립보드 쓰기
- `renderer/` — 한국어 화면, 정규화 좌표 기반 캔버스 편집, PNG 합성
- `installer/`, `scripts/` — 오프라인 NSIS 설치·제거 및 패키징
- `tests/fixtures/` — 가상 PNG, JPG, HTML, CSS, 두 장짜리 PPTX

macOS Electron에서 드롭·직접 경로, HTML 로컬 자료와 스크롤 캡처, 편집·저장·재열기·PNG·메모 복사, 가상 다중 슬라이드 프로젝트를 검증합니다. Windows 11에서의 오프라인 설치·실행·제거, 실제 PowerPoint COM 렌더링·기존 문서 유지, Windows 클립보드 보호 표식과 디스플레이 배율 변경은 실기 검증이 남아 있습니다.
