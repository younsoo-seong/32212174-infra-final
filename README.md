# ClearLedger

소규모 모임·학회·스터디를 위한 **보안 중심·고가용성 투명 공금 장부 및 영수증 증빙 관리 웹 서비스**입니다.

- **공개 GitHub 저장소**: <!-- TODO: 공개 저장소 주소 기재 -->

---

## 1. 서비스 핵심 기능
1. **잔액 확인 (`GET /api/balance`)**: 모임 공금의 현재 잔액을 조회합니다. (Redis 캐싱 적용)
2. **입출금 내역 확인 (`GET /api/transactions`)**: 입출금 내역과 영수증 증빙을 투명하게 조회합니다. (Redis 캐싱 적용)
3. **총무 전용 내역 입력 및 영수증 첨부 (`POST /api/transactions`)**: `X-Admin-Token` 인가를 통과한 총무만 내역과 영수증 사진을 등록할 수 있으며, 공유 스토리지 저장·`audit_logs` 감사 로그 기록·Redis 캐시 즉시 무효화를 수행합니다.
4. **헬스체크 (`GET /healthz`)**: 로드밸런서 및 모니터링 시스템용 상태 확인 엔드포인트(HTTP 200)를 제공합니다.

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
    Client["사용자 / 총무 (HTTPS 443)"] --> LB["lb01 (DMZ, 1 vCPU / 2 GiB)\nNginx TLS · Load Balancer\n5MB 제한 · Rate Limit"]
    subgraph Internal["내부망 (외부 직접 접근 차단)"]
        LB --> Web1["web01 (1 vCPU / 2 GiB)\nClearLedger App Container"]
        LB --> Web2["web02 (1 vCPU / 2 GiB)\nClearLedger App Container"]
        Web1 --> Data["data01 (2 vCPU / 4 GiB)\nDB · Redis(requirepass)\n영수증 공유 스토리지\nPrometheus · Grafana"]
        Web2 --> Data
    end
```

---

## 4. 저장소 구조 (예정)

```text
.
├── .gitignore
├── GEMINI.md             # AI 에이전트 상시 작업·보안 규칙
├── PROJECT_SPEC.md       # 단일 진실 공급원 설계 명세서
├── README.md             # 프로젝트 개요 및 검증 결과 요약
├── ai-log.md             # AI 활용 및 오류 검증 기록
├── THIRD_PARTY.md        # 오픈소스 라이선스 및 출처 명세
├── app/                  # (Phase 1 예정) 백엔드 앱, 테스트, Dockerfile
├── terraform/            # (Phase 3 예정) Solid Cloud IaC 코드
├── deploy/               # (Phase 4~5 예정) Nginx, 모니터링, 백업 설정
└── tests/                # (Phase 6 예정) k6 부하 테스트 및 시나리오 검증 스크립트
```

---

## 5. 실행 및 재현 방법
> **안내**: 로컬 컨테이너 실행 및 클라우드 인프라 배포·재현 절차는 **Phase 2(컨테이너/로컬 스택)** 및 **Phase 4(클라우드 배포/TLS)** 완료 후 업데이트될 예정입니다.

---

## 6. 주요 검증 수치 요약 (측정 예정)

| 검증 항목 | 목표치 | 실측 결과 | 검증 도구 / 시나리오 |
| :--- | :--- | :--- | :--- |
| IaC / 컨테이너 취약점 (`HIGH`·`CRITICAL`) | 0건 | *측정 예정* | Trivy / Checkov |
| 시크릿 유출 탐지 | 0건 | *측정 예정* | gitleaks |
| 비인가 쓰기 요청 차단율 | 100% | *측정 예정* | API 보안 테스트 |
| 동접 200명 기준 쓰기 p95 지연시간 | < 400ms | *측정 예정* | k6 부하 테스트 |
| `web01` 중단 시 무중단 페일오버 시간 | ≤ 10초 | *측정 예정* | S1 장애 시나리오 |
| DB 및 영수증 백업·복구 (RPO / RTO) | 15분 / 10분 | *측정 예정* | 백업·복구 리허설 |
