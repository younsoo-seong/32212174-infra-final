# ClearLedger 작업 지침 (Antigravity 상시 로드 규칙)

## 1. 프로젝트 요약
- **서비스명**: ClearLedger — 소규모 모임·단체용 투명 공금 장부 및 영수증 증빙 관리 웹 서비스
- **핵심 우선순위**: 1순위 **보안·규제**, 2순위 **가용성**
- **단일 진실 공급원(SSOT)**: 상세 아키텍처, API 명세, SLI/SLO, 인프라 배치 및 로드맵은 `@PROJECT_SPEC.md`를 참조한다.

---

## 2. 시크릿·보안 절대 금지 규칙
1. API 키, 비밀번호, DB 패스워드, 총무 토큰, 공인 IP 등 민감 정보는 코드·설정·문서에 절대 하드코딩하지 않고 환경변수 또는 Terraform 변수로만 분리한다.
2. 아래 민감 파일은 **읽기, 출력, 수정, 커밋을 절대 금지**한다.
   - `terraform.tfvars`
   - `*.tfstate`, `*.tfstate.*`
   - `.env`, `.env.*` (단, `.env.example` 제외)
   - `*.pem`, `*.key`
   - `kubeconfig`
3. 보안·장애 시나리오 테스트 시 실제 개인정보나 실제 공격 도구를 사용하지 않고, 더미 시크릿과 모의 로그만 사용한다.

---

## 3. 앱·컨테이너 통과 조건
1. `requirements.txt`의 모든 Python 패키지는 `==`로 버전을 정확히 고정한다.
2. `Dockerfile` 작성 시 아래 조건을 모두 충족해야 한다.
   - 베이스 이미지 태그를 명시적으로 고정한다(`latest` 태그 금지).
   - 레이어 캐시 최적화를 위해 `COPY requirements.txt .` → `RUN pip install ...` → `COPY . .` 순서를 지킨다.
   - 멀티스테이지 빌드를 적용한다.
   - 비루트 사용자(`USER 10001`)로 실행한다.
   - 헬스체크 엔드포인트 `/healthz` (HTTP 200)를 필수로 포함한다.

---

## 4. Terraform·DevSecOps 통과 조건
1. 모든 인프라 자원은 Terraform 코드로 정의하며, 변수·출력·예시 파일을 `variables.tf`, `outputs.tf`, `terraform.tfvars.example`로 분리한다.
2. Terraform 코드 작성 또는 수정 후 반드시 아래 3가지 검증을 통과해야 한다.
   - `terraform fmt -check`
   - `terraform validate`
   - `trivy config .`
3. 변경 적용 전 반드시 `terraform plan -out=tf.plan` 결과를 먼저 검토하며, 자원 삭제(`-`) 또는 재생성/교체(`-/+`)가 발생할 경우 그 이유를 명확히 보고한다.

---

## 5. Git·승인 경계 및 오픈소스 기록
1. 모든 작업은 단계별 기능 브랜치에서 수행하며, 빈 디렉터리를 미리 만들지 않고 해당 Phase에 필요한 폴더만 생성한다.
2. 아래의 파괴적·외부 반영 명령은 절대 자동 실행하지 않고, 실행 전 반드시 사람에게 변경 내용과 영향을 보고한 뒤 명시적 승인을 받는다.
   - `terraform apply`, `terraform destroy`
   - `git commit`, `git push`
   - 파일 삭제 등 비가역적 작업
3. 작업 중 새로운 오픈소스 라이브러리나 도구를 도입할 때마다 `THIRD_PARTY.md`에 기록할 항목(**이름, 버전, 라이선스, 출처 URL**)을 함께 안내한다.
