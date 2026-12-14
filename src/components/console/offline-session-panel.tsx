"use client";

import { useEffect, useRef, useState } from "react";

interface OfflinePhoto {
  path: string;
  url: string | null;
}

interface OfflineRecord {
  id: string;
  held_at: string;
  signed_count: number;
  notes: string | null;
  recorder_name: string | null;
  created_at: string;
  ai_scanned: boolean;
  photos: OfflinePhoto[];
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("zh-CN");
}

/** 线下议事补录：照片 + 签字表 + 人数，合并进议题时间线。 */
export function OfflineSessionPanel({ issueId }: { issueId: string }) {
  const [records, setRecords] = useState<OfflineRecord[]>([]);
  const [canRecord, setCanRecord] = useState(false);
  const [loading, setLoading] = useState(true);
  const [photos, setPhotos] = useState<File[]>([]);
  const [signature, setSignature] = useState<File | null>(null);
  const [signaturePath, setSignaturePath] = useState<string | null>(null);
  const [photoPreviews, setPhotoPreviews] = useState<string[]>([]);
  const [signaturePreview, setSignaturePreview] = useState<string | null>(null);
  const [signedCount, setSignedCount] = useState("");
  const [heldAt, setHeldAt] = useState(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState("");
  const [scanBusy, setScanBusy] = useState(false);
  const [scanNote, setScanNote] = useState<string | null>(null);
  const [aiScanned, setAiScanned] = useState(false);
  const [submitBusy, setSubmitBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const signatureInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    void fetch(`/api/issues/${issueId}/offline`, { cache: "no-store" })
      .then(async (response) => (response.ok ? await response.json() : null))
      .then((payload: { records?: OfflineRecord[]; can_record?: boolean } | null) => {
        if (!active || !payload) return;
        setRecords(payload.records ?? []);
        setCanRecord(Boolean(payload.can_record));
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [issueId]);

  useEffect(() => {
    const urls = photos.map((file) => URL.createObjectURL(file));
    setPhotoPreviews(urls);
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, [photos]);

  useEffect(() => {
    if (!signature) {
      setSignaturePreview(null);
      return;
    }
    const url = URL.createObjectURL(signature);
    setSignaturePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [signature]);

  async function scanSignature() {
    if (!signature || scanBusy) return;
    setScanBusy(true);
    setScanNote(null);
    try {
      const form = new FormData();
      form.append("signature", signature);
      const response = await fetch(`/api/issues/${issueId}/offline/scan`, { method: "POST", body: form });
      const payload = (await response.json()) as {
        path?: string;
        signed_count?: number | null;
        confidence?: string | null;
        note?: string | null;
        message?: string;
        error?: string;
      };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "识别失败");
      if (payload.path) setSignaturePath(payload.path);
      if (typeof payload.signed_count === "number" && payload.signed_count > 0) {
        setSignedCount(String(payload.signed_count));
        setAiScanned(true);
        setScanNote(
          `识别到约 ${payload.signed_count} 个签名（置信度 ${
            payload.confidence === "high" ? "高" : payload.confidence === "medium" ? "中" : "低"
          }）。${payload.note ?? ""} 请人工核对后再归档。`
        );
      } else {
        setScanNote(payload.message ?? "未能识别出明确人数，请手动填写。");
      }
    } catch (reason) {
      setScanNote(reason instanceof Error ? reason.message : "识别失败，请手动填写");
    } finally {
      setScanBusy(false);
    }
  }

  async function submit() {
    if (submitBusy) return;
    if (photos.length === 0 && !signature) {
      setNotice("请至少上传一张现场照片或签字表照片。");
      return;
    }
    setSubmitBusy(true);
    setNotice(null);
    try {
      const form = new FormData();
      photos.forEach((file) => form.append("photos", file));
      if (signaturePath) {
        form.append("signature_path", signaturePath);
      } else if (signature) {
        form.append("photos", signature);
      }
      form.append("signed_count", String(Math.max(0, Number(signedCount) || 0)));
      form.append("held_at", heldAt);
      form.append("notes", notes);
      form.append("ai_scanned", aiScanned ? "true" : "false");

      const response = await fetch(`/api/issues/${issueId}/offline`, { method: "POST", body: form });
      const payload = (await response.json()) as { record?: OfflineRecord; error?: string; message?: string };
      if (!response.ok || !payload.record) throw new Error(payload.message ?? payload.error ?? "补录失败");

      setRecords((prev) => [...prev, payload.record as OfflineRecord]);
      setPhotos([]);
      setSignature(null);
      setSignaturePath(null);
      setSignedCount("");
      setNotes("");
      setAiScanned(false);
      setScanNote(null);
      if (photoInputRef.current) photoInputRef.current.value = "";
      if (signatureInputRef.current) signatureInputRef.current.value = "";
      setNotice("线下议事已合并到议题时间线。");
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "补录失败");
    } finally {
      setSubmitBusy(false);
    }
  }

  return (
    <section data-testid="offline-panel" className="mt-6 rounded-2xl border border-stone-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-medium text-stone-900">线下议事补录</h2>
          <p className="mt-1 text-[11px] leading-5 text-stone-500">
            把线下会议照片、纸质签字表并入议题时间线，形成线上 + 线下的完整证据链。
          </p>
        </div>
        {canRecord && (
          <button
            type="button"
            data-testid="offline-toggle"
            onClick={() => setOpen((value) => !value)}
            className="rounded-full border border-stone-300 bg-white px-3 py-1.5 text-xs text-stone-700 hover:border-stone-500"
          >
            {open ? "收起补录表单" : "补录一场线下会议"}
          </button>
        )}
      </div>

      {loading ? (
        <p className="mt-3 text-xs text-stone-400">正在读取线下证据……</p>
      ) : records.length === 0 ? (
        <p className="mt-3 rounded-xl bg-stone-50 px-3 py-2 text-xs text-stone-500">
          还没有线下补录记录。若本议题开过线下会议，建议上传照片与签字表，便于日后合规溯源。
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {records.map((record) => (
            <li key={record.id} className="rounded-xl border border-stone-100 p-3">
              <p className="text-[11px] text-stone-700">
                {formatDate(record.held_at)} · 现场签字 {record.signed_count} 人
                {record.ai_scanned ? " · 签字表经辅助识别" : ""}
                {record.recorder_name ? ` · 补录人 ${record.recorder_name}` : ""}
              </p>
              {record.notes && <p className="mt-1 text-[11px] leading-5 text-stone-500">{record.notes}</p>}
              <div className="mt-2 flex flex-wrap gap-2">
                {record.photos.map((photo) =>
                  photo.url ? (
                    <a
                      key={photo.path}
                      href={photo.url}
                      target="_blank"
                      rel="noreferrer"
                      className="block h-16 w-16 overflow-hidden rounded-lg ring-1 ring-stone-200"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={photo.url} alt="线下议事证据" className="h-full w-full object-cover" />
                    </a>
                  ) : (
                    <span key={photo.path} className="rounded-lg bg-stone-100 px-2 py-1 text-[10px] text-stone-500">
                      照片待加载
                    </span>
                  )
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {canRecord && open && (
        <div className="mt-4 space-y-3 rounded-xl border border-dashed border-stone-300 p-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-[11px] text-stone-600">
              现场照片（最多 8 张）
              <input
                ref={photoInputRef}
                data-testid="offline-photos"
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                multiple
                onChange={(event) =>
                  setPhotos(Array.from(event.target.files ?? []).slice(0, 8))
                }
                className="mt-1 block w-full text-[11px]"
              />
            </label>
            <label className="block text-[11px] text-stone-600">
              纸质签字表照片
              <input
                ref={signatureInputRef}
                data-testid="offline-signature"
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={(event) => {
                  setSignature(event.target.files?.[0] ?? null);
                  setSignaturePath(null);
                  setAiScanned(false);
                  setScanNote(null);
                }}
                className="mt-1 block w-full text-[11px]"
              />
            </label>
          </div>

          {photoPreviews.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {photoPreviews.map((url) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={url}
                  src={url}
                  alt="现场照片预览"
                  className="h-16 w-16 rounded-lg object-cover ring-1 ring-stone-200"
                />
              ))}
            </div>
          )}

          {signaturePreview && (
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={signaturePreview}
                alt="签字表预览"
                className="h-20 w-20 rounded-lg object-cover ring-1 ring-stone-200"
              />
              <button
                type="button"
                data-testid="offline-scan"
                onClick={() => void scanSignature()}
                disabled={scanBusy}
                className="rounded-full bg-teal-800 px-3 py-1.5 text-[11px] font-medium text-white disabled:bg-stone-300"
              >
                {scanBusy ? "小议正在数签名…" : "AI 识别签字人数"}
              </button>
            </div>
          )}

          {scanNote && (
            <p className="rounded-lg bg-teal-50 px-3 py-2 text-[11px] leading-5 text-teal-900">{scanNote}</p>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-[11px] text-stone-600">
              现场签字人数（可手动修正）
              <input
                data-testid="offline-count"
                inputMode="numeric"
                value={signedCount}
                onChange={(event) => {
                  setSignedCount(event.target.value.replace(/[^\d]/g, "").slice(0, 5));
                  setAiScanned(false);
                }}
                placeholder="例如 23"
                className="mt-1 w-full rounded-lg border border-stone-200 px-3 py-2 text-sm outline-none focus:border-teal-500"
              />
            </label>
            <label className="block text-[11px] text-stone-600">
              会议日期
              <input
                data-testid="offline-date"
                type="date"
                value={heldAt}
                max={new Date().toISOString().slice(0, 10)}
                onChange={(event) => setHeldAt(event.target.value)}
                className="mt-1 w-full rounded-lg border border-stone-200 px-3 py-2 text-sm outline-none focus:border-teal-500"
              />
            </label>
          </div>

          <label className="block text-[11px] text-stone-600">
            现场情况说明（可选）
            <textarea
              data-testid="offline-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value.slice(0, 500))}
              rows={2}
              placeholder="例如：在 3 号楼门厅召开，现场宣读了方案，逐户签字确认。"
              className="mt-1 w-full resize-none rounded-lg border border-stone-200 px-3 py-2 text-sm outline-none focus:border-teal-500"
            />
          </label>

          {notice && <p className="text-[11px] text-amber-800">{notice}</p>}

          <button
            type="button"
            data-testid="offline-submit"
            onClick={() => void submit()}
            disabled={submitBusy}
            className="w-full rounded-full bg-stone-900 px-4 py-2 text-xs font-medium text-white disabled:bg-stone-300 sm:w-auto"
          >
            {submitBusy ? "正在归档…" : "补录并合并到时间线"}
          </button>
        </div>
      )}
    </section>
  );
}
