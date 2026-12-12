# Postmortem: [S4] 더미 총무 JWT 토큰 유출 및 비정상 대량 조회·외부 통신 대응

## 1. 상황과 목표
- **사고 요약:** 개발자 로컬 테스트 중 생성된 더미 총무 권한 JWT 토큰이 외부로 유출된 상황을 가정하여, 공격자가 단시간 내 장부 조회 API(/api/groups/1/transactions)를 대량 호출(60회 연속 요청)하고 웹 서버(web01)에서 외부 엔드포인트로 데이터를 반출하려는 시도를 모의 재현함.
- **대응 목표 (Security SLO):** 증거 손실 없는 선행 포렌식 아카이빙, 탐지 후 5분 이내 외부 통신 격리 및 유출 토큰 전량 무효화, API Rate Limiting 적용을 통한 비정상 버스트 조회 즉각 차단.

## 2. 분 단위 타임라인 (UTC)
| 시각 (UTC) | 단계 | 상세 내용 |
| :--- | :--- | :--- |
| 07:44:23Z | **사고 발생 (T0)** | 더미 총무 토큰(DUMMY_LEAKED_TREASURER_TOKEN_2026)을 이용한 대량 API 조회(60회 연속 호출) 및 외부 반출 시도 주입 |
| 07:44:45Z | **증거 보존 (Preserve)** | 컨테이너 재시작 전 lb01 Nginx 액세스 로그(21K), web01 백엔드 감사 로그(11K), 소켓 상태(web01-sockets.txt)를 /tmp/s4-forensics/에 보존 |
| 07:46:30Z | **격리 (Contain)** | lb01 /etc/nginx/conf.d/clearledger.conf에 limit_req(10r/s, burst=20, 초과 시 429) 긴급 적용 및 web01 UFW 기본 아웃바운드 정책 deny outgoing 전환 |
| 07:47:15Z | **차단 검증 (Verify)** | 35회 동시 버스트 호출 재현 시 버스트 한도 초과분 **11건 429 Too Many Requests 즉시 차단** 확인 |
| 07:48:00Z | **시크릿 교체 (Rotate)** | JWT_SECRET 256비트 신규 난수 교체 및 backend 컨테이너 재기동으로 기존 유출 토큰 전면 무효화, gitleaks 전수 스캔 통과 |

## 3. 증거 (Evidence)
- **Nginx 액세스 로그 (/tmp/s4-forensics/lb-access.log):** 동일 클라이언트에서 1초 이내 반복된 /api/groups/1/transactions 요청 기록 확인.
- **백엔드 감사 로그 (/tmp/s4-forensics/backend-audit.log):** 비정상 JWT 서명 검증 실패 및 접근 시도 로그 보존.
- **소켓 스냅샷 (/tmp/s4-forensics/web01-sockets.txt):** 격리 전후 활성 TCP/UDP 세션 상태 보존.
- **시크릿 스캔 로그:** gitleaks detect --source . --verbose 실행 결과 no leaks found 확인.

## 4. 조치 및 코드/설정 변경 (Diff)
### 4-1. 임시 긴급 조치 (Containment)
- lb01 /etc/nginx/conf.d/clearledger.conf에 limit_req_zone $binary_remote_addr zone=api_limit:10m rate=10r/s; 및 limit_req_status 429; 반영.
- web01 호스트 방화벽 아웃바운드 기본 정책 차단(ufw default deny outgoing, 내부망 10.0.0.0/8 및 DNS 53/udp만 허용).

### 4-2. 영구 설계 변경 (ansible/templates/nginx-clearledger.conf.j2)
- Nginx /api/ 로케이션 분리 후 limit_req zone=api_limit burst=20 nodelay; 및 limit_req_status 429; 영구 반영.

## 5. 대응 전후 수치 비교
| 측정 항목 | 대응 전 (조치 이전) | 대응 후 (조치 이후) | 개선 효과 |
| :--- | :--- | :--- | :--- |
| **35회 동시 버스트 API 호출 결과** | 35건 모두 백엔드까지 도달 | 버스트 초과분 **11건 Nginx 429 즉시 차단** | 비정상 대량 스크래핑 및 DoS 방어 |
| **웹 티어 외부 임의 IP 통신** | 아웃바운드 전체 허용 | 내부망(10.0.0.0/8) 외 **100% 차단** | 데이터 외부 반출 경로 원천 봉쇄 |
| **유출된 기존 JWT 토큰 유효성** | 만료 시간까지 계속 인증 통과 | JWT_SECRET 교체 즉시 **401 Unauthorized** | 유출 토큰 재사용 완전 무효화 |

## 6. 근본 원인 (Root Cause Analysis)
1. **프록시 계층:** Nginx 리버스 프록시에 IP별 요청 속도 제한(limit_req)이 설정되어 있지 않아 단일 클라이언트의 반복 조회를 제지하지 못함.
2. **네트워크 계층:** 웹 서버 호스트 방화벽의 인바운드만 제한하고 아웃바운드(Egress) 기본 정책을 개방 상태로 유지함.
3. **운영/시크릿 관리:** 토큰 유출 시 즉각적인 서명 키 로테이션 런북이 표준화되어 있지 않았음.

## 7. 재발 방지 대책 (Action Items)
- [x] **IaC 영구 반영:** ansible/templates/nginx-clearledger.conf.j2에 /api/ Rate Limiting 규칙 반영 완료.
- [x] **CI/CD 시크릿 게이트:** .github/workflows/iac-ci.yml의 gitleaks 스캔 및 로컬 pre-commit 훅 상시 가동.
- [ ] **향후 개선 과제:** 단기 Access Token(15분) + Refresh Token Rotation 도입 및 Prometheus 429 급증 알람 룰 추가 (담당: 인프라 운영자, 기한: 차기 릴리스).
