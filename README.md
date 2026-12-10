# ClearLedger

소규모 모임·학회·스터디를 위한 **보안 중심·고가용성 투명 공금 장부 및 영수증 증빙 관리 웹 서비스**입니다.

- **공개 GitHub 저장소**: <!-- TODO: 공개 저장소 주소 기재 -->

---

## 1. 서비스 핵심 기능
1. **회원가입 · 로그인 (Stateless JWT)**: `Authorization: Bearer <token>` 기반 인증으로 다중 웹 서버(`web01`, `web02`) 로드밸런싱 환경에서도 세션이 유지됩니다. (비밀번호 재입력 검증 포함)
2. **모임 관리 및 5단계 역할 제어(RBAC)**: 모임 생성·전환·설정 및 회원 아이디 검색·초대 기능을 제공하며, **회장(`OWNER`) · 부회장(`VICE_OWNER`) · 총무(`TREASURER`) · 감사(`AUDITOR`) · 모임원(`MEMBER`)** 5단계 권한을 API와 UI 모두에서 검증합니다.
3. **모임별 공금 장부 · 증빙 · 내보내기**:
   - **조회 (`GET /api/groups/<id>/balance`, `/transactions`)**: 모임원 전체가 잔액, 카테고리별 지출, 입출금 내역, 영수증·통장 잔액 인증 사진을 조회하며 CSV 및 한글 PDF 결산 보고서 저장을 지원합니다. (Redis Cache-Aside 적용)
   - **등록 · 수정 · 삭제 (`POST/PATCH/DELETE /api/groups/<id>/transactions`)**: `OWNER`, `VICE_OWNER`, `TREASURER`만 가능하며(비인가 요청 HTTP 401/403 차단), 영수증·잔액 사진(5MB·Magic Bytes 검증·SHA-256 해시) 저장, 감사 로그 기록, Redis 캐시 즉시 무효화를 수행합니다.
4. **감사 로그 조회 (`GET /api/groups/<id>/audit`)**: `OWNER`, `VICE_OWNER`, `AUDITOR` 전용으로 입력 기간·등록 기간 이중 조회, 다중 작업 유형 필터, CSV 내보내기를 제공합니다. (`TREASURER` 접근 403 차단)
5. **헬스체크 및 관측성 (`GET /healthz`, `/api/health`, `/metrics`)**: 외부 의존성 없는 `/healthz`(HTTP 200)와 Prometheus 메트릭(`/metrics`)을 제공합니다.

---

## 2. 우선순위 및 SLO 목표 요약

| 우선순위 | 영역 | 핵심 지표(SLI) | 목표(SLO) |
| :--- | :--- | :--- | :--- |
| **1순위** | 보안·규제 | 정적 취약점 (Trivy/Checkov) | `HIGH`·`CRITICAL` 0건 |
| **1순위** | 보안·규제 | 전송 구간 암호화 (TLS/HTTPS) | 100% (80 → 301 리다이렉트) |
| **1순위** | 보안·규제 | 데이터 계층 외부 직접 접근 | 0건 (내부망 격리) |
| **1순위** | 보안·규제 | 비인가 쓰기 요청 차단율 | 100% (HTTP 401/403) |
| **1순위** | 보안·규제 | 회계 변경 감사 로그 기록률 | 100% (`audit_logs`) |
| **2순위** | 가용성 | 서비스 가용성 | 99.9% (월 에러버짓 약 43분) |
| **2순위** | 가용성 | 웹 노드 1대 장애 페일오버 | 10초 이내 무중단 전환 |
| **2순위** | 가용성 | 백업 및 복구 목표 | RPO 15분 / RTO 10분 |

---

## 3. 아키텍처 개요 (초안)

```mermaid
flowchart LR
    Client["사용자 / 총무 (HTTPS 443)"] --> LB["lb01 (DMZ, Large 4 vCPU / 8 GiB)\nNginx TLS · Load Balancer\n업로드 제한 · Rate Limit"]
    subgraph Internal["내부망 (외부 직접 접근 차단)"]
        LB --> Web1["web01 (Large 4 vCPU / 8 GiB)\nClearLedger App Container"]
        LB --> Web2["web02 (Large 4 vCPU / 8 GiB)\nClearLedger App Container"]
        Web1 --> Data["data01 (XLarge 8 vCPU / 16 GiB)\nDB · Redis(requirepass)\n영수증 공유 스토리지\nPrometheus · Grafana"]
        Web2 --> Data
    end
```

---

## 4. 저장소 구조

```text
.
├── .gitignore
├── GEMINI.md                  # AI 에이전트 상시 작업·보안 규칙
├── PROJECT_SPEC.md            # 단일 진실 공급원 설계 명세서
├── README.md                  # 프로젝트 개요 및 검증 결과 요약
├── ai-log.md                  # AI 활용 및 오류 검증 기록
├── THIRD_PARTY.md             # 오픈소스 라이선스 및 출처 명세
├── app/
│   ├── docker-compose.local.yml  # 로컬 통합 실행용 Compose (frontend + backend + redis)
│   ├── backend/                  # Python 3.12 + Flask + Gunicorn REST API 서버
│   │   ├── Dockerfile
│   │   ├── requirements.txt
│   │   ├── app.py / config.py / auth.py / models.py / storage.py / errors.py / extensions.py
│   │   ├── services/             # 장부 집계·필터·CSV/PDF 생성 서비스
│   │   └── routes/               # auth, groups, ledger, system 블루프린트
│   └── frontend/                 # 순수 HTML/CSS/ES6 JS SPA + Nginx 리버스 프록시
│       ├── Dockerfile
│       ├── nginx-main.conf / nginx.conf
│       └── public/
├── evidence/                  # Trivy 취약점 스캔 등 검증 증빙 스크린샷
├── terraform/                 # (Phase 3 예정) Solid Cloud IaC 코드
├── deploy/                    # (Phase 4~5 예정) Nginx TLS, 모니터링, 백업 설정
└── tests/                     # (Phase 6 예정) k6 부하 테스트 및 시나리오 검증 스크립트
```

---

## 5. 실행 및 재현 방법

### 1) 로컬 컨테이너 스택 실행 (Phase 1~2 완료)
```bash
docker compose -f app/docker-compose.local.yml up -d --build
```
- **웹 서비스 접속**: `http://localhost:8080`
- **헬스체크 및 메트릭**: `http://localhost:8080/healthz`, `http://localhost:8080/metrics`
- **종료**: `docker compose -f app/docker-compose.local.yml down`

> **참고**: 클라우드 인프라(Solid Cloud) 배포 및 TLS 적용 절차는 **Phase 3~4** 완료 후 추가됩니다.

---

## 6. 주요 검증 수치 요약 (측정 예정)

| 검증 항목 | 목표치 | 실측 결과 | 검증 도구 / 시나리오 |
| :--- | :--- | :--- | :--- |
| IaC / 컨테이너 취약점 (`HIGH`·`CRITICAL`) | 0건 | *측정 예정* | Trivy / Checkov |
| 시크릿 유출 탐지 | 0건 | *측정 예정* | gitleaks |
| 비인가 쓰기 요청 차단율 | 100% | *측정 예정* | API 보안 테스트 |
| 동접 1,000명 기준 쓰기 p95 지연시간 | < 400ms | *측정 예정* | k6 부하 테스트 |
| `web01` 중단 시 무중단 페일오버 시간 | ≤ 10초 | *측정 예정* | S1 장애 시나리오 |
| DB 및 영수증 백업·복구 (RPO / RTO) | 15분 / 10분 | *측정 예정* | 백업·복구 리허설 |
