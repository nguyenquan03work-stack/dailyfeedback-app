"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FIELDS, FIELD_KEYS, emptyValues, type EntryValues } from "@/app/lib/fields";
import { prepareImage } from "@/app/lib/compressImage";
import { normalizeDate } from "@/app/lib/dateUtils";

type Entry = {
  id: string;
  sourceId: string;
  date: string;
  values: EntryValues;
  include: boolean;
  overwrite: boolean;
};

type Photo = {
  id: string;
  file: File;
  url: string;
  status: "pending" | "processing" | "done" | "error";
  error?: string;
};

const MAX_PHOTOS = 20;

type SubmitResult = { date: string; ok: boolean; reason?: string; conflict?: boolean };
type MonthStatus = { month: number; year: number; filledDates: Array<{ date: string; day: number }> };

const MONTH_NAMES = [
  "Tháng 1", "Tháng 2", "Tháng 3", "Tháng 4", "Tháng 5", "Tháng 6",
  "Tháng 7", "Tháng 8", "Tháng 9", "Tháng 10", "Tháng 11", "Tháng 12",
];

export default function FeedbackForm() {
  const [teachers, setTeachers] = useState<string[]>([]);
  const [students, setStudents] = useState<string[]>([]);

  const [teacher, setTeacher] = useState("");
  const [student, setStudent] = useState("");

  const [loadingTeachers, setLoadingTeachers] = useState(true);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [monthStatus, setMonthStatus] = useState<MonthStatus | null>(null);
  const [loadingMonthStatus, setLoadingMonthStatus] = useState(false);
  const [monthStatusError, setMonthStatusError] = useState<string | null>(null);

  const [photos, setPhotos] = useState<Photo[]>([]);
  const photosRef = useRef<Photo[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const nextPhotoId = useRef(0);

  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [entries, setEntries] = useState<Entry[] | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [results, setResults] = useState<SubmitResult[] | null>(null);
  const imageRequest = useRef<AbortController | null>(null);
  const activePhotoId = useRef<string | null>(null);
  const batchVersion = useRef(0);
  const batchLock = useRef(false);
  const monthRequest = useRef<AbortController | null>(null);
  const draftOwner = useRef<{ teacher: string; student: string } | null>(null);
  const submitLock = useRef(false);

  // Load teachers.
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/get-teachers");
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load teachers");
        if (active) setTeachers(data.teachers ?? []);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Failed to load teachers");
      } finally {
        if (active) setLoadingTeachers(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Load students when teacher changes.
  useEffect(() => {
    setStudent("");
    setStudents([]);
    if (!teacher) {
      setLoadingStudents(false);
      return;
    }

    let active = true;
    setLoadingStudents(true);
    setError(null);
    (async () => {
      try {
        const res = await fetch(`/api/get-students?teacher=${encodeURIComponent(teacher)}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load students");
        if (active) setStudents(data.students ?? []);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Failed to load students");
      } finally {
        if (active) setLoadingStudents(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [teacher]);

  const refreshMonthStatus = useCallback(async () => {
    monthRequest.current?.abort();
    const controller = new AbortController();
    monthRequest.current = controller;
    setMonthStatus(null);
    setMonthStatusError(null);
    if (!teacher || !student) {
      setLoadingMonthStatus(false);
      return;
    }
    setLoadingMonthStatus(true);
    try {
      const res = await fetch(
        `/api/get-month-status?teacher=${encodeURIComponent(teacher)}&student=${encodeURIComponent(student)}`,
        { signal: controller.signal }
      );
      const data = await res.json();
      if (controller.signal.aborted || monthRequest.current !== controller) return;
      if (!res.ok) throw new Error(data.error || "Failed to load month status");
      setMonthStatus({ month: data.month, year: data.year, filledDates: data.filledDates ?? [] });
    } catch (err) {
      if (!controller.signal.aborted && monthRequest.current === controller) {
        setMonthStatusError(err instanceof Error ? err.message : "Failed to load month status");
      }
    } finally {
      if (!controller.signal.aborted && monthRequest.current === controller) setLoadingMonthStatus(false);
    }
  }, [teacher, student]);

  useEffect(() => {
    void refreshMonthStatus();
    return () => monthRequest.current?.abort();
  }, [refreshMonthStatus]);

  useEffect(() => () => {
    batchVersion.current++;
    imageRequest.current?.abort();
    monthRequest.current?.abort();
    photosRef.current.forEach((photo) => URL.revokeObjectURL(photo.url));
  }, []);

  function changeSelection(nextTeacher: string, nextStudent: string) {
    if (submitLock.current) return;
    clearPhotos();
    monthRequest.current?.abort();
    setMonthStatus(null);
    setMonthStatusError(null);
    setTeacher(nextTeacher);
    setStudent(nextStudent);
    if (nextTeacher !== teacher) setStudents([]);
  }

  function setPhotoList(next: Photo[]) {
    photosRef.current = next;
    setPhotos(next);
  }

  function updatePhoto(id: string, patch: Partial<Photo>) {
    setPhotoList(photosRef.current.map((photo) => photo.id === id ? { ...photo, ...patch } : photo));
  }

  function handleCapture(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (!files.length || !teacher || !student || submitLock.current || batchLock.current) return;
    if (photosRef.current.length + files.length > MAX_PHOTOS) {
      setError(`Mỗi lượt tối đa ${MAX_PHOTOS} ảnh. Bạn còn có thể thêm ${MAX_PHOTOS - photosRef.current.length} ảnh.`);
      return;
    }
    const added: Photo[] = files.map((file) => ({
      id: String(++nextPhotoId.current), file, url: URL.createObjectURL(file), status: "pending",
    }));
    setPhotoList([...photosRef.current, ...added]);
    setError(null);
    setResults(null);
  }

  async function processPhotos(ids?: string[]) {
    if (!teacher || !student || submitLock.current || batchLock.current) return;
    const selected = photosRef.current.filter((photo) => ids
      ? ids.includes(photo.id)
      : photo.status === "pending" || photo.status === "error");
    if (!selected.length) return;
    const owner = { teacher, student };
    const version = ++batchVersion.current;
    batchLock.current = true;
    setProcessing(true);
    setProgress({ current: 0, total: selected.length });
    setError(null);
    setResults(null);

    try {
      for (const [index, photo] of selected.entries()) {
        if (batchVersion.current !== version) break;
        if (!photosRef.current.some((item) => item.id === photo.id)) continue;
        const controller = new AbortController();
        imageRequest.current = controller;
        activePhotoId.current = photo.id;
        const isCurrent = () => batchVersion.current === version && !controller.signal.aborted &&
          photosRef.current.some((item) => item.id === photo.id);
        setProgress({ current: index + 1, total: selected.length });
        updatePhoto(photo.id, { status: "processing", error: undefined });
        try {
          // One bounded request per photo avoids combining several base64 images
          // into a payload larger than the hosting limit.
          const { base64, mimeType } = await prepareImage(photo.file);
          if (!isCurrent()) continue;
          const res = await fetch("/api/process-image", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ image: base64, mimeType }),
            signal: controller.signal,
          });
          let data: { entries?: Array<Record<string, string>>; error?: string };
          try {
            data = await res.json();
          } catch {
            throw new Error(res.status === 413
              ? "Ảnh quá lớn. Vui lòng chọn ảnh nhỏ hơn hoặc chụp lại."
              : `Máy chủ gặp sự cố (mã ${res.status}). Vui lòng thử lại.`);
          }
          if (!isCurrent()) continue;
          if (!res.ok) throw new Error(data.error || "Không đọc được ảnh.");
          if (!Array.isArray(data.entries) || data.entries.length === 0) {
            throw new Error("Không đọc được ngày nào. Hãy chụp rõ hơn hoặc thử đọc lại ảnh này.");
          }
          const list: Entry[] = data.entries.map((record, entryIndex) => {
            const values = emptyValues();
            for (const key of FIELD_KEYS) values[key] = record[key] ?? "";
            return {
              id: `${photo.id}:${entryIndex}`, sourceId: photo.id, date: normalizeDate(record.date) ?? record.date ?? "",
              values, include: true, overwrite: false,
            };
          });
          draftOwner.current = owner;
          // Retrying one photo replaces only that photo's results. Edits to
          // other photos stay intact, and failed retries retain the old draft.
          setEntries((prev) => [...(prev ?? []).filter((entry) => entry.sourceId !== photo.id), ...list]);
          updatePhoto(photo.id, { status: "done", error: undefined });
        } catch (err) {
          if (isCurrent()) updatePhoto(photo.id, {
            status: "error", error: err instanceof Error ? err.message : "Không đọc được ảnh.",
          });
        } finally {
          if (imageRequest.current === controller) {
            imageRequest.current = null;
            activePhotoId.current = null;
          }
        }
      }
    } finally {
      if (batchVersion.current === version) {
        batchLock.current = false;
        setProcessing(false);
      }
    }
  }

  function removePhoto(id: string) {
    if (submitLock.current) return;
    const photo = photosRef.current.find((item) => item.id === id);
    if (!photo) return;
    if (photosRef.current.length === 1) {
      clearPhotos();
      return;
    }
    if (activePhotoId.current === id) imageRequest.current?.abort();
    URL.revokeObjectURL(photo.url);
    setPhotoList(photosRef.current.filter((item) => item.id !== id));
    setEntries((prev) => {
      const remaining = prev?.filter((entry) => entry.sourceId !== id);
      return remaining?.length ? remaining : null;
    });
    setResults(null);
    setError(null);
  }

  function clearPhotos() {
    if (submitLock.current) return;
    batchVersion.current++;
    batchLock.current = false;
    imageRequest.current?.abort();
    imageRequest.current = null;
    activePhotoId.current = null;
    draftOwner.current = null;
    setProcessing(false);
    setProgress({ current: 0, total: 0 });
    setError(null);
    photosRef.current.forEach((photo) => URL.revokeObjectURL(photo.url));
    setPhotoList([]);
    setEntries(null);
    setResults(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (galleryInputRef.current) galleryInputRef.current.value = "";
  }

  function updateEntry(idx: number, patch: Partial<Entry>) {
    if (submitLock.current || batchLock.current) return;
    setEntries((prev) => {
      if (!prev) return prev;
      const next = [...prev];
      next[idx] = { ...next[idx], ...patch, ...(patch.date !== undefined ? { overwrite: false } : {}) };
      return next;
    });
    setResults(null);
  }

  function updateEntryValue(idx: number, key: string, value: string) {
    if (submitLock.current || batchLock.current) return;
    setEntries((prev) => {
      if (!prev) return prev;
      const next = [...prev];
      next[idx] = { ...next[idx], values: { ...next[idx].values, [key]: value } };
      return next;
    });
    setResults(null);
  }

  async function handleSubmit() {
    if (!entries || batchLock.current || submitLock.current) return;
    if (photosRef.current.some((photo) => photo.status === "pending")) {
      setError("Vẫn còn ảnh chưa đọc. Vui lòng đọc hoặc xóa các ảnh đó trước khi gửi.");
      return;
    }
    if (!teacher || !student || draftOwner.current?.teacher !== teacher || draftOwner.current?.student !== student) {
      setError("Vui lòng chụp lại nhật ký cho học sinh đang chọn.");
      return;
    }
    const chosen = entries.filter((e) => e.include);
    if (chosen.length === 0) {
      setError("Chưa chọn ngày nào để gửi.");
      return;
    }
    const dates = chosen.map((entry) => normalizeDate(entry.date));
    if (dates.some((date) => !date)) {
      setError("Có ngày không hợp lệ. Vui lòng nhập đúng DD/MM/YYYY.");
      return;
    }
    if (new Set(dates).size !== dates.length) {
      setError("Có ngày bị trùng. Vui lòng bỏ chọn hoặc sửa ngày trước khi gửi.");
      return;
    }
    submitLock.current = true;
    setSubmitting(true);
    setError(null);
    setResults(null);
    try {
      const res = await fetch("/api/update-sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          teacher,
          student,
          entries: chosen.map((e) => ({ date: normalizeDate(e.date), ...e.values, overwrite: e.overwrite })),
        }),
      });
      let data: { results?: SubmitResult[]; error?: string };
      try {
        data = await res.json();
      } catch {
        throw new Error(`Máy chủ gặp sự cố (mã ${res.status}). Vui lòng thử lại sau ít giây.`);
      }
      if (!res.ok) throw new Error(data.error || "Failed to save");
      setResults(data.results ?? []);
      // Overwrite consent applies to this submission only.
      setEntries((prev) => prev?.map((entry) => ({ ...entry, overwrite: false })) ?? null);
      // Có dữ liệu mới ghi vào Sheet -> cập nhật lại danh sách ngày đã có.
      void refreshMonthStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save");
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  }

  const canCapture = Boolean(teacher && student);
  const waitingPhotos = photos.filter((photo) => photo.status === "pending" || photo.status === "error");
  const pendingCount = photos.filter((photo) => photo.status === "pending").length;
  const failedCount = photos.filter((photo) => photo.status === "error").length;
  const dateCounts = new Map<string, number>();
  entries?.filter((entry) => entry.include).forEach((entry) => {
    const date = normalizeDate(entry.date);
    if (date) dateCounts.set(date, (dateCounts.get(date) ?? 0) + 1);
  });
  const duplicateDates = [...dateCounts].filter(([, count]) => count > 1).map(([date]) => date);
  const inputClass =
    "w-full rounded-lg border border-slate-300 bg-white px-3 py-3 text-base shadow-sm focus:border-brand-700 focus:outline-none focus:ring-1 focus:ring-brand-700 disabled:opacity-60";

  return (
    <fieldset disabled={submitting} className="flex min-w-0 flex-col gap-5 border-0 p-0 pb-10">
      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Teacher */}
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium text-slate-700">Giáo viên</span>
        <select value={teacher} onChange={(e) => changeSelection(e.target.value, "")} disabled={loadingTeachers} className={inputClass}>
          <option value="">{loadingTeachers ? "Đang tải..." : "-- Chọn giáo viên --"}</option>
          {teachers.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
      </label>

      {/* Student */}
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium text-slate-700">Học sinh</span>
        <select value={student} onChange={(e) => changeSelection(teacher, e.target.value)} disabled={!teacher || loadingStudents} className={inputClass}>
          <option value="">
            {!teacher ? "-- Chọn giáo viên trước --" : loadingStudents ? "Đang tải..." : "-- Chọn học sinh --"}
          </option>
          {students.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </label>

      {/* Trạng thái dữ liệu trong tháng của học sinh đã chọn */}
      {student && (
        <div className="rounded-lg border border-brand-100 bg-brand-50 px-3 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-brand-800">
              Dữ liệu {monthStatus ? MONTH_NAMES[monthStatus.month - 1] : ""} {monthStatus?.year ?? ""}
            </span>
            {loadingMonthStatus ? (
              <Spinner className="text-brand-700" />
            ) : (
              <button
                type="button"
                onClick={refreshMonthStatus}
                className="text-xs font-medium text-brand-700 hover:text-brand-800"
              >
                Làm mới
              </button>
            )}
          </div>

          {monthStatusError && (
            <p className="mt-1.5 text-xs text-red-600">{monthStatusError}</p>
          )}

          {!loadingMonthStatus && !monthStatusError && monthStatus && (
            monthStatus.filledDates.length > 0 ? (
              <>
                <p className="mt-1.5 text-xs text-brand-700">
                  Đã có dữ liệu {monthStatus.filledDates.length} ngày — không cần chụp lại các ngày này:
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {monthStatus.filledDates.map(({ date, day }) => (
                    <span
                      key={date}
                      title={date}
                      className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700"
                    >
                      ✓ {day}
                    </span>
                  ))}
                </div>
              </>
            ) : (
              <p className="mt-1.5 text-xs text-brand-700">Tháng này chưa có ngày nào được ghi.</p>
            )
          )}
        </div>
      )}

      {/* Capture several pages for the same student before starting a batch. */}
      <div className="flex flex-col gap-3">
        <input ref={fileInputRef} type="file" accept="image/*" capture="environment" onChange={handleCapture} className="hidden" />
        <input ref={galleryInputRef} type="file" accept="image/*" multiple onChange={handleCapture} className="hidden" />
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={!canCapture || processing || photos.length >= MAX_PHOTOS}
            className="flex items-center justify-center gap-2 rounded-lg bg-brand-700 px-3 py-3 text-sm font-semibold text-white shadow-sm hover:bg-brand-800 disabled:opacity-40"
          >
            <CameraIcon /> Chụp thêm ảnh
          </button>
          <button
            type="button"
            onClick={() => galleryInputRef.current?.click()}
            disabled={!canCapture || processing || photos.length >= MAX_PHOTOS}
            className="rounded-lg border border-brand-700 bg-white px-3 py-3 text-sm font-semibold text-brand-800 shadow-sm hover:bg-brand-50 disabled:opacity-40"
          >
            Chọn nhiều ảnh
          </button>
        </div>
        <p className="text-center text-xs text-slate-500">
          {canCapture
            ? `Chụp từng trang hoặc chọn nhiều ảnh từ thư viện, tối đa ${MAX_PHOTOS} ảnh của cùng một học sinh. Thêm xong rồi bấm đọc ảnh.`
            : "Chọn giáo viên và học sinh để thêm ảnh nhật ký."}
        </p>

        {photos.length > 0 && (
          <>
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium text-slate-700">Đã thêm {photos.length}/{MAX_PHOTOS} ảnh</span>
              <button type="button" onClick={clearPhotos} className="rounded px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50">
                Xóa tất cả ảnh
              </button>
            </div>
            <div className="flex flex-col gap-2">
              {photos.map((photo, index) => (
                <div key={photo.id} className="flex gap-3 rounded-xl border border-slate-200 bg-white p-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={photo.url} alt={`Ảnh nhật ký ${index + 1}`} className="h-20 w-16 shrink-0 rounded-md bg-slate-50 object-contain" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-700">Ảnh {index + 1}: {photo.file.name}</p>
                    <p className={`mt-1 text-xs ${photo.status === "error" ? "text-red-600" : photo.status === "done" ? "text-emerald-700" : "text-slate-500"}`}>
                      {photo.status === "pending" ? "Chưa đọc" : photo.status === "processing" ? "AI đang đọc..." : photo.status === "done" ? "Đã đọc xong" : photo.error}
                    </p>
                    {photo.status === "error" && entries?.some((entry) => entry.sourceId === photo.id) && (
                      <p className="mt-1 text-xs text-amber-700">Đọc lại thất bại; bản nháp trước vẫn được giữ.</p>
                    )}
                    <div className="mt-2 flex gap-3">
                      <button type="button" onClick={() => removePhoto(photo.id)} aria-label={`Xóa ảnh ${index + 1}`} className="text-xs font-medium text-red-600">
                        Xóa
                      </button>
                      {(photo.status === "error" || photo.status === "done") && (
                        <button type="button" onClick={() => processPhotos([photo.id])} disabled={processing} aria-label={`Đọc lại ảnh ${index + 1}`} className="text-xs font-medium text-brand-700 disabled:opacity-40">
                          {photo.status === "error" ? "Thử lại" : "Đọc lại"}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
            {waitingPhotos.length > 0 && (
              <button
                type="button"
                onClick={() => processPhotos()}
                disabled={processing}
                className="flex items-center justify-center gap-2 rounded-lg bg-brand-700 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-brand-800 disabled:opacity-50"
              >
                {processing && <Spinner />}
                {processing ? `Đang đọc ảnh ${progress.current}/${progress.total}...` : `Đọc ${waitingPhotos.length} ảnh${failedCount ? " chưa xong" : ""}`}
              </button>
            )}
          </>
        )}
      </div>

      {processing && (
        <div role="status" aria-live="polite" className="flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-4 text-sm text-slate-500">
          <Spinner /> AI đang đọc ảnh {progress.current}/{progress.total}. Bạn có thể xóa ảnh để bỏ qua.
        </div>
      )}
      {!processing && failedCount > 0 && (
        <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Có {failedCount} ảnh đọc chưa thành công. Bạn có thể thử lại từng ảnh; các nhận xét đã đọc và chỉnh sửa vẫn được giữ.
        </p>
      )}

      {entries && (
        <fieldset disabled={processing} aria-label="Nhận xét đã đọc" className="flex min-w-0 flex-col gap-4 border-0 p-0">
          <h2 className="text-sm font-semibold text-slate-700">
            AI tìm thấy {entries.length} ngày từ {new Set(entries.map((entry) => entry.sourceId)).size} ảnh
          </h2>
          {duplicateDates.length > 0 && (
            <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              Ngày bị trùng: {duplicateDates.join(", ")}. Kiểm tra ảnh nguồn rồi bỏ chọn hoặc sửa ngày bị trùng trước khi gửi.
            </p>
          )}
          {pendingCount > 0 && (
            <p className="text-sm text-amber-800">Còn {pendingCount} ảnh chưa đọc. Hãy đọc hoặc xóa các ảnh đó trước khi gửi.</p>
          )}

          {entries.map((entry, idx) => {
            const sourceIndex = photos.findIndex((photo) => photo.id === entry.sourceId);
            const date = normalizeDate(entry.date);
            const res = entry.include ? results?.find((r) => r.date === date) : undefined;
            const alreadyFilled = monthStatus?.filledDates.some((item) => item.date === date);
            return (
              <div key={entry.id} className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4">
                <p className="truncate text-xs text-slate-500">Ảnh {sourceIndex + 1}: {photos[sourceIndex]?.file.name}</p>
                {date && duplicateDates.includes(date) && entry.include && (
                  <p className="text-xs font-medium text-amber-800">Ngày này bị trùng với một nhận xét khác đang chọn.</p>
                )}
                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={entry.include}
                    onChange={(e) => updateEntry(idx, { include: e.target.checked })}
                    className="h-5 w-5 rounded border-slate-300"
                  />
                  <label className="flex flex-1 items-center gap-2">
                    <span className="text-sm font-medium text-slate-700">Ngày</span>
                    <input
                      type="text"
                      value={entry.date}
                      onChange={(e) => updateEntry(idx, { date: e.target.value })}
                      placeholder="DD/MM/YYYY"
                      className="w-32 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm focus:border-brand-700 focus:outline-none focus:ring-1 focus:ring-brand-700"
                    />
                  </label>
                </div>

                {FIELDS.map((f) => (
                  <label key={f.key} className="flex flex-col gap-1.5">
                    <span className="text-sm font-medium text-slate-700">{f.label}</span>
                    {f.type === "rating" ? (
                      <select
                        value={entry.values[f.key]}
                        onChange={(e) => updateEntryValue(idx, f.key, e.target.value)}
                        className={inputClass}
                      >
                        <option value="">-- Chưa rõ --</option>
                        {(f.options ?? []).map((opt) => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                      </select>
                    ) : f.type === "textarea" ? (
                      <textarea
                        value={entry.values[f.key]}
                        onChange={(e) => updateEntryValue(idx, f.key, e.target.value)}
                        rows={3}
                        placeholder={f.placeholder}
                        className={`${inputClass} resize-y`}
                      />
                    ) : (
                      <input
                        type="text"
                        value={entry.values[f.key]}
                        onChange={(e) => updateEntryValue(idx, f.key, e.target.value)}
                        placeholder={f.placeholder}
                        className={inputClass}
                      />
                    )}
                  </label>
                ))}

                {(alreadyFilled || res?.conflict || entry.overwrite) && (
                  <label className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                    <input
                      type="checkbox"
                      checked={entry.overwrite}
                      onChange={(e) => updateEntry(idx, { overwrite: e.target.checked })}
                      className="mt-0.5 h-5 w-5 shrink-0"
                    />
                    <span>Cho phép cập nhật dữ liệu đã có của ngày này. Trường để trống sẽ giữ nguyên dữ liệu cũ.</span>
                  </label>
                )}

                {res && (
                  <p className={`text-sm font-medium ${res.ok ? "text-emerald-600" : "text-red-600"}`}>
                    {res.ok ? "✓ Đã ghi" : `✗ ${res.reason ?? "Lỗi"}`}
                  </p>
                )}
              </div>
            );
          })}

          {entries.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-xs text-slate-500">Chỉ gửi {entries.filter((entry) => entry.include).length} nhận xét đang chọn bên trên. Ảnh lỗi chưa có kết quả sẽ không được gửi.</p>
              <button
              type="button"
              onClick={handleSubmit}
              disabled={submitting || processing || pendingCount > 0 || duplicateDates.length > 0}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-3.5 text-base font-semibold text-white shadow-sm transition active:scale-[0.99] disabled:opacity-50"
            >
              {submitting && <Spinner />}
              {submitting ? "Đang gửi..." : "Gửi tất cả vào Google Sheet"}
              </button>
            </div>
          )}

          {results && (
            <p className="text-center text-sm font-medium text-slate-600">
              Đã ghi {results.filter((r) => r.ok).length}/{results.length} ngày.
            </p>
          )}
        </fieldset>
      )}
    </fieldset>
  );
}

function CameraIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
      <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z" />
      <circle cx="12" cy="13" r="3" />
    </svg>
  );
}

function Spinner({ className = "" }: { className?: string }) {
  return (
    <svg className={`h-4 w-4 animate-spin text-current ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 0 1 8-8V0C5.373 0 0 5.373 0 12h4z" />
    </svg>
  );
}
