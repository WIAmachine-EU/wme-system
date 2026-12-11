# WMEINS Pickup Email Worker (`wmeins-pickup-worker`)

Cloudflare Email Workers 기반 창고 출고증(`Auslieferquittung`) 자동 수집 패키지입니다.
Outlook 자동 전달 규칙으로 `pickup@wmeins.eu`에 수신된 메일에서 순수 PDF 첨부파일만 추출해 Cloudflare R2에 직접 저장하고, Render FastAPI(`/api/warehouse/inbound-pickup`)로 메타데이터 Webhook을 전송합니다.

## 배포 절차

1. `wrangler.toml`의 `bucket_name`을 Render 백엔드의 `R2_PICKUP_BUCKET_NAME` 또는 `R2_BUCKET_NAME`(기본: `wmeins`)과 일치시킵니다.
2. `wrangler.toml`의 `RENDER_WEBHOOK_URL`이 실제 운영 Render 백엔드 도메인(`/api/warehouse/inbound-pickup`)인지 확인합니다.
3. 의존성 설치, 시크릿 등록 및 배포:

```bash
npm install
npx wrangler secret put INBOUND_WEBHOOK_SECRET
npm run deploy
```

4. Cloudflare 대시보드 -> `wmeins.eu` -> **Email Routing** -> **Routing Rules** -> `pickup@wmeins.eu` 생성 -> Action: **Send to a Worker** (`wmeins-pickup-worker`) 연결.
5. Cloudflare Email Routing -> **Destination Addresses**에 `FALLBACK_BACKUP_EMAIL`(`jypark@wiamachine.com`) 인증 등록.
6. Render 환경변수 설정:
   - `INBOUND_WEBHOOK_SECRET`: Worker에 등록한 시크릿과 동일한 32자 이상 랜덤 문자열
   - `R2_ENDPOINT_URL`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME` (기존 값 재사용 가능; 별도 버킷 사용 시 `R2_PICKUP_BUCKET_NAME` 추가)
   - `GEMINI_API_KEY`, `GEMINI_OCR_MODEL=gemini-3.5-flash-lite`
