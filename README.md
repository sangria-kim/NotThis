# 마크업 노트 · Windows x64 사내 시험판

비공개 저장소의 이 브랜치에서 **Git만으로** 설치 재료와 합성 예제를 받습니다. Windows 11 x64 기준입니다. Node.js, npm, Git LFS, 별도 Electron 런타임 다운로드가 필요하지 않습니다. 설치 파일은 현재 사용자 계정에 설치되며, 서명되지 않았으므로 사내 실행 승인이 필요할 수 있습니다. 회사의 스크립트·앱 실행 정책을 우회하지 마세요.

## 1. Git으로 받기

승인된 GitHub 계정/접속 경로가 있는 사내 PC에서 PowerShell을 엽니다.

~~~
git clone --depth 1 --single-branch --branch dist/windows-1.0.1-rc.1 https://github.com/sangria-kim/artifact-feedback.git markup-note-trial
cd markup-note-trial
.\Prepare-Installer.ps1
~~~

PowerShell 스크립트는 Git으로 받은 3개 조각을 로컬 파일로 합친 뒤 SHA-256과 파일 길이를 검증합니다. 네트워크 접속, 파일 설치, 앱 실행, 기존 설치 변경은 하지 않습니다. 검증 후 만들어지는 파일은 **build/MarkupNote-1.0.1-rc.1-win-x64-setup.exe**입니다.

회사에서 외부 GitHub 접근이 제한되어 있으면, 회사의 승인된 내부 미러에 이 배포 브랜치를 먼저 반입한 뒤 위 명령의 저장소 주소만 내부 미러로 바꾸세요. 등록되지 않은 자격 증명, 개인 자료, 사내 문서를 이 저장소에 올리지 마세요.

## 2. 설치와 테스트

1. 이전 마크업 노트가 실행 중이면 종료합니다.
2. 파일 탐색기에서 위 설치 파일을 실행합니다. **이미 설치된 마크업 노트 1.0.0과 같은 경로에 설치되는 업데이트 시험판**입니다. 병행 설치는 아닙니다. 기존 버전을 유지해야 하거나 PC 정책에서 차단하면 다른 승인된 시험 PC를 사용하세요.
3. **파일 열기**로 fixtures/sample.png를 엽니다. 화면 두 곳을 클릭해 메모를 만들고, ①번을 드래그해 이동한 뒤 ②번을 우클릭으로 삭제합니다.
4. **파일 저장**으로 폴더를 고릅니다. 새 폴더의 번호 PNG와 feedback.md에 이동한 ①번만 있는지 봅니다. project.afreview를 다시 열어 같은 위치와 메모가 보이는지 확인합니다.
5. fixtures/sample.md에서 한글 제목·목록·코드 블록에 표시해 봅니다. fixtures/sample.html은 미리보기에서 원하는 위치로 스크롤한 뒤 캡처합니다. 기존 정책대로 HTML 스크립트와 외부 요청은 실행되지 않습니다.

## 버전과 무결성

- 버전: 1.0.1-rc.1, Windows x64
- 소스: [작업 커밋 f9a25ac](https://github.com/sangria-kim/artifact-feedback/commit/f9a25ac1fd371065635bab30a3fdb1af96cccfd9)
- 설치 파일: 157,773,532 bytes
- SHA-256: 536e266fcf72358a0fd1638f0f0f324f5bb237902a3411c242e5a3500ddc2905
- Git은 받는 과정에만 필요합니다. 설치에는 인터넷·관리자 권한을 요청하도록 설계하지 않았으나, 회사 정책과 실제 Windows 동작은 각 환경에서 확인해야 합니다.
