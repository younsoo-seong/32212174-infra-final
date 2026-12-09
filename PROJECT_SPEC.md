# ClearLedger 프로젝트 설계 명세서 (PROJECT_SPEC)

본 문서는 ClearLedger 서비스의 요구사항, 아키텍처, SLI/SLO, 보안·가용성 시나리오 및 단계별 구현 로드맵을 정의하는 단일 진실 공급원(Single Source of Truth)입니다.

---

## 1. 서비스 개요
- **서비스명**: ClearLedger
- **대상 사용자**: 소규모 모임·학회·스터디의 총무(관리자) 및 일반 구성원
- **핵심 가치**: 공금 잔액과 입출금 내역, 영수증 증빙을 투명하고 안전하게 공개·관리하는 경량 웹 플랫폼

---

## 2. 핵심 기능 (MVP 3종 + 헬스체크)

| 구분 | 메서드 및 경로 | 접근 권한 | 핵심 동작 및 요구사항 |
| :--- | :--- | :--- | :--- |
| 잔액 확인 | `GET /api/balance` | 구성원(공개 조회) | 현재 공금 잔액 반환, Redis 캐싱 적용 |
| 입출금 내역 확인 | `GET /api/transactions` | 구성원(공개 조회) | 입출금 내역 및 영수증 증빙 정보 반환, Redis 캐싱 적용 |
| 내역 입력 + 영수증 첨부 | `POST /api/transactions` | 총무 전용 (`X-Admin-Token`) | 토큰 인가 검증, 영수증 사진 공유 스토리지 저장, `audit_logs` 감사 로그 기록, 등록 즉시 Redis 캐시 무효화 |
| 헬스체크 | `GET /healthz` | 로드밸런서 / 관측 시스템 | 서비스 정상 상태 확인 (HTTP 200 반환) |

---

## 3. 규모 가정
- **등록 모임 수**: 100개
- **전체 사용자 수**: 2,000명
- **최대 동시 접속자 수**: 200명 (월말 결산 공시 및 회비 마감 시점 기준)

---

## 4. 우선순위 및 수치 목표 (SLI/SLO)

### 1순위: 보안·규제
| 지표(SLI) | 목표(SLO) | 구현 및 검증 기준 |
| :--- | :--- | :--- |
| IaC/컨테이너 정적 취약점 | Trivy / Checkov `HIGH`·`CRITICAL` **0건** | CI 및 로컬 정적 분석 통과 |
| 전송 구간 암호화 | TLS(HTTPS) 적용률 **100%** | Nginx 443 종단, 80 → 301 강제 리다이렉트 |
| 내부 데이터 계층 격리 | DB·Redis·스토리지 외부 직접 접근 **0건** | 내부망 격리 및 방화벽/보안그룹 통제 |
| 비인가 쓰기 요청 차단 | 비인가 `POST` 차단율 **100%** | 유효하지 않은 `X-Admin-Token` 요청에 HTTP 401/403 반환 |
| 회계 변경 감사 추적 | 감사 로그(`audit_logs`) 기록률 **100%** | 모든 내역 등록·변경 트랜잭션에 감사 로그 동시 기록 |

### 2순위: 가용성
| 지표(SLI) | 목표(SLO) | 구현 및 검증 기준 |
| :--- | :--- | :--- |
| 서비스 가용성 | **99.9%** (월 에러버짓 약 43분) | 웹 계층 이중화 및 헬스체크 기반 라우팅 |
| 웹 노드 장애 페일오버 | 웹 서버 1대 장애 시 무중단 페일오버 **10초 이내** | `lb01` 업스트림 헬스체크 및 `web01`/`web02` 이중화 |
| 데이터 백업·복구 목표 | DB 및 영수증 파일 **RPO 15분 / RTO 10분** | 정기 백업 스크립트 및 복구 리허설 검증 |

### 트레이드오프 (후순위 양보 사항)
- **초저비용(비용 효율) 양보**: 웹 계층 이중화(`web01`, `web02`)에 따른 유휴 컴퓨트 비용을 감수하고 가용성을 우선한다.
- **극단적 쓰기 저지연 양보**: 영수증 파일 검증·해시 처리, 공유 스토리지 저장 및 감사 로그(`audit_logs`) 동기 기록으로 인해 쓰기 요청은 **p95 < 400ms** 수준을 허용한다.

---

## 5. 인프라 아키텍처 (Solid Cloud 자원 배치)
Solid Cloud 할당 한도 **6 vCPU / 12 GiB RAM** 중 **5 vCPU / 10 GiB RAM**을 사용합니다.

| 노드명 | 스펙 (vCPU / RAM) | 네트워크 영역 | 역할 및 배치 구성요소 |
| :--- | :--- | :--- | :--- |
| `lb01` | Small (1 vCPU / 2 GiB) | 경계 (DMZ) | Nginx 리버스 프록시 및 로드밸런서, TLS(443, 80→301) 종단, 업로드 크기 5MB 제한, Rate Limit |
| `web01` | Small (1 vCPU / 2 GiB) | 내부망 | Stateless ClearLedger 앱 컨테이너 (1호기) |
| `web02` | Small (1 vCPU / 2 GiB) | 내부망 | Stateless ClearLedger 앱 컨테이너 (2호기, 이중화) |
| `data01` | Medium (2 vCPU / 4 GiB) | 내부망 | DB (MariaDB/PostgreSQL) + Redis (`requirepass` 활성화) + 영수증 공유 스토리지 (MinIO 또는 공유 볼륨) + Prometheus/Grafana 통합 배치 *(향후 운영 확장 시 관측 서버 별도 분리 대상)* |
| **합계** | **5 vCPU / 10 GiB** | — | 한도(6 vCPU / 12 GiB) 대비 1 vCPU / 2 GiB 여유 확보 |

---

## 6. 시나리오 대응 계획 (필수 2종)

### 1) S4 보안 사고 시나리오 (필수)
- **상황**: 더미 총무 토큰 유출 및 비정상 대량 조회·외부 통신 시도 발생
- **대응 절차**:
  1. 이상 트래픽 출발지 방화벽 차단 및 침해 범위 확인
  2. 총무 토큰 즉시 로테이션(교체) 및 재배포
  3. Nginx Rate Limit 정책 적용·강화
  4. 저장소 시크릿 스캔(`gitleaks`) 적용으로 재발 방지

### 2) S1 장애 시나리오 (필수)
- **상황**: 월말 결산 공시 트래픽 집중 중 `web01` 인스턴스(또는 앱 컨테이너) 중단
- **대응 절차**:
  1. Prometheus/Alertmanager 알람을 통한 장애 자동 탐지
  2. `lb01` 헬스체크 전환을 통한 `web02` 무중단 페일오버 소요 시간(목표 10초 이내) 측정
  3. `web01` 복구 및 서비스 풀 재투입
  4. 장애 구간 전후 DB·Redis·영수증 스토리지 데이터 정합성 검증

---

## 7. 전체 Phase 로드맵

| Phase | 브랜치명 | 주요 산출물 및 목표 |
| :--- | :--- | :--- |
| **Phase 0** | `chore/init-setup` | `.gitignore`, `GEMINI.md`, `PROJECT_SPEC.md`, `README.md`, `ai-log.md`, `THIRD_PARTY.md` 초기 보안 방어선 및 명세 세팅 |
| **Phase 1** | `feat/app-mvp` | ClearLedger 백엔드 MVP 3종 + `/healthz`, DB 스키마(`audit_logs` 포함), Redis 캐싱·무효화, 공유 스토리지 연동, 단위/통합 테스트 |
| **Phase 2** | `feat/container-local` | 멀티스테이지 비루트 `Dockerfile`, 로컬 Docker Compose 스택, Trivy 이미지/설정 스캔 및 로컬 재현 검증 |
| **Phase 3** | `feat/terraform-infra` | Solid Cloud IaC (`main.tf`, `variables.tf`, `outputs.tf`, `terraform.tfvars.example`), 네트워크 격리·보안그룹, `fmt`/`validate`/`trivy config` 통과 |
| **Phase 4** | `feat/deploy-tls-lb` | `lb01` Nginx TLS(443, 80→301)·로드밸런싱·5MB 제한, `web01`/`web02` 배포, `data01` 데이터 계층 구축 및 End-to-End 검증 |
| **Phase 5** | `feat/observability-backup` | Prometheus/Grafana 대시보드·알람 구성, DB·영수증 자동 백업 및 RPO/RTO 복구 리허설 |
| **Phase 6** | `feat/scenarios-loadtest` | k6 부하 테스트(동접 200명 기준), S4 보안 사고 대응 및 S1 웹 장애 페일오버 시나리오 실행·측정 |
| **Phase 7** | `docs/final-polish` | 최종 검증 수치 반영, `README.md`·`ai-log.md`·`THIRD_PARTY.md` 마감, 제출물 최종 점검 |
