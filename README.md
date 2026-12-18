<a id="top" name="top"></a>

<h1 align="center">
  <img src="docs/cover.png" width="100%" alt="이거 아니야 · NotThis — 화면 위에 남기는 AI 수정 요청">
</h1>

<p align="center">
  고칠 곳에 <strong>번호</strong>를 찍고, 어떻게 바꿀지 <strong>메모</strong>를 남기세요.<br>
  원본과 표시한 화면, AI 요청서를 한 폴더에 저장합니다.
</p>

<p align="center">
  <a href="https://github.com/sangria-kim/NotThis/releases/download/v1.0.1-rc.22/NotThis-1.0.1-rc.22-win-x64-setup.exe"><img src="docs/download-windows.svg" width="228" alt="Windows용 설치 파일 다운로드"></a>
  <br>
  <sub>Windows 11 x64　·　<a href="https://github.com/sangria-kim/NotThis/releases/tag/v1.0.1-rc.22">1.0.1-rc.22 시험판</a>　·　.exe</sub>
</p>

<p align="center">
  <a href="#설치">설치</a>　·　<a href="#사용법">사용법</a>　·　<a href="#지원-형식">지원 형식</a>　·　<a href="#개발과-검증">개발과 검증</a>
</p>

![주간 매출 리포트의 제목과 판매 수량에 핀을 찍고, 일별 매출 그래프를 영역으로 선택해 메모를 남긴 실제 편집 화면](docs/editor.png)

## 설치

1. 이 저장소에 접근할 수 있는 GitHub 계정으로 로그인한 뒤 **Windows용 다운로드**를 누르세요.
2. 설치 파일을 실행하세요. 앱 종료 안내가 뜨면 작업을 저장하고 **이거 아니야** 또는 **마크업 노트**를 닫은 뒤 **다시 시도**를 누르세요. 같은 창에서 설치를 계속할 수 있습니다.
3. 시작 메뉴에서 **이거 아니야**를 열고, **파일 열기**에서 `samples` 폴더의 예제로 시작해 보세요.

설치 파일은 서명되지 않았습니다. 회사 기기에서는 사내 실행 정책을 확인하세요.

<details>
<summary>설치 위치와 이전 버전 업데이트</summary>

새 설치의 기본 위치는 `%LOCALAPPDATA%\Programs\NotThis`입니다. 기존 설치본과 이전 이름인 **마크업 노트**는 설치된 폴더에서 업데이트됩니다. 기존 프로젝트와 피드백은 그대로 남습니다.

작업 표시줄에 예전 아이콘이 남아 있다면 고정을 해제하고 시작 메뉴에서 **이거 아니야**를 연 뒤 다시 고정하세요. [이전 마크업 노트 설치 파일](https://github.com/sangria-kim/NotThis/releases/tag/v1.0.0)도 받을 수 있습니다.

</details>

## 사용법

**1. 검토할 화면을 엽니다.** 파일을 창에 놓거나 주소창에 파일 경로 또는 웹 주소를 붙여넣고 Enter를 누르세요. HTML은 필요한 부분만 캡처하거나 스크롤 아래까지 전체 화면으로 가져올 수 있습니다.

**2. 고칠 곳을 표시합니다.** 한 지점은 클릭하고, 그래프처럼 넓은 부분은 드래그하세요. 번호마다 메모를 적고 화면 전체에 적용할 내용은 **전체 지시**에 한 번만 적으세요.

> **2번 영역**　지난주 매출을 회색 점선으로 겹쳐 줘.<br>
> **전체 지시**　기존 색상과 카드 배치는 유지해 줘.

**3. 저장하고 피드백을 공유합니다.** 목록 아래 **저장**을 누르고 이름을 입력한 뒤 Enter를 누르세요. 기본적으로 설치 폴더의 `feedback` 아래에 새 폴더가 생기고, 그 경로가 클립보드에 복사됩니다. **위치 변경**으로 다른 상위 폴더를 고를 수 있습니다.

팀 리뷰에는 **`feedback-001.jpg`** 한 장을 전달하세요. 원본 화면 위에 표시한 번호와 영역, 화면 옆이나 아래에 전체 지시와 번호별 메모가 함께 보입니다. 앱을 열 필요가 없습니다. 여러 화면은 화면별로 저장합니다. 합성 이미지가 크기·용량 제한을 넘거나 생성에 실패하면 해당 JPG를 제외하고 기본 파일을 저장하며, 저장 알림에 제외된 수와 사유가 표시됩니다.

AI에 수정 작업을 맡길 때는 아래 세 파일을 사용하세요.

| 전달할 파일 | 용도 |
| --- | --- |
| `original-001.png` | 번호나 테두리가 없는 원본 화면 |
| `screen-001.png` | 수정할 곳에 번호와 영역을 표시한 화면 |
| `feedback.md` | 전체 지시와 번호별 좌표, 메모를 담은 요청서 |

**앱은 피드백을 자동으로 전송하지 않습니다.** 직접 입력한 파일 경로나 URL이 요청서에 포함되므로 공유 전에 비공개 정보가 있는지 확인하세요.

<details>
<summary>핀 이동, 삭제, 확대와 화면 이동</summary>

| 작업 | 조작 |
| --- | --- |
| 핀과 메모 찾기 | 화면의 번호 또는 목록에서 해당 메모 클릭 |
| 핀 또는 영역 추가 | 빈 곳을 클릭하면 핀, 드래그하면 영역 |
| 위치 이동 | 번호 드래그 |
| 삭제 및 페이지 내 번호 재정렬 | 번호 우클릭 또는 목록의 휴지통 클릭 |
| 확대·축소 | Ctrl + 휠 또는 상단 − / + 버튼 |
| 화면 이동 | 휠로 스크롤하거나 스페이스를 누른 채 드래그 |

좌표는 원본 왼쪽 위를 기준으로 한 가로·세로 비율입니다. 영역은 너비와 높이도 표시합니다.

</details>

<details>
<summary>프로젝트 다시 열기와 슬라이드 저장 규칙</summary>

- **다시 편집**하려면 `project.afreview`를 여세요. 원본 파일을 다시 읽지 않고 저장된 화면과 메모를 불러옵니다.
- 로컬 이미지 한 장·HTML·Markdown 또는 이미지 URL을 직접 연 경우 `original/`에도 원본 파일을 복사합니다. HTML에서 불러온 별도의 리소스는 복사하지 않습니다.
- **PowerPoint와 여러 장의 이미지**는 왼쪽 썸네일이나 이전·다음 버튼으로 페이지를 바꿉니다. 메모 번호는 페이지마다 1번부터 시작합니다. 메모를 남긴 페이지만 `original-slide-03.png`, `slide-03.png`, `feedback-slide-03.jpg`처럼 페이지 번호로 내보냅니다.
- **`project.afreview`에는 메모가 없는 페이지까지 모두 포함됩니다.** 일부 페이지만 공유하려면 해당 페이지의 피드백 JPG를 선택하세요.

</details>

<details>
<summary>PowerPoint 원본으로 검토하기</summary>

1. Windows에서 로컬 디스크에 있는 **PPTX 또는 PPT 파일 하나**를 창에 놓거나 **파일 열기**로 선택하세요. PowerPoint에서 로그인이나 권한 확인을 요청하면 해당 창에서 진행하세요.
2. 앱은 원본을 복사하거나 수정하지 않습니다. 이미 열어 둔 문서는 저장된 상태에서만 가져오며 사용자의 창을 닫지 않습니다.
3. PowerPoint가 슬라이드를 임시 이미지로 내보내면 앱에서 불러온 뒤 임시 폴더를 삭제합니다. 저장한 프로젝트에는 모든 슬라이드 이미지가 포함되므로 사내에서 허용된 문서만 사용하세요.

</details>

<details>
<summary>PowerPoint에서 내보낸 슬라이드 이미지 여러 장 열기</summary>

1. 사내 정책상 이미지 저장과 검토가 허용되는 경우, PowerPoint에서 **다른 이름으로 저장**을 선택하고 PNG 또는 JPEG 형식으로 **모든 슬라이드**를 저장하세요.
2. **이거 아니야**에서 **파일 열기**를 눌러 이미지를 여러 장 선택하거나 한꺼번에 창으로 끌어오세요.
3. 파일명이 모두 `슬라이드2.PNG`, `Slide10.JPG`처럼 고유한 슬라이드 번호를 담고 있으면 일부만 골라도 2쪽과 10쪽으로 표시합니다. 그 밖의 파일은 이름 속 숫자를 고려해 정렬하고 1쪽부터 번호를 매깁니다.

</details>

## 지원 형식

| 형식 | 사용 조건 |
| --- | --- |
| PNG · JPG · JPEG | 한 장 또는 최대 500장을 함께 열 수 있습니다. 장당 긴 변은 최대 16,384px, 전체는 3,200만 픽셀입니다. 프로젝트 용량은 최대 200MB입니다. |
| HTML · HTM | 로컬 파일을 열면 수치와 차트를 자동으로 표시합니다. 스크립트가 실행되므로 신뢰하는 파일만 여세요. |
| HTTP(S) 링크 | 한글·퍼센트 인코딩 주소와 같은 사이트의 단축 링크를 지원합니다. PNG·JPG·JPEG 주소는 원본 해상도로 엽니다. |
| Markdown | UTF-8 문서를 화면으로 표시합니다. 링크와 HTML 코드는 실행하지 않습니다. |
| PowerPoint | Windows용 Microsoft PowerPoint가 필요합니다. PPTX는 읽기 전용으로 열고, 구형 PPT와 내부 구조를 확인하기 어려운 문서는 제한된 보기로 엽니다. |
| AFREVIEW | 버전 1 프로젝트를 다시 열어 편집할 수 있습니다. |

<details>
<summary>HTML에서 수치나 차트가 보이지 않을 때</summary>

로컬 HTML은 내장 스크립트와 같은 폴더 및 하위 폴더의 JS·MJS·JSON·CSV를 자동으로 불러옵니다. **정적 미리보기** 안내가 뜨면 HTML을 UTF-8로 저장한 뒤 다시 여세요.

jsDelivr, unpkg, cdnjs를 참조하는 일반적인 Chart.js 4 및 ECharts 5 스크립트는 앱에 포함된 버전으로 표시합니다. 원본 HTML은 변경되지 않습니다. 전체 화면을 캡처할 때는 스크롤 아래쪽의 차트와 수치가 그려지도록 기다립니다.

외부 API, 미지원 CDN, 프레임 및 심볼릭 링크는 차단됩니다. 연결 파일이 빠졌다면 폴더 구조를 복원하거나 데이터가 포함된 HTML로 내보내세요.

</details>

<details>
<summary>웹 페이지나 문서가 열리지 않을 때</summary>

웹 미리보기는 브라우저 로그인 상태를 공유하지 않습니다. 스크립트와 다른 출처의 요청을 차단하므로 로그인이나 외부 SSO가 필요한 페이지는 열리지 않을 수 있습니다.

PowerPoint에서 열람할 수 있어도 사내 정책이 앱 연동이나 슬라이드 이미지 내보내기를 제한하면 가져올 수 없습니다. 제한된 보기에서 원본이 열리지 않으면 PowerPoint에서 직접 연 뒤 같은 파일을 앱에 다시 넣어 보세요. 매크로, 외부 데이터 연결, 삽입된 활성 개체를 감지하면 가져오기를 중단합니다.

PDF와 Word는 직접 열 수 없습니다.

</details>

## 개발과 검증

<details>
<summary>로컬 실행, 테스트 및 Windows 설치 파일 빌드</summary>

~~~sh
npm install --no-package-lock
npm start
npm test
npm run test:ui
npm run build:win -- "/path/to/electron-v45.0.0-win32-x64.zip"
~~~

Windows 빌드에는 체크섬이 일치하는 Electron 45.0.0 압축 파일과 NSIS가 필요합니다. 설치 파일은 `dist/NotThis-버전-win-x64-setup.exe`로 생성됩니다. Windows 자동 테스트에서는 새 설치와 제거, 실행 중인 이전 버전의 종료 안내, 같은 창에서 업데이트 재시도, 피드백 보존과 새 앱 실행을 검증합니다.

[Windows 앱 아이콘](desktop/assets/notthis.ico)과 [Pretendard Variable 1.3.9](renderer/fonts/LICENSE.txt)를 사용합니다. 글꼴과 SIL Open Font License 1.1 사본은 설치 파일에 포함됩니다.

</details>

<p align="center">
  <a href="#top"><img src="docs/notthis.png" width="36" alt="이거 아니야"></a>
  <br>
  <sub><a href="https://github.com/sangria-kim/NotThis/releases">모든 릴리스</a>　·　<a href="#설치">설치 방법</a></sub>
</p>
