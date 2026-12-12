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

/**
 * 첨부파일 바이너리를 안전한 ArrayBuffer로 정규화
 */
function toArrayBuffer(content) {
  if (!content) return new ArrayBuffer(0);
  if (content instanceof ArrayBuffer) return content;
  if (ArrayBuffer.isView(content)) {
    return content.buffer.slice(content.byteOffset, content.byteOffset + content.byteLength);
  }
  return new ArrayBuffer(0);
}

/**
 * 바이너리 헤더에 %PDF- 시그니처가 있는지 확인 (application/octet-stream 폴백 대응)
 */
function hasPdfMagicBytes(buffer) {
  if (!buffer || buffer.byteLength < 5) return false;
  const head = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 32));
  for (let i = 0; i <= head.length - 5; i++) {
    if (
      head[i] === 0x25 && // %
      head[i + 1] === 0x50 && // P
      head[i + 2] === 0x44 && // D
      head[i + 3] === 0x46 && // F
      head[i + 4] === 0x2d // -
    ) {
      return true;
    }
  }
  return false;
}

/**
 * PDF 첨부 여부 판정
 * - Outlook/Exchange 전달(FW:) 메일은 정상 PDF에도 Content-Disposition: inline을 붙이는 경우가 많아
 *   disposition으로 차단하지 않고 MIME 타입·확장자·%PDF- 매직바이트 기준으로 순수 PDF만 선별합니다.
 *   (서명 로고 GIF/PNG/JPG는 PDF 조건을 만족하지 않으므로 자동 배제됨)
 */
function isPdfAttachment(att, contentBuf) {
  if (!contentBuf || contentBuf.byteLength === 0) return false;
  const mime = (att.mimeType || "").toLowerCase().trim();
  const fname = (att.filename || "").toLowerCase().trim();
  if (mime === "application/pdf" || mime === "application/x-pdf") return true;
  if (fname.endsWith(".pdf")) return true;
  if (mime === "application/octet-stream" && hasPdfMagicBytes(contentBuf)) return true;
  return false;
}

/**
 * Outlook "첨부 파일로 전달"(.eml / message/rfc822) 중첩 메일 여부 판정
 */
function isNestedEmailAttachment(att, contentBuf) {
  if (!contentBuf || contentBuf.byteLength === 0) return false;
  const mime = (att.mimeType || "").toLowerCase().trim();
  const fname = (att.filename || "").toLowerCase().trim();
  return mime === "message/rfc822" || fname.endsWith(".eml");
}

/**
 * 최상위 및 중첩 .eml(message/rfc822) 첨부에서 모든 순수 PDF를 재귀 추출
 */
async function extractPdfAttachments(parsed, options = {}) {
  const {
    depth = 0,
    maxDepth = 3,
    seenLog = [],
    collected = [],
    seenHashes = new Set(),
    nestedBodies = [],
  } = options;

  const attachments = parsed?.attachments || [];
  for (const att of attachments) {
    const contentBuf = toArrayBuffer(att.content);
    const mime = (att.mimeType || "").toLowerCase().trim();
    const fname = (att.filename || "").trim();
    const disposition = (att.disposition || "none").toLowerCase().trim();

    seenLog.push({
      depth,
      filename: fname || "(unnamed)",
      mimeType: mime || "(unknown)",
      disposition,
      size: contentBuf.byteLength,
    });

    if (mime === "application/ms-tnef" || fname.toLowerCase() === "winmail.dat") {
      console.warn(
        `[WARN] Outlook TNEF (winmail.dat) detected at depth=${depth}. Switch Outlook outbound format from Rich Text to HTML.`
      );
      continue;
    }

    if (isPdfAttachment(att, contentBuf)) {
      const fileSha256 = await sha256Hex(contentBuf);
      if (seenHashes.has(fileSha256)) {
        continue;
      }
      seenHashes.add(fileSha256);
      collected.push({
        filename: fname || `pickup_slip_${fileSha256.slice(0, 8)}.pdf`,
        contentBuf,
        fileSha256,
        disposition,
        depth,
      });
      continue;
    }

    if (depth < maxDepth && isNestedEmailAttachment(att, contentBuf)) {
      try {
        const nestedParser = new PostalMime();
        const nestedParsed = await nestedParser.parse(contentBuf);
        if (nestedParsed?.text) {
          nestedBodies.push(nestedParsed.text);
        }
        await extractPdfAttachments(nestedParsed, {
          depth: depth + 1,
          maxDepth,
          seenLog,
          collected,
          seenHashes,
          nestedBodies,
        });
      } catch (nestedErr) {
        console.warn(`[WARN] Failed to parse nested .eml (${fname || "unnamed"}):`, nestedErr);
      }
    }
  }

  return { pdfAttachments: collected, seenLog, nestedBodies };
}

/**
 * 수신 주소(envelopeTo) 기준 처리 채널 판별 (pickup@wmeins.eu vs customs@wmeins.eu)
 */
function resolveInboundRoute(envelopeTo, env) {
  const toLower = (envelopeTo || "").trim().toLowerCase();
  const isCustoms = toLower.startsWith("customs@") || toLower.includes("<customs@");
  if (isCustoms) {
    const customsPrefix = (env.R2_CUSTOMS_PREFIX || "warehouse/customs").replace(/\/$/, "");
    const customsWebhookUrl =
      env.RENDER_CUSTOMS_WEBHOOK_URL ||
      (env.RENDER_WEBHOOK_URL || "").replace(/\/inbound-pickup\/?$/, "/inbound-customs");
    return {
      channel: "customs",
      prefix: customsPrefix,
      webhookUrl: customsWebhookUrl,
      defaultFilenamePrefix: "customs_doc",
    };
  }
  return {
    channel: "pickup",
    prefix: (env.R2_PREFIX || "warehouse/pickup").replace(/\/$/, ""),
    webhookUrl: env.RENDER_WEBHOOK_URL,
    defaultFilenamePrefix: "pickup_slip",
  };
}

export default {
  async email(message, env, ctx) {
    const envelopeFrom = message.from || "";
    const envelopeTo = message.to || "";
    const route = resolveInboundRoute(envelopeTo, env);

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

      console.log(
        `[INBOUND:${route.channel.toUpperCase()}] from=${envelopeFrom} to=${envelopeTo} subject=${JSON.stringify(subject)} topAttachments=${(parsed.attachments || []).length}`
      );

      // 3. 인라인 서명 로고(GIF/PNG) 제외, 순수 PDF 첨부파일 추출 (inline PDF 및 중첩 .eml 포함)
      const { pdfAttachments, seenLog, nestedBodies } = await extractPdfAttachments(parsed);

      if (pdfAttachments.length === 0) {
        console.log(
          `[SKIP:${route.channel.toUpperCase()}] No PDF attachment found in email: ${JSON.stringify(subject)} | seenAttachments=${JSON.stringify(seenLog)}`
        );
        return;
      }

      // 4. 각 PDF를 Cloudflare R2에 직접 저장 (Render 파일 트래픽 0)
      const now = new Date();
      const yyyy = String(now.getUTCFullYear());
      const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
      const msgHash = (await sha256Hex(new TextEncoder().encode(messageId))).slice(0, 12);
      const prefix = route.prefix;

      const uploadedFiles = [];
      for (const att of pdfAttachments) {
        const safeName = sanitizeFilename(att.filename);
        const storageKey = `${prefix}/${yyyy}/${mm}/${msgHash}_${att.fileSha256.slice(0, 8)}_${safeName}`;

        await env.WMEINS_R2.put(storageKey, att.contentBuf, {
          httpMetadata: {
            contentType: "application/pdf",
          },
          customMetadata: {
            originalFilename: att.filename || safeName,
            emailMessageId: messageId,
            sender: envelopeFrom,
            sha256: att.fileSha256,
          },
        });

        console.log(
          `[R2_PUT] key=${storageKey} bytes=${att.contentBuf.byteLength} disposition=${att.disposition} depth=${att.depth}`
        );

        uploadedFiles.push({
          storage_key: storageKey,
          original_filename: att.filename || safeName,
          file_size: att.contentBuf.byteLength,
          mime_type: "application/pdf",
          file_sha256: att.fileSha256,
        });
      }

      // 5. Render FastAPI 백엔드에 경량 메타데이터 JSON만 Webhook 전송
      if (!env.INBOUND_WEBHOOK_SECRET) {
        throw new Error("INBOUND_WEBHOOK_SECRET secret is not configured in Cloudflare Worker");
      }

      const combinedBody = [parsed.text || "", ...nestedBodies]
        .filter(Boolean)
        .join("\n---\n")
        .slice(0, 4000);

      const webhookPayload = {
        email_message_id: messageId,
        envelope_from: envelopeFrom,
        envelope_to: envelopeTo,
        header_from: parsed.from?.address || envelopeFrom,
        subject,
        body_text: combinedBody,
        received_at: receivedAt,
        attachments: uploadedFiles,
      };

      const resp = await fetch(route.webhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Inbound-Secret": env.INBOUND_WEBHOOK_SECRET,
        },
        body: JSON.stringify(webhookPayload),
      });

      if (!resp.ok) {
        const errText = await resp.text();
        throw new Error(`Render webhook (${route.channel}) returned HTTP ${resp.status}: ${errText}`);
      }

      const result = await resp.json();
      console.log(`[OK:${route.channel.toUpperCase()}] Processed ${uploadedFiles.length} PDFs:`, JSON.stringify(result));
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
