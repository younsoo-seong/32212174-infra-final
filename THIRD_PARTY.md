# 오픈소스 라이선스 및 출처 명세 (THIRD_PARTY)

본 문서는 ClearLedger 프로젝트에서 사용하는 오픈소스 소프트웨어, 라이브러리, 컨테이너 이미지 및 DevSecOps 도구의 버전, 라이선스, 출처를 관리합니다. 각 Phase에서 실제 도입 버전이 확정되면 `TBD(확정 시 기입)` 항목을 업데이트합니다.

| 이름 | 예정/확정 버전 | 용도 | 라이선스 | 출처 URL | 비고 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| FastAPI / Flask | TBD(확정 시 기입) | 공금 관리 웹 API 프레임워크 | TBD(확정 시 기입) | TBD(확정 시 기입) | Phase 1에서 1종 최종 선택 |
| Python | TBD(확정 시 기입) | 백엔드 애플리케이션 런타임 | PSF License | https://www.python.org/ | 베이스 이미지 태그 고정 예정 |
| Redis | TBD(확정 시 기입) | 잔액·입출금 내역 조회 캐시 | TBD(확정 시 기입) | https://redis.io/ | `requirepass` 적용 예정 |
| MariaDB / PostgreSQL | TBD(확정 시 기입) | 공금 장부 및 감사 로그(`audit_logs`) RDBMS | TBD(확정 시 기입) | TBD(확정 시 기입) | Phase 1에서 1종 최종 선택 |
| MinIO | TBD(확정 시 기입) | 영수증 사진 공유 오브젝트 스토리지 | TBD(확정 시 기입) | https://min.io/ | 공유 볼륨 대안과 비교 후 확정 |
| Nginx | TBD(확정 시 기입) | TLS(443) 종단, 리버스 프록시, 로드밸런서, Rate Limit | 2-clause BSD | https://nginx.org/ | `lb01` 배치 |
| Prometheus | TBD(확정 시 기입) | 메트릭 수집 및 장애 알람 탐지 | Apache-2.0 | https://prometheus.io/ | `data01` 통합 배치 |
| Grafana | TBD(확정 시 기입) | 모니터링 대시보드 시각화 | AGPL-3.0 | https://grafana.com/ | `data01` 통합 배치 |
| k6 | TBD(확정 시 기입) | 동접 200명 부하 테스트 및 페일오버 측정 | AGPL-3.0 | https://k6.io/ | Phase 6 검증용 |
| Trivy | TBD(확정 시 기입) | IaC(`terraform`) 및 컨테이너 취약점 스캔 | Apache-2.0 | https://trivy.dev/ | HIGH/CRITICAL 0건 검증 |
| gitleaks | TBD(확정 시 기입) | Git 저장소 시크릿 유출 탐지 | MIT | https://github.com/gitleaks/gitleaks | S4 보안 시나리오 및 재발 방지 |
