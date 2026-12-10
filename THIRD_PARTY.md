# 오픈소스 라이선스 및 출처 명세 (THIRD_PARTY)

본 문서는 ClearLedger 프로젝트에서 사용하는 오픈소스 소프트웨어, 라이브러리, 컨테이너 이미지 및 DevSecOps 도구의 버전, 라이선스, 출처를 관리합니다. 각 Phase에서 실제 도입 버전이 확정되면 `TBD(확정 시 기입)` 항목을 업데이트합니다.

| 이름 | 예정/확정 버전 | 용도 | 라이선스 | 출처 URL | 비고 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Python | `3.12-slim` | 백엔드 애플리케이션 런타임 & 컨테이너 베이스 이미지 | PSF License | https://www.python.org/ | 멀티스테이지 빌드, 태그 고정 |
| Flask | `3.1.3` | 공금 관리 REST API 프레임워크 | BSD-3-Clause | https://pypi.org/project/Flask/ | 백엔드 API 서버 |
| Werkzeug | `3.1.9` | WSGI 유틸리티, 비밀번호 해시 및 `secure_filename` 검증 | BSD-3-Clause | https://pypi.org/project/Werkzeug/ | Flask 핵심 의존성 |
| gunicorn | `27.0.1` | 프로덕션 WSGI HTTP 서버 | MIT | https://pypi.org/project/gunicorn/ | 멀티 워커 실행 |
| PyJWT | `2.15.1` | Stateless JWT 인증 토큰 발급·검증 (HS256) | MIT | https://pypi.org/project/PyJWT/ | 다중 웹 서버(`web01`, `web02`) 세션 호환 |
| SQLAlchemy | `2.1.10` | ORM 및 SQLite/MariaDB/PostgreSQL 추상화 계층 | MIT | https://pypi.org/project/SQLAlchemy/ | `users`, `groups`, `transactions`, `audit_logs` |
| PyMySQL | `1.2.4` | 순수 Python MySQL/MariaDB 드라이버 | MIT | https://pypi.org/project/PyMySQL/ | 운영 DB 연결용 |
| psycopg2-binary | `2.9.13` | PostgreSQL 어댑터 | LGPL with exceptions | https://pypi.org/project/psycopg2-binary/ | PostgreSQL 호환용 |
| redis (redis-py) | `8.2.0` | Python Redis 클라이언트 | MIT | https://pypi.org/project/redis/ | 모임별 Cache-Aside 및 무효화 |
| boto3 | `1.44.20` | S3/MinIO 호환 오브젝트 스토리지 클라이언트 | Apache-2.0 | https://pypi.org/project/boto3/ | 영수증 이미지 저장·조회 |
| prometheus-client | `0.26.0` | `/metrics` Prometheus 메트릭 노출 | Apache-2.0 | https://pypi.org/project/prometheus-client/ | 요청 수·캐시 히트/미스·인증 차단 계측 |
| fpdf2 | `2.9.0` | 공금 결산 보고서 PDF 생성 | LGPL-3.0-only | https://pypi.org/project/fpdf2/ | `GET /transactions/export.pdf` |
| fonts-nanum | Debian 패키지 | PDF 한글 렌더링용 나눔고딕 폰트 | OFL-1.1 | https://packages.debian.org/fonts-nanum | 백엔드 컨테이너 이미지 포함 |
| Redis | `7.4-alpine` | 잔액·입출금 내역 조회 캐시 서버 | RSALv2 / SSPLv1 | https://redis.io/ | 로컬 테스트용 컨테이너 (`requirepass` 적용) |
| Nginx | `1.27-alpine` | 프론트엔드 SPA 정적 서빙, 백엔드 프록시 및 경계 TLS/LB | 2-clause BSD | https://nginx.org/ | 프론트엔드(8080) 및 추후 `lb01` 배치 |
| MariaDB / PostgreSQL | TBD(확정 시 기입) | 공금 장부 및 감사 로그(`audit_logs`) RDBMS | TBD(확정 시 기입) | TBD(확정 시 기입) | 클라우드 인프라 구축 단계에서 확정 |
| MinIO | TBD(확정 시 기입) | 영수증 사진 공유 오브젝트 스토리지 | TBD(확정 시 기입) | https://min.io/ | 공유 볼륨 대안과 비교 후 확정 |
| Prometheus | TBD(확정 시 기입) | 메트릭 수집 및 장애 알람 탐지 | Apache-2.0 | https://prometheus.io/ | `data01` 통합 배치 |
| Grafana | TBD(확정 시 기입) | 모니터링 대시보드 시각화 | AGPL-3.0 | https://grafana.com/ | `data01` 통합 배치 |
| k6 | TBD(확정 시 기입) | 동접 200명 부하 테스트 및 페일오버 측정 | AGPL-3.0 | https://k6.io/ | Phase 6 검증용 |
| Trivy | TBD(확정 시 기입) | IaC(`terraform`) 및 컨테이너 취약점 스캔 | Apache-2.0 | https://trivy.dev/ | HIGH/CRITICAL 0건 검증 |
| gitleaks | TBD(확정 시 기입) | Git 저장소 시크릿 유출 탐지 | MIT | https://github.com/gitleaks/gitleaks | S4 보안 시나리오 및 재발 방지 |
