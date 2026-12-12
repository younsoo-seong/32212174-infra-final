# ClearLedger 클라우드 인프라 설계·구축·보안 및 장애 대응 최종 보고서

- **프로젝트명:** ClearLedger (대학 동아리·학회 투명 회비 장부 플랫폼)
- **작성자:** 성윤수 (학번: 32212174)
- **제출 일자:** 2026년 12월 12일
- **공개 GitHub 저장소:** https://github.com/younsoo-seong/32212174-infra-final

---

## 1. 서비스 개요 및 요구사항 정의 (SLI / SLO)

### 1-1. 배경 및 서비스 특성
대학 내 동아리·학생회·학회는 매달 회비 납부와 영수증 증빙을 수기 엑셀이나 메신저 공지로 공유하면서 **① 내역 위·변조 의심**, **② 월말·축제 결산 공시 직전 동시 조회 폭주로 인한 서버 지연**, **③ 총무 계정 탈취 시 전체 장부 유출 위험**이라는 구조적 문제를 겪고 있다.

**ClearLedger**는 이러한 문제를 해결하기 위해 설계된 3-Tier 클라우드 기반 투명 회비 장부 플랫폼으로, 다음 핵심 기능을 제공한다.
- **권한 분리(RBAC):** 회장/총무(`OWNER`/`TREASURER`)만 수입·지출 내역 및 영수증 증빙 이미지를 등록·수정할 수 있으며, 일반 부원(`MEMBER`)은 실시간 잔액과 거래 내역·영수증 원본을 읽기 전용으로 검증한다.
- **불변 감사 로그(Audit Trail):** 모든 장부 생성·변경 이력과 접근 내역을 데이터베이스 감사 테이블과 백엔드 구조화 로그에 기록한다.
- **월말 결산 공시 고가용성:** 다수 부원이 동시에 잔액과 영수증을 조회하는 피크 타임에도 무중단 응답과 빠른 조회 속도를 보장한다.

### 1-2. 서비스 수준 지표(SLI) 및 목표(SLO) 달성 요약
서비스의 신뢰성과 보안을 정량적으로 검증하기 위해 4대 핵심 영역의 SLI/SLO를 수립하였으며, 실제 부하·장애·보안 실험을 통해 모든 목표를 초과 달성하였다.

| 구분 | 서비스 수준 지표 (SLI) | 목표 (SLO) | 실측 결과 | 달성 여부 |
| :--- | :--- | :--- | :--- | :--- |
| **가용성 (Availability)** | 정상 응답(`2xx`) 비율 (`web01` 강제 중단 주입 포함) | **>= 99.5%** | **99.93%** (4,454 / 4,457건 성공) | **달성** |
| **응답 지연 (Latency)** | 50 VU 동시 조회 시 `p95` 응답 시간 | **<= 300 ms** | **81.52 ms** (Redis 캐시 적용 후) | **달성** |
| **데이터 복구 (RPO/RTO)** | 백업 시점 기준 데이터 손실 한계 / 전체 복구 시간 | RPO <= 24h / RTO <= 10m | **RPO = 1초** / **RTO = 13초** | **달성** |
| **보안 및 정책 준수** | IaC 보안 위반 건수 / 버스트 API 남용 차단율 | 위반 0건 / 버스트 차단 | Trivy·Gitleaks **0건** / `429` 즉시 차단 | **달성** |

---

## 2. 인프라 아키텍처 및 네트워크·보안 설계

### 2-1. 3-Tier 고가용성 네트워크 및 서버 아키텍처
Solid Cloud IaaS 환경 위에 퍼블릭 접점 계층(**LB Tier**), 비즈니스 로직 계층(**Web/App Tier**), 영속 데이터 및 관측 계층(**Data & Observability Tier**)을 격리된 서브넷으로 배치하였다. 단일 장애점(SPOF)을 제거하기 위해 웹/애플리케이션 노드는 서로 다른 서브넷(`web01`, `web02`)에 2중화 분산 배치하였다.

```mermaid
flowchart TB
    User["동아리 부원 / 총무<br/>(HTTPS :443)"] --> LB["LB Tier: lb01 (10.0.10.136 / 10.0.11.227)<br/>Nginx TLS 1.2/1.3 종료 + Rate Limit (10r/s)"]
    
    subgraph WebTier ["Web / App Tier (2중화 Active-Active 분산 배치)"]
        WEB1["web01 (10.0.12.4)<br/>Frontend + Flask Backend (:8090)<br/>UFW Egress Default Deny"]
        WEB2["web02 (10.0.11.241)<br/>Frontend + Backend (:8090)<br/>UFW Egress Default Deny"]
    end

    subgraph DataTier ["Data & Observability Tier (10.0.12.41)"]
        DB["MariaDB 10.11 (:3306)<br/>회비·거래·감사 로그"]
        REDIS["Redis 7 (:6379)<br/>잔액·거래내역 캐시 (TTL)"]
        MINIO["MinIO (:9000)<br/>영수증 증빙 오브젝트"]
        MON["Prometheus (:9090) & Grafana (:3000)<br/>실시간 메트릭 수집·시각화"]
    end

    LB -->|Proxy + Next Upstream| WEB1
    LB -->|Proxy + Next Upstream| WEB2
    WEB1 & WEB2 --> DB
    WEB1 & WEB2 --> REDIS
    WEB1 & WEB2 --> MINIO
    MON -.->|Metrics Scrape 15s| LB & WEB1 & WEB2 & DB
```

### 2-2. 노드별 역할 및 리소스 사양 명세
| 노드명 | 계층 | 사설 IP | vCPU / RAM / Disk | 주요 실행 서비스 및 역할 |
| :--- | :--- | :--- | :--- | :--- |
| **`lb01`** | LB Tier | `10.0.10.136` | 2 vCPU / 2 GB / 20 GB | Nginx 리버스 프록시, HTTP→HTTPS 강제 리다이렉트, TLS 종료, `/api/` Rate Limiting(`10r/s`), 업스트림 헬스체크 |
| **`web01`** | Web Tier | `10.0.12.4` | 2 vCPU / 4 GB / 30 GB | `clearledger-frontend`, `clearledger-backend` (`:8090`, 비루트 `USER 10001`), `node-exporter` |
| **`web02`** | Web Tier | `10.0.11.241` | 2 vCPU / 4 GB / 30 GB | `clearledger-frontend`, `clearledger-backend` (`:8090`, 무중단 2중화 페일오버 노드), `node-exporter` |
| **`data01`** | Data/Obs | `10.0.12.41` | 4 vCPU / 8 GB / 80 GB | MariaDB 10.11, Redis 7, MinIO, Prometheus, Grafana, `mysqld-exporter`, `backup.sh`/`restore.sh` |

### 2-3. 네트워크 방화벽(UFW) 및 계층 간 최소 권한 통제
모든 노드는 기본 인바운드 차단(`default deny incoming`) 정책을 적용하고, 업무 수행에 필수적인 포트만 출발지 IP/서브넷 단위로 개방하였다. 특히 웹 티어는 침해 사고 시 외부 C2 통신 및 데이터 반출을 차단하기 위해 기본 아웃바운드 차단(`default deny outgoing`) 정책을 적용하였다.

| 대상 노드 | 방향 | 허용 포트 / 프로토콜 | 허용 출발지 / 목적지 | 통제 목적 |
| :--- | :--- | :--- | :--- | :--- |
| **`lb01`** | Inbound | `80/tcp`, `443/tcp` | `0.0.0.0/0` (외부 사용자) | 웹 서비스 접속 및 HTTPS 리다이렉트 |
| **`lb01`** | Inbound | `22/tcp`, `9100/tcp` | `10.0.0.0/8` / `10.0.11.227` | 원격 관리 SSH 및 Prometheus 메트릭 수집 |
| **`web01`, `web02`** | Inbound | `8090/tcp` | `lb01` 전용 | LB를 거치지 않은 직접 외부 우회 접근 차단 |
| **`web01`, `web02`** | Outbound | `3306`, `6379`, `9000`, `53/udp` | `10.0.0.0/8` 내부망 및 DNS | 외부 임의 인터넷 아웃바운드 100% 차단 |
| **`data01`** | Inbound | `3306`, `6379`, `9000` | `web01`, `web02` 서브넷 전용 | 웹 애플리케이션의 DB·캐시·오브젝트 접근만 허용 |
| **`data01`** | Inbound | `3000/tcp`, `9090/tcp` | 관리자 IP 대역 | Grafana 대시보드 및 Prometheus 조회 |

### 2-4. IaC 기반 DevSecOps CI/CD 파이프라인
수동 콘솔 설정으로 인한 구성 드리프트(Configuration Drift)와 휴먼 에러를 방지하기 위해 **Terraform(인프라 프로비저닝)**과 **Ansible(OS 하드닝 및 서비스 배포)**을 코드로 관리하고, GitHub Actions CI 파이프라인에서 병합 전 정적 보안 검증(Shift-Left)을 강제하였다.

```mermaid
flowchart LR
    Dev["개발자 로컬<br/>(pre-commit gitleaks)"] --> Branch["Feature Branch<br/>(infra/*, sec/*, docs/*)"]
    Branch -->|Pull Request| CI["GitHub Actions CI"]
    CI --> TF["1. terraform fmt & validate"]
    TF --> Trivy["2. Trivy IaC & Rego PaC<br/>(HIGH/CRITICAL 실패 처리)"]
    Trivy --> GL["3. Gitleaks Secret Scan<br/>(전체 커밋 이력 검사)"]
    GL -->|All Pass| Merge["main 브랜치 병합"]
    Merge --> Deploy["Terraform Apply & Ansible Site Playbook"]
```

---

## 3. 아키텍처 대안 비교 및 트레이드오프 (Trade-offs)

설계 단계에서 비용, 복잡도, 운영 안정성 간의 균형을 맞추기 위해 4가지 핵심 영역에서 대안을 비교하고 최적의 구조를 채택하였다.

| 설계 영역 | 채택안 | 비교 대안 | 채택 근거 및 트레이드오프 분석 |
| :--- | :--- | :--- | :--- |
| **웹 계층 고가용성** | **2노드 Active-Active (`web01`, `web02`) + Nginx LB** | 단일 고사양 VM에 올인원(All-in-One) 배포 | 단일 VM 구성은 월 비용이 약 40% 저렴하나, 앱 배포나 OS 패치·예기치 않은 프로세스 중단 시 서비스 전체가 마비(SPOF)된다. 웹 티어를 2대로 분산하여 월 35,000원의 추가 비용으로 **장애 시 99.93% 무중단 가용성**을 확보하였다. |
| **조회 성능 최적화** | **Redis 7 Look-aside 캐싱 (`?nocache` 제어 지원)** | MariaDB 수직 확장(Scale-up)만 수행 | 월말 결산 공시 트래픽의 90% 이상이 동일 모임의 잔액과 최근 거래 내역을 반복 조회하는 읽기 집중(Read-Heavy) 패턴이다. DB 사양만 높이는 것보다 Redis 캐시 계층을 두어 **히트율 99.91%**, `p95` 지연 **22.62% 단축**, 웹 CPU 부하 절반 이하 감소 효과를 거두었다. |
| **보안 정책 검증** | **Trivy Config + 커스텀 Rego Policy as Code** | 배포 완료 후 수동 체크리스트 점검 | 수동 점검은 긴급 배포 시 누락되기 쉽고 일관성이 떨어진다. 커스텀 Rego 정책(`terraform/policies/`)을 CI 게이트에 통합하여 `0.0.0.0/0` SSH 개방이나 평문 HTTP 노출을 PR 단계에서 원천 차단하였다. |
| **백업 및 복구 전략** | **MariaDB 논리 덤프 + MinIO 증빙 아카이브 + SHA-256** | 클라우드 볼륨 스냅샷 수동 생성 | 볼륨 스냅샷은 DB 트랜잭션 시점과 MinIO 영수증 파일 시점이 어긋날 위험이 있다. 단일 스크립트(`backup.sh`)로 DB 덤프와 오브젝트를 동시 패키징하고 `SHA256SUMS` 해시 검증을 수행해 **RPO 1초, RTO 13초**의 정합성 있는 복구를 구현하였다. |

---

## 4. 단계별 구축 및 보안 통제 검증 결과 (Phase 1 ~ Phase 4)

### 4-1. 컨테이너 보안 하드닝 및 이미지 취약점 제거 (Phase 1)
- **비루트(Non-root) 실행 강제:** `Dockerfile` 내 전용 사용자(`appuser`, `uid=10001`)를 생성해 컨테이너 탈취 시 호스트 루트 권한 상승 위험을 차단하였다.
- **Trivy 취약점 패치:** `clearledger-api:1.0.0`(Debian 13.8 / Python 3.12)과 `clearledger-web:1.0.0`(Alpine 3.21.3) 이미지 모두 **HIGH/CRITICAL 취약점 `0`건**으로 검증하였다.

![Trivy 컨테이너 이미지 취약점 0건 통과](../evidence/01-trivy-scan-pass.png)

### 4-2. Terraform 재현성 및 Rego Policy as Code 검증 (Phase 2~3)
- **인프라 멱등성 및 재현성:** `terraform plan`으로 4개 VM(`data01`, `lb01`, `web01`, `web02`)과 네트워크 구성을 검증한 뒤, `terraform destroy -auto-approve`(22초 완료) 후 `terraform apply -auto-approve`(1분 8초 완료)를 수행해 동일한 3-Tier 클러스터가 100% 재현됨을 입증하였다.

![Terraform Plan 실행 계획 검증](../evidence/02-terraform-plan.png)

![Terraform Destroy 후 Apply 재현성 검증](../evidence/02-terraform-reproducibility.png)

- **DevSecOps CI 정책 차단 검증:** 의도적으로 `0.0.0.0/0` SSH(`22/tcp`) 허용 규칙(`ci_test_violation.tf`)을 추가한 테스트 PR에서 GitHub Actions의 `Trivy IaC & Policy as Code (Rego) Scan` 단계가 즉시 `AWS-0107 (HIGH)` 정책 위반을 탐지하고 `exit code 1`로 병합을 차단하였다.

![GitHub Actions Trivy Policy as Code 위반 차단](../evidence/03-ci-blocked.png)

### 4-3. ClearLedger 라이브 서비스 · HTTPS 하드닝 · 관측 스택 검증 (Phase 4)
- **ClearLedger 실제 웹 서비스 동작:** `https://10.0.11.227/` 접속 후 동아리 공금 장부(`컴퓨터공학과`), 누적 수입(`+100,000원`)·지출(`-30,000원`)·잔액(`70,000원`) 집계, 집행률(30%), 입출금 내역 및 감사 로그가 정상 작동함을 확인하였다.

![ClearLedger 라이브 웹 UI 및 공금 장부 화면](../evidence/04-clearledger-live-ui.png)

- **HTTPS 강제 리다이렉트, UFW/SSH 보안 하드닝, 백업 아카이브 검증:** HTTP(`80`) 요청 시 `301 Moved Permanently`로 HTTPS(`443`, HTTP/2) 전환, `permitrootlogin no` 및 UFW 최소 포트 허용, `data01` `backup.sh` 실행 결과(`SHA256SUMS`, `clearledger_db.sql.gz`, `minio_receipts.tar.gz`)를 검증하였다.

![HTTP-HTTPS 리다이렉트 및 보안 하드닝·백업 검증](../evidence/04-tls-hardening-backup.png)

- **로드밸런싱 분산 및 장애 복구 동작:** `web01`(`3ff963e935d4`)과 `web02`(`2ba864a6c77b`)가 교대 응답하다가 `web01` 강제 중단 시 즉시 `web02` 단독 처리로 전환되고, `web01` 재기동 후 다시 라운드로빈 분산으로 복귀함을 확인하였다.

![Nginx 로드밸런싱 분산 및 페일오버 복구 로그](../evidence/04-lb-failover-recovery.png)

- **Prometheus 타깃 전체 `UP` 및 Grafana 메트릭 시각화:** `clearledger-app(2/2 up)`, `clearledger-nodes(4/4 up)`, `prometheus(1/1 up)` 타깃 전체 정상 수집 및 Grafana 시계열 대시보드를 확인하였다.

![Prometheus Targets 전체 UP 상태](../evidence/04-prometheus-targets.png)

![Grafana 노드 및 서비스 메트릭 대시보드](../evidence/04-grafana-dashboard.png)

---

## 5. 정량 성능 · 고가용성 · 복구 검증 (Phase 5)

### 5-1. Redis 캐시 적용 전·후 성능 비교 (k6, 50 VU 부하 테스트)
동일한 50 Virtual Users(VU) 동시 접속 부하 조건에서 백엔드 캐시 우회 파라미터(`NO_CACHE=1`)와 캐시 활성화(`NO_CACHE=0`) 상태를 각각 측정하여 정량적 성능 개선 효과를 검증하였다.

| 측정 지표 (50 VU 기준) | 캐시 적용 전 (`NO_CACHE=1`) | 캐시 적용 후 (`NO_CACHE=0`) | 개선율 / 변화량 | 증빙 자료 |
| :--- | :--- | :--- | :--- | :--- |
| **총 처리 요청 수** | 12,857건 | **13,589건** | **+732건 (+5.69%)** | `evidence/05-k6-before-cache.png` |
| **초당 처리량 (RPS)** | 158.92 req/s | **167.90 req/s** | **+5.65%** 처리량 향상 | `evidence/05-k6-after-cache.png` |
| **평균 응답 시간 (`avg`)** | 71.76 ms | **62.54 ms** | **-12.85%** 응답 단축 | `evidence/05-k6-after-cache.png` |
| **상위 95% 지연 (`p95`)** | 105.35 ms | **81.52 ms** | **-22.62%** 단축 (SLO 300ms 충족) | `evidence/05-k6-after-cache.png` |
| **HTTP 실패율 (`failed`)** | 0.00% (0건) | **0.00%** (0건) | 무결성 100% 유지 | `evidence/05-k6-after-cache.png` |
| **Redis 캐시 히트율** | - (DB 직접 조회) | **99.91%** (`13,574 hits / 12 misses`) | DB 부하 및 웹 CPU 피크(42%→16.8%) 완화 | `evidence/05-k6-after-cache.png` |

![k6 부하 테스트 캐시 적용 전 결과](../evidence/05-k6-before-cache.png)

![k6 부하 테스트 캐시 적용 후 결과](../evidence/05-k6-after-cache.png)

### 5-2. 부하 중 웹 노드 장애 주입 및 무중단 페일오버 실측
월말 결산 공시 피크 상황을 모사한 `20 VU` 트래픽(`tests/failover-test.js`, 초당 약 73.4 요청) 유입 도중 `T0_STOP=2026-12-12T07:35:22Z` 시점에 `web01`의 모든 컨테이너(`docker compose stop`)를 강제 중단하였다.
- **실측 결과:** 총 **4,459건**의 HTTP 요청 중 **4,454건(`99.93%`)이 정상 응답(`200 OK`)**을 반환하였으며, `web01`이 내려가는 찰나에 이미 연결되어 있던 **단 3건(`0.06%`)**만 실패하였다. Nginx 로드밸런서는 즉시 `web02`로 트래픽을 자동 전환하여 가용성 SLO(`>= 99.5%`)를 안정적으로 달성하였다.

![부하 중 web01 장애 주입 무중단 페일오버 실측](../evidence/05-failover-under-load.png)

### 5-3. 데이터 백업·삭제 사고 주입·복원 RPO/RTO 실측
`data01` 노드에서 운영 데이터 등록 후 `backup.sh`로 MariaDB 덤프와 MinIO 영수증 파일을 백업(`/opt/clearledger/backups/20261212_072319`)하고, 의도적으로 데이터베이스를 삭제(`DROP DATABASE clearledger; CREATE DATABASE clearledger;`)한 뒤 `restore.sh`로 전체 복원을 수행하였다.
- **RPO (복구 시점 목표):** 백업 완료 시각(`2026-12-12T07:23:19Z`) 직후 데이터 삭제 사고(`2026-12-12T07:23:20Z`)를 발생시켜 **RPO = 1초** 이내 데이터 무손실 복구 검증.
- **RTO (복구 시간 목표):** 장애 발생(`07:23:20Z`)부터 `SHA256SUMS` 무결성 검증(`clearledger_db.sql.gz: OK`, `minio_receipts.tar.gz: OK`) 및 DB·MinIO 복원 완료(`07:23:33Z`)까지 **총 RTO = 13초** 달성 (목표 10분 대비 97.8% 단축).

![백업 및 복구 RPO 1초 RTO 13초 실측](../evidence/05-backup-restore-rto.png)

---

## 6. 보안 사고 및 장애 대응 시나리오 포스트모템 (Phase 6)

### 6-1. [S4] 더미 총무 JWT 토큰 유출 및 비정상 대량 조회·외부 반출 대응 (`scenarios/s4-security.md`)
- **상황 및 원칙:** 개발자 테스트용 더미 총무 토큰(`DUMMY_LEAKED_TREASURER_TOKEN_2026`)이 유출되어 공격자가 `/api/groups/1/transactions`를 초당 수십 회 대량 조회하고 외부 서버로 데이터를 반출하려는 시도를 모의 재현하였다. 보안 사고 대응 원칙에 따라 **컨테이너 재시작 전 휘발성 증거를 먼저 보존**하였다.
- **분 단위 대응 타임라인 (UTC):**
  1. `07:44:23Z` **(사고 발생):** 더미 총무 토큰으로 60회 연속 장부 대량 조회 및 외부 반출 시도 발생.
  2. `07:44:45Z` **(증거 보존):** 재시작 전 `lb01` Nginx 액세스 로그(`21K`), `web01` 백엔드 감사 로그(`11K`), 소켓 상태(`ss -tunap`)를 `/tmp/s4-forensics/`에 보존.
  3. `07:46:30Z` **(격리 조치):** `lb01` Nginx에 `limit_req_zone` (`10r/s`, `burst=20`, 초과 시 `429`) 긴급 적용 및 `web01` UFW 아웃바운드 기본 차단(`ufw default deny outgoing`) 전환.
  4. `07:47:15Z` **(차단 검증):** 35회 동시 버스트 호출 재현 시 한도 초과분 **11건이 Nginx `429 Too Many Requests`로 즉시 차단**됨을 검증.
  5. `07:48:00Z` **(시크릿 교체):** `JWT_SECRET`을 256비트 신규 난수로 교체하고 백엔드를 재기동하여 기존 유출 토큰을 전면 무효화(`401 Unauthorized`)하고 `gitleaks` 전수 스캔을 통과함.

### 6-2. [S1] 월말 결산 공시 중 `web01` 컨테이너 전면 중단 장애 대응 (`scenarios/s1-outage.md`)
- **상황 및 대응:** 20 VU 결산 조회 트래픽 유입 중 `web01`(`10.0.12.4`) 프로세스 전면 중단 시 `lb01`이 1초 미만 내 `web02`로 트래픽을 우회하여 **99.93% 무중단 서비스**를 유지하였고, 15초 주기 Prometheus 스크랩으로 타깃 `DOWN` 탐지 후 `web01` 컨테이너 기동(`07:35:42Z`, 중단 20초 만에 완전 복구)을 완료하였다.
- **재발 방지 코드 개선:** 전환 순간 발생한 3건의 연결 유실마저 줄이기 위해 `ansible/templates/nginx-clearledger.conf.j2`의 업스트림 `max_fails`를 `3`에서 `2`로 단축하고 `proxy_next_upstream error timeout http_502 http_503 http_504;` 재시도 정책을 영구 반영하였다.

---

## 7. 비용 구조 산정 및 규모 확장 시 위험 요소

### 7-1. 클라우드 자원 비용 구조 (동아리 50개 · 활동 부원 1,500명 월간 운영 기준)
대학 동아리 연합회 및 50개 단위 동아리(총 활동 부원 약 1,500명)가 ClearLedger를 상시 운영하는 환경을 기준으로 Solid Cloud IaaS 월간 예상 비용을 산정하였다.

| 구성 요소 | 인스턴스 사양 및 수량 | 월 단가 기준 | 월간 비용 (원) | 비고 |
| :--- | :--- | :--- | :--- | :--- |
| **LB 노드 (`lb01`)** | 2 vCPU / 2 GB RAM / 20 GB SSD × 1대 | 22,000원 | 22,000원 | Nginx TLS 종료 + Rate Limit |
| **Web 노드 (`web01`, `web02`)** | 2 vCPU / 4 GB RAM / 30 GB SSD × 2대 | 35,000원 | 70,000원 | Active-Active 무중단 2중화 |
| **Data/관측 노드 (`data01`)** | 4 vCPU / 8 GB RAM / 80 GB SSD × 1대 | 68,000원 | 68,000원 | MariaDB + Redis + MinIO + 관측 스택 |
| **공인 IP 및 네트워크 전송** | 공인 IP 1개 + 월 200 GB 아웃바운드 | 10,000원 | 10,000원 | 정적 에셋 및 영수증 이미지 전송 |
| **합계 (총 월간 운영비)** | **총 4 VM (10 vCPU / 18 GB RAM)** | - | **170,000원 / 월** | **부원 1,500명 기준 인당 월 113원** |

### 7-2. 사용자 규모 10배 확장(동아리 500개 · 부원 15,000명) 시 위험 요소 및 완화 전략
1. **단일 `lb01` 및 단일 `data01`의 단일 장애점(SPOF) 잔존 위험:**
   - *위험 분석:* 현재 웹 계층은 2중화되어 있으나 진입점인 `lb01`과 데이터베이스·스토리지가 집중된 `data01`은 단일 노드로 구성되어 있어 해당 VM 장애 시 전체 서비스 중단이 발생한다.
   - *완화 방안:* `lb01`은 Keepalived(VRRP) 기반 Active-Standby 이중화 또는 클라우드 관리형 로드밸런서로 전환하고, `data01`은 MariaDB Primary-Replica 비동기 복제 및 Redis Sentinel 고가용성 클러스터로 분리한다.
2. **영수증 증빙 이미지 누적에 따른 스토리지 I/O 경합 및 용량 포화:**
   - *위험 분석:* 사용자 10배 증가 시 월간 수만 건의 고해상도 영수증 이미지가 업로드되어 `data01`의 디스크 I/O가 DB 트랜잭션 지연을 유발할 수 있다.
   - *완화 방안:* MinIO를 별도 스토리지 노드 풀로 분리하고, 백엔드 업로드 파이프라인에서 이미지 자동 리사이징 및 WebP 포맷 압축을 적용해 저장 용량을 70% 이상 절감한다.
3. **결산 피크 타임 TLS 핸드셰이크 CPU 포화 위험:**
   - *위험 분석:* 동시 접속자가 500 VU 이상으로 급증할 경우 `lb01`의 TLS 암호화 연산 CPU 사용률이 임계치에 도달할 수 있다.
   - *완화 방안:* Nginx `ssl_session_cache shared:SSL:50m` 및 TLS 1.3 세션 티켓 재사용을 활성화하여 반복 핸드셰이크 비용을 줄이고, 웹 노드를 오토스케일링 그룹으로 수평 확장한다.

---

## 8. 결론 및 향후 발전 방향

본 프로젝트를 통해 ClearLedger 서비스를 기획·컨테이너화하는 단계부터 Terraform/Ansible 기반의 코드형 인프라(IaC) 구축, GitHub Actions를 활용한 DevSecOps 자동 보안 검증(Trivy PaC · Gitleaks), Redis 캐싱 성능 최적화, 그리고 실전 장애(S1)·보안 사고(S4) 대응 및 복구까지 클라우드 인프라 엔지니어링의 전 주기를 완수하였다.

모든 핵심 지표에서 목표 SLO를 초과 달성(가용성 **99.93%**, `p95` 지연 **81.52ms**, **RPO 1초 / RTO 13초**)하였으며, 향후 단일 `lb01` 및 `data01`의 이중화와 Alertmanager 기반 실시간 메신저 알림 연동을 추가한다면 엔터프라이즈 수준의 무중단 금융·회계 인프라로 확장할 수 있을 것이다.
