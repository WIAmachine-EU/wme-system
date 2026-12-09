import PostalMime from "postal-mime";

/**
 * SHA-256 해시 유틸리티 (중복 업로드 방지 및 안전한 R2 키 생성용)
 */
async function sha256Hex(buffer) {
  const hashBuffer = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * 파일명 안전화 (R2 키 경로 안전 문자만 허용)
 */
function sanitizeFilename(name) {
  const base = (name || "document.pdf").trim();
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, "_");
  return cleaned.toLowerCase().endsWith(".pdf") ? cleaned : `${cleaned}.pdf`;
}

/**
 * 발신자 화이트리스트 검증
 */
function isAllowedSender(envelopeFrom, env) {
  const fromLower = (envelopeFrom || "").trim().toLowerCase();
  const allowedEmails = (env.ALLOWED_FORWARDERS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const allowedDomains = (env.ALLOWED_WAREHOUSE_DOMAINS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  if (allowedEmails.includes(fromLower)) return true;
  return allowedDomains.some((dom) => fromLower.endsWith(`@${dom}`));
}

export default {
  async email(message, env, ctx) {
    const envelopeFrom = message.from || "";
    const envelopeTo = message.to || "";

    // 1. 발신자 보안 검증 (등록된 사내 Outlook 전달자 또는 창고 도메인만 허용)
    if (!isAllowedSender(envelopeFrom, env)) {
      console.warn(`[REJECTED] Unauthorized sender: ${envelopeFrom}`);
      message.setReject("Unauthorized sender address");
      return;
    }

    try {
      // 2. 원본 메일 스트림 로드 및 MIME 파싱
      const rawEmail = await new Response(message.raw).arrayBuffer();
      const parser = new PostalMime();
      const parsed = await parser.parse(rawEmail);

      const subject = parsed.subject || message.headers.get("subject") || "(No Subject)";
      const messageId =
        parsed.messageId ||
        message.headers.get("message-id") ||
        `<cf-${Date.now()}-${crypto.randomUUID()}@wmeins.eu>`;
      const receivedAt = new Date().toISOString();

      // 3. 인라인 서명 로고(GIF/PNG) 제외, 순수 PDF 첨부파일만 선별
      const pdfAttachments = (parsed.attachments || []).filter((att) => {
        const mime = (att.mimeType || "").toLowerCase();
        const fname = (att.filename || "").toLowerCase();
        const isInline = (att.disposition || "").toLowerCase() === "inline";
        const isPdf = mime === "application/pdf" || fname.endsWith(".pdf");
        return isPdf && !isInline && att.content && att.content.byteLength > 0;
      });

      if (pdfAttachments.length === 0) {
        console.log(`[SKIP] No PDF attachment found in email: ${subject}`);
        return;
      }

      // 4. 각 PDF를 Cloudflare R2에 직접 저장 (Render 파일 트래픽 0)
      const now = new Date();
      const yyyy = String(now.getUTCFullYear());
      const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
      const msgHash = (await sha256Hex(new TextEncoder().encode(messageId))).slice(0, 12);
      const prefix = (env.R2_PREFIX || "warehouse/pickup").replace(/\/$/, "");

      const uploadedFiles = [];
      for (const att of pdfAttachments) {
        const contentBuf =
          att.content instanceof ArrayBuffer
            ? att.content
            : att.content.buffer.slice(
                att.content.byteOffset,
                att.content.byteOffset + att.content.byteLength
              );

        const fileSha256 = await sha256Hex(contentBuf);
        const safeName = sanitizeFilename(att.filename);
        const storageKey = `${prefix}/${yyyy}/${mm}/${msgHash}_${fileSha256.slice(0, 8)}_${safeName}`;

        await env.WMEINS_R2.put(storageKey, contentBuf, {
          httpMetadata: {
            contentType: "application/pdf",
          },
          customMetadata: {
            originalFilename: att.filename || safeName,
            emailMessageId: messageId,
            sender: envelopeFrom,
            sha256: fileSha256,
          },
        });

        uploadedFiles.push({
          storage_key: storageKey,
          original_filename: att.filename || safeName,
          file_size: contentBuf.byteLength,
          mime_type: "application/pdf",
          file_sha256: fileSha256,
        });
      }

      // 5. Render FastAPI 백엔드에 경량 메타데이터 JSON만 Webhook 전송
      const webhookPayload = {
        email_message_id: messageId,
        envelope_from: envelopeFrom,
        envelope_to: envelopeTo,
        header_from: parsed.from?.address || envelopeFrom,
        subject,
        body_text: (parsed.text || "").slice(0, 4000),
        received_at: receivedAt,
        attachments: uploadedFiles,
      };

      const resp = await fetch(env.RENDER_WEBHOOK_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Inbound-Secret": env.INBOUND_WEBHOOK_SECRET,
        },
        body: JSON.stringify(webhookPayload),
      });

      if (!resp.ok) {
        const errText = await resp.text();
        throw new Error(`Render webhook returned HTTP ${resp.status}: ${errText}`);
      }

      const result = await resp.json();
      console.log(`[OK] Processed ${uploadedFiles.length} PDFs:`, JSON.stringify(result));
    } catch (err) {
      console.error(`[ERROR] Email Worker failed:`, err);
      // 장애 시 원본 메일 유실 방지를 위해 지정 백업 주소로 포워딩
      if (env.FALLBACK_BACKUP_EMAIL) {
        await message.forward(env.FALLBACK_BACKUP_EMAIL);
      }
      throw err;
    }
  },
};
