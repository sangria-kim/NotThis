# 이거 아니야 / NotThis

[![Windows용 다운로드](docs/download-windows.svg)](https://github.com/sangria-kim/NotThis/releases/download/v1.0.1-rc.15/NotThis-1.0.1-rc.15-win-x64-setup.exe)

**Windows 11 x64 · 1.0.1-rc.15 시험판 · 설치 파일(.exe)**

화면에 번호를 찍고 AI에 어디를 어떻게 고칠지 전달하는 로컬 앱입니다. Windows에서는 왼쪽 위에 번호가 붙은 파란색·보라색 말풍선이 앱 아이콘입니다.

편집 화면에서는 마우스 휠로 확대·축소하고, 스페이스를 누른 채 드래그해 확대된 화면을 이동합니다.

## 설치

1. 접근 권한이 있는 GitHub 계정으로 로그인하고 위 버튼으로 설치 파일을 받습니다.
2. 설치 파일을 실행해 폴더를 선택합니다. 새 설치의 기본 위치는 **%LOCALAPPDATA%\Programs\NotThis**입니다. 압축 풀기나 추가 런타임 설치는 필요 없습니다.
3. 시작 메뉴에서 **이거 아니야**를 엽니다.

기존 **마크업 노트**는 현재 폴더에 업데이트됩니다. 설치 위치를 자동으로 옮기거나 기존 프로젝트·피드백을 삭제하지 않습니다. 설치 파일은 서명되지 않았으므로 회사 실행 정책을 따르세요.

## 메모를 AI에 전달하기

1. **파일 열기**로 설치 폴더의 **samples** 예제나 작업 파일을 엽니다. 전체 파일 경로를 앱 상단에 붙여넣고 Enter로 열어도 됩니다.
2. 클릭하면 점, 빈 곳을 끌면 영역을 표시합니다. 번호를 끌어 이동하고 우클릭으로 삭제합니다. 번호 옆 입력칸에 메모를 적습니다.
3. 오른쪽 상단 **파일 저장**에서 이름을 입력하고 Enter를 누릅니다. 설치 폴더의 **feedback** 안에 새 하위 폴더가 생깁니다. 다른 곳에 저장하려면 **위치 변경**을 누릅니다. 저장이 끝나면 피드백 폴더의 전체 경로가 클립보드에 복사됩니다.
4. AI에 **original-001.png**(표시 없는 화면), **screen-001.png**(번호 표시), **feedback.md**(번호·좌표·메모)를 함께 전달합니다. **project.afreview**는 앱에서 다시 편집할 때 사용합니다. 앱은 파일을 자동 전송하지 않습니다.

## 지원 형식

| 파일 | 사용 조건 |
| --- | --- |
| PNG · JPG · JPEG | 한 장씩 엽니다. 긴 변 최대 16,384px, 전체 3,200만 픽셀입니다. |
| HTML · HTM | HTML 미리보기를 확대·축소하고 현재 보이는 영역 또는 스크롤 밖을 포함한 전체 페이지를 캡처합니다. 스크립트, 원격 리소스, 페이지 이동, 팝업, 프레임, 심볼릭 링크는 차단합니다. |
| Markdown (.md) | UTF-8 텍스트를 화면으로 표시합니다. 링크·HTML 코드를 실행하지 않습니다. |
| AFREVIEW | 기존 버전 1 프로젝트를 열어 편집합니다. 일반 이미지 외에는 주석 없는 화면 캡처가 저장 묶음의 원본입니다. |

PDF·Word·PowerPoint 원본은 현재 지원하지 않습니다. 이전 마크업 노트 설치 파일은 [이전 릴리스](https://github.com/sangria-kim/NotThis/releases/tag/v1.0.0)에 남겨두었습니다.

## 개발과 검증

~~~
npm test
ELECTRON_EXECUTABLE="/path/to/electron" npm run test:ui
npm run build:win -- "/path/to/electron-v45.0.0-win32-x64.zip"
~~~

Windows 빌드는 검증한 Electron 45.0.0 압축 파일과 NSIS를 사용합니다. 설치 파일은 **dist/NotThis-버전-win-x64-setup.exe**로 생성됩니다. 앱 창 이름·화면 조작은 macOS Electron, 설치 경로·기존 피드백 보존은 Windows 자동 시험으로 확인합니다.
