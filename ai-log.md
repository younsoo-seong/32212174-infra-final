# AI 활용 및 오류 검증 기록 (ai-log)

본 문서는 ClearLedger 프로젝트 수행 과정에서 AI 도구를 활용한 범위, 사전 지침(하네스), 결과 검증 방법, 그리고 AI가 생성한 오류를 발견·수정한 사례를 기록합니다.

---

## 1. AI 활용 원칙 및 하네스 설정
- **역할 분담**:
  - **Gemini App**: 초기 요구사항 정리, 아키텍처 설계, 트레이드오프 검토 및 Phase별 작업 프롬프트 설계
  - **Antigravity (Review-driven 구현)**: 브랜치 기반 코드·문서 작성 및 명령 실행 전 사전 설명·승인 절차 준수
- **상시 지침 (`GEMINI.md`) 적용**:
  - 모든 세션에서 `GEMINI.md`와 `PROJECT_SPEC.md`를 기준으로 일관된 보안·컨테이너·IaC 통과 조건을 유지한다.
- **시크릿 차단 원칙**:
  - 실제 API 키, 비밀번호, 토큰, 공인 IP, 인증서 및 상태 파일(`.env`, `terraform.tfvars`, `*.tfstate`, `*.pem`, `*.key`, `kubeconfig`)은 AI 컨텍스트에 제공하거나 출력·커밋하지 않는다.
- **검증 및 승인 경계**:
  - 모든 AI 산출물은 정적 분석(`trivy`, `gitleaks`, `terraform validate`), 자동화 테스트, 직접 diff 검토를 통해 검증하며, 파괴적 명령(`terraform apply/destroy`, `git commit/push` 등)은 사람이 최종 검토 후 승인한다.

---

## 2. Phase별 AI 활용 및 검증 기록

| Phase | 작업 내용 | 사용 도구 | AI 산출물 | 본인 검증 방법 | 결과 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Phase 0 | 초기 보안 방어선(`.gitignore`) 및 프로젝트 지침·명세 문서 6종 세팅 | Gemini App, Antigravity | `.gitignore`, `GEMINI.md`, `PROJECT_SPEC.md`, `README.md`, `ai-log.md`, `THIRD_PARTY.md` | 브랜치(`chore/init-setup`) 확인, `git diff` 및 민감 정보 미포함 여부·명세 항목 대조 검토 | 완료 |
| Phase 1 | ClearLedger 백엔드·프론트엔드 분리 풀스택 구현 (Stateless JWT, 모임 관리, 5단계 RBAC, 장부·증빙·PDF/CSV, 감사 로그, Redis 캐싱) | Gemini App, Antigravity | `app/backend/`(Flask+PyJWT+SQLAlchemy+Redis+fpdf2+Prometheus), `app/frontend/`(순수 HTML/CSS/ES6 JS SPA+Nginx), `PROJECT_SPEC.md`, `THIRD_PARTY.md` | `py_compile`, `node --check`, E2E API·RBAC·캐시·증빙·PDF·다중필터 자동 검증 | 완료 |
| Phase 2 | 멀티스테이지 비루트(`USER 10001`, `/home/appuser`) 컨테이너화 및 로컬 스택 구성 | Gemini App, Antigravity | `app/backend/Dockerfile`, `app/frontend/Dockerfile`, `app/docker-compose.local.yml`, `evidence/01-trivy-*.png` | `docker build`, Trivy 이미지 스캔(`HIGH`/`CRITICAL` 0건), `/healthz`·`/nginx-health`·비루트 UID 확인 | 완료 |
| Phase 3 | Solid Cloud Shared Network 기반 IaC(`terraform/`) 구성 및 규모 가정 상향(동접 1,000명·통합 데이터/관측 노드 I/O·메모리 여유 확보)에 따른 컴퓨트 오퍼링 상향(`5 vCPU / 10 GiB` → `20 vCPU / 40 GiB`: Large 3대 + XLarge 1대) 및 Rego 정책 동기화 | Gemini App, Antigravity | `terraform/`(`provider.tf`, `variables.tf`, `data.tf`, `main.tf`, `outputs.tf`, `modules/*`, `policies/*.rego`), `PROJECT_SPEC.md`, `README.md` | `terraform validate`, `terraform fmt -check`, `trivy config`(Rego 커스텀 정책 포함) 0건 통과 | 완료(적용 전) |
| Phase 4 | *(작성 예정)* | | | | |
| Phase 5 | *(작성 예정)* | | | | |
| Phase 6 | *(작성 예정)* | | | | |
| Phase 7 | *(작성 예정)* | | | | |

---

## 3. AI 오류 및 수정 사례 분석 (최소 2건 이상 기록)

### 사례 1
- **사례 번호**: #1
- **발생 Phase**: Phase 2 (컨테이너화 및 보안 스캔)
- **AI가 생성한 잘못된 내용**: 초기 `Dockerfile`에서 비루트 사용자(`USER 10001`)를 생성할 때 홈 디렉터리(`/home/appuser`) 및 Nginx 런타임 쓰기 경로(`/var/cache/nginx`, `/var/log/nginx`) 소유권을 충분히 지정하지 않았고, OS 패키지 업그레이드(`apt-get upgrade` / `apk upgrade`)가 빠져 베이스 이미지 취약점이 잔존함.
- **발견한 검증 방법**: `docker build` 후 컨테이너 기동 테스트 및 `trivy image` 정적 취약점 스캔 (`evidence/01-trivy-before-fix.png`).
- **원인 분석**: 비루트 UID `10001` 프로세스가 홈 디렉터리·임시 캐시 경로에 접근할 권한이 필요하며, 고정 태그(`python:3.12-slim`, `nginx:1.27-alpine`) 베이스 이미지에도 최신 OS 보안 패치를 별도로 반영해야 함을 간과함.
- **수정 내역 및 재발 방지**: 양쪽 `Dockerfile`에 `-d /home/appuser -m` / `-h /home/appuser` 및 디렉터리 `chown 10001:10001`을 명시하고, `apt-get upgrade -y` / `apk upgrade --no-cache`를 추가해 `Trivy HIGH/CRITICAL 0건`을 달성함 (`evidence/01-trivy-after-fix.png`).

---

### 사례 2
- **사례 번호**: #2
- **발생 Phase**: Phase 1 (JWT 보안 검증 및 프론트엔드 드롭다운 UI)
- **AI가 생성한 잘못된 내용**: (1) `JWT_SECRET` 길이를 검증하지 않아 32바이트 미만 키 설정 시 PyJWT `InsecureKeyLengthWarning`이 발생하고 약한 키로도 토큰이 발급됨. (2) macOS Chrome에서 기본 `<select>` 태그를 그대로 사용해 팝업 메뉴가 버튼 좌측으로 치우치고 여백이 어긋나는 현상 발생.
- **발견한 검증 방법**: 백엔드 컨테이너 실행 로그(`InsecureKeyLengthWarning`) 점검 및 로컬 브라우저(`http://localhost:8080`) UI 직접 확인.
- **원인 분석**: RFC 7518 HS256 최소 키 길이(32바이트) 검증을 애플리케이션 시작·인증 경계에 강제하지 않았고, OS 기본 `<select>` 팝업은 웹 CSS로 위치·내부 체크 여백 제어가 불가능함을 간과함.
- **수정 내역 및 재발 방지**: `auth.py`에서 `JWT_SECRET < 32`바이트 시 HTTP 503(Fail-closed) 차단으로 보완하고, 프론트엔드의 모든 `<select>`를 커스텀 드롭다운(`js/selects.js`)으로 교체해 위치 정렬 및 다중 선택 필터를 구현함.
