# Postmortem: [S1] 월말 결산 공시 중 웹 서버(web01) 컨테이너 전면 중단 장애 대응

## 1. 상황과 목표
- **장애 요약:** 월말 회비 결산 공시로 동시 접속자(20 VU)가 집중되는 시간대에 웹 티어 1번 노드(web01, 10.0.12.4)의 전체 애플리케이션 컨테이너(clearledger-backend, clearledger-frontend, node-exporter)가 예기치 않게 중단된 장애 상황을 재현함.
- **복구 목표 (SLO):** 가용성 >= 99.5%, 주요 API 응답 시간 p95 <= 300 ms, 웹 노드 단일 장애 시 무중단 자동 전환(Failover) 및 5분 이내 서비스 완전 복구.

## 2. 분 단위 타임라인 (UTC)
| 시각 (UTC) | 단계 | 상세 내용 |
| :--- | :--- | :--- |
| 07:34:40Z | **부하 발생** | 월말 결산 공시 시나리오 모의 트래픽(20 VU, 초당 약 73.4 요청) 유입 시작 (tests/failover-test.js) |
| 07:35:22Z | **장애 주입 (T0)** | web01(10.0.12.4)의 docker compose stop 실행으로 백엔드·프론트엔드·익스포터 프로세스 전면 중단 |
| 07:35:23Z | **자동 완화 (Mitigate)** | lb01 Nginx 업스트림 헬스체크가 web01 연결 실패를 즉시 감지하고 생존 노드 web02(10.0.11.241)로 트래픽 전량 우회 |
| 07:35:37Z | **탐지 (Detect)** | Prometheus 스크랩 주기(15s) 내 clearledger-app 및 clearledger-nodes 타깃 DOWN 상태 감지 |
| 07:35:42Z | **서비스 복구 (T1)** | web01 컨테이너 기동(docker compose start) 및 lb01 업스트림 풀 자동 재편입 완료 (중단 후 20초 경과) |

## 3. 증거 (Evidence)
- **부하 중 페일오버 실측 캡처 (evidence/05-failover-under-load.png):** T0_STOP=2026-12-12T07:35:22Z 시점 web01 중단에도 총 4,459건 중 4,454건 정상 응답(200 OK), 실패 단 3건(0.06%) 기록.
- **Prometheus 타깃 상태:** 장애 구간 동안 10.0.12.4 타깃만 DOWN으로 격리되고 10.0.11.241(web02)은 UP 유지 확인.

## 4. 조치 및 코드/설정 변경 (Diff)
### 4-1. 임시 복구 조치
- web01 노드 접속 후 /opt/clearledger 경로에서 sudo docker compose start로 컨테이너 스택 재기동 및 정상 응답 확인.

### 4-2. 영구 설계 변경 (ansible/templates/nginx-clearledger.conf.j2)
- 단일 요청 유실(3건)마저 최소화하기 위해 lb01 Nginx 설정의 max_fails를 3에서 2로 단축하고 proxy_next_upstream error timeout http_502 http_503 http_504; 재시도 정책을 명시함.

## 5. 대응 전후 수치 비교
| 측정 항목 | 단일 웹 노드 구성 (가정 기준선) | 2중화(web01+web02) + Nginx LB 실측 | 개선 효과 |
| :--- | :--- | :--- | :--- |
| **장애 구간 요청 성공률 (SLI)** | 0.00% (전면 서비스 불능) | **99.93%** (4,454 / 4,457 성공) | 가용성 SLO(99.5%) 초과 달성 |
| **실패 요청 비율** | 100.00% | **0.06%** (전환 순간 3건만 발생) | 트래픽 손실 99.94% 감소 |
| **평균 / p95 응답 지연 시간** | 타임아웃 발생 | 평균 **68.27 ms** / p95 **87.99 ms** | 지연 SLO(300 ms) 내 안정 유지 |
| **서비스 복구 시간 (RTO)** | 수동 재배포 필요 | **자동 무중단 전환(1초 미만)** / 노드 복구 20초 | 사용자 체감 다운타임 제거 |

## 6. 근본 원인 (Root Cause Analysis)
1. **직접 원인:** web01 호스트의 Docker 컨테이너 스택 중지로 해당 노드의 웹·API 프로세스가 일시 정지됨.
2. **완화 요인 (설계 강점):** Terraform으로 웹 티어를 2개 서브넷(web01, web02)에 분산 배치하고 Nginx 리버스 프록시로 부하 분산하여 단일 장애점(SPOF)을 제거한 덕분에 서비스 전체 중단으로 확산되지 않음.
3. **보완 필요점:** 전환 순간 이미 web01과 TCP 연결을 맺고 있던 3건의 요청에 대해 proxy_next_upstream 재시도 정책 및 max_fails=2 민감도 조정이 필요했음.

## 7. 재발 방지 대책 (Action Items)
- [x] **Nginx 재시도 정책 코드화:** ansible/templates/nginx-clearledger.conf.j2에 max_fails=2 및 proxy_next_upstream 반영 완료.
- [x] **컨테이너 자동 재시작 정책 검증:** docker-compose.yml 내 모든 서비스에 restart: unless-stopped 적용 확인.
- [ ] **향후 개선 과제:** 현재 단일 노드인 lb01의 이중화(Keepalived VRRP 또는 클라우드 LB) 및 Alertmanager Webhook 실시간 알림 연동 (담당: 인프라 운영자, 기한: 차기 릴리스).
