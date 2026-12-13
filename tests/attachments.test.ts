import test from "node:test";
import assert from "node:assert/strict";
import {
  attachmentFromPayload,
  attachmentUrl,
  formatFileSize,
  resolveAttachmentKind,
  validateAttachment,
} from "../src/lib/attachments.ts";

test("附件类型：图片与常见办公文件进白名单，可执行文件被拒绝", () => {
  assert.equal(resolveAttachmentKind("image/png"), "image");
  assert.equal(resolveAttachmentKind("application/pdf"), "file");
  assert.equal(resolveAttachmentKind("application/x-msdownload"), null);
});

test("附件校验：超过 10MB 的图片与超过 20MB 的文件被拒绝", () => {
  assert.match(String(validateAttachment({ name: "a.jpg", size: 11 * 1024 * 1024, type: "image/jpeg" })), /10/);
  assert.match(String(validateAttachment({ name: "a.pdf", size: 21 * 1024 * 1024, type: "application/pdf" })), /20/);
  assert.equal(validateAttachment({ name: "a.pdf", size: 1024, type: "application/pdf" }), null);
});

test("附件元信息：从消息 payload 还原，缺字段时降级为 null", () => {
  const meta = attachmentFromPayload({
    attachment: { path: "issue/1.png", name: "漏水点.png", size: 2048, mime: "image/png", kind: "image" },
  });
  assert.equal(meta?.name, "漏水点.png");
  assert.equal(meta?.kind, "image");
  assert.equal(attachmentFromPayload({ attachment: { name: "缺路径.png", mime: "image/png", kind: "image" } }), null);
  assert.equal(attachmentFromPayload({}), null);
});

test("附件地址：下载时带 download=1", () => {
  assert.equal(attachmentUrl("issue-1", "msg-1"), "/api/issues/issue-1/attachments/msg-1");
  assert.equal(attachmentUrl("issue-1", "msg-1", true), "/api/issues/issue-1/attachments/msg-1?download=1");
});

test("文件大小可读化", () => {
  assert.equal(formatFileSize(512), "512 B");
  assert.equal(formatFileSize(2048), "2.0 KB");
  assert.equal(formatFileSize(3 * 1024 * 1024), "3.0 MB");
});
