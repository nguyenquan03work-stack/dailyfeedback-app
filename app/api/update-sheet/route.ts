import { NextResponse } from "next/server";
import { getSpreadsheet } from "@/app/lib/googleSheet";
import { FIELD_KEYS } from "@/app/lib/fields";
import { normalizeDate } from "@/app/lib/dateUtils";

export const dynamic = "force-dynamic";

// --- Route ----------------------------------------------------------------
type Entry = { date: string; overwrite?: boolean; [key: string]: unknown };
type Payload = { teacher: string; student: string; entries: Entry[] };

function isPayload(value: unknown): value is Payload {
  if (!value || typeof value !== "object") return false;
  const body = value as Partial<Payload>;
  return typeof body.teacher === "string" && typeof body.student === "string" &&
    Array.isArray(body.entries) && body.entries.length > 0 && body.entries.length <= 100 &&
    body.entries.every((entry) => entry && typeof entry === "object" &&
      typeof entry.date === "string" &&
      (entry.overwrite === undefined || typeof entry.overwrite === "boolean") &&
      FIELD_KEYS.every((key) => entry[key] === undefined ||
        (typeof entry[key] === "string" && entry[key].length <= 50000)));
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!isPayload(body) || !body.teacher.trim() || !body.student.trim()) {
    return NextResponse.json(
      { error: "Giáo viên, học sinh hoặc dữ liệu nhận xét không hợp lệ." },
      { status: 400 }
    );
  }

  const teacher = body.teacher.trim();
  const student = body.student.trim();
  const entries = body.entries;
  const seenDates = new Set<string>();
  for (const entry of entries) {
    const date = normalizeDate(entry.date);
    if (date && seenDates.has(date)) {
      return NextResponse.json({ error: `Ngày ${date} xuất hiện nhiều lần. Vui lòng bỏ chọn hoặc sửa ngày bị trùng.` }, { status: 400 });
    }
    if (date) seenDates.add(date);
  }

  try {
    const doc = await getSpreadsheet();

    const sheet = doc.sheetsByTitle[teacher];
    if (!sheet) {
      return NextResponse.json(
        { error: `No sheet tab found for teacher "${teacher}"` },
        { status: 404 }
      );
    }

    // Load Row 1 (dates) and build date -> column-index map (raw value first).
    await sheet.loadCells({
      startRowIndex: 0,
      endRowIndex: 1,
      startColumnIndex: 0,
      endColumnIndex: sheet.columnCount,
    });
    const dateToCol = new Map<string, number>();
    const ambiguousDates = new Set<string>();
    for (let col = 0; col < sheet.columnCount; col++) {
      const cell = sheet.getCell(0, col);
      const key = normalizeDate(cell.value) ?? normalizeDate(cell.formattedValue);
      if (key) {
        if (dateToCol.has(key)) ambiguousDates.add(key);
        else dateToCol.set(key, col);
      }
    }

    // Load Column C (index 2) from row 3 down, find the student row.
    await sheet.loadCells({
      startRowIndex: 2,
      endRowIndex: sheet.rowCount,
      startColumnIndex: 2,
      endColumnIndex: 3,
    });
    let studentRow = -1;
    for (let row = 2; row < sheet.rowCount; row++) {
      const v = sheet.getCell(row, 2).value;
      if (v != null && String(v).trim() === student) {
        if (studentRow !== -1) {
          return NextResponse.json({ error: "Có nhiều học sinh trùng tên trong tab. Vui lòng phân biệt tên trên Sheet trước khi gửi." }, { status: 409 });
        }
        studentRow = row;
      }
    }
    if (studentRow === -1) {
      return NextResponse.json(
        { error: `Student "${student}" not found in column C of tab "${teacher}"` },
        { status: 404 }
      );
    }

    // For each entry, match date and stage the 3 (N) cells.
    const results: Array<{ date: string; ok: boolean; reason?: string; conflict?: boolean }> = [];
    let anyWritten = false;

    for (const entry of entries) {
      const targetDate = normalizeDate(entry.date);
      if (!targetDate) {
        results.push({ date: String(entry.date ?? ""), ok: false, reason: "Ngày không hợp lệ" });
        continue;
      }
      const col = dateToCol.get(targetDate);
      if (col === undefined) {
        results.push({ date: targetDate, ok: false, reason: "Không thấy cột ngày này trong Row 1" });
        continue;
      }
      if (ambiguousDates.has(targetDate) || col < 3 || col + FIELD_KEYS.length > sheet.columnCount ||
        [...dateToCol.values()].some((otherCol) => otherCol > col && otherCol < col + FIELD_KEYS.length)) {
        results.push({ date: targetDate, ok: false, reason: "Cấu trúc cột ngày trên Sheet bị trùng hoặc không đủ ô dữ liệu. Vui lòng kiểm tra Sheet." });
        continue;
      }

      await sheet.loadCells({
        startRowIndex: studentRow,
        endRowIndex: studentRow + 1,
        startColumnIndex: col,
        endColumnIndex: col + FIELD_KEYS.length,
      });
      const cells = FIELD_KEYS.map((_, i) => sheet.getCell(studentRow, col + i));
      const incoming = FIELD_KEYS.map((key) => typeof entry[key] === "string" ? entry[key] as string : "");
      if (!incoming.some((value) => value.trim() !== "")) {
        results.push({ date: targetDate, ok: false, reason: "Nhận xét đang trống. Vui lòng kiểm tra lại ảnh hoặc nhập nội dung." });
        continue;
      }
      const hasExisting = cells.some((cell) => Boolean(cell.formula) ||
        (cell.value != null && String(cell.value).trim() !== ""));
      const hasChanges = cells.some((cell, i) => incoming[i].trim() !== "" &&
        (Boolean(cell.formula) || String(cell.value ?? "") !== incoming[i]));
      if (hasExisting && hasChanges && entry.overwrite !== true) {
        results.push({ date: targetDate, ok: false, conflict: true,
          reason: "Ngày này đã có dữ liệu. Chỉ gửi lại sau khi chọn cho phép cập nhật. Các trường để trống sẽ giữ nguyên dữ liệu cũ." });
        continue;
      }
      cells.forEach((cell, i) => {
        // Empty OCR fields must never erase existing values or formulas.
        if (incoming[i].trim() !== "" && (cell.formula || String(cell.value ?? "") !== incoming[i])) {
          cell.value = incoming[i];
          anyWritten = true;
        }
      });
      results.push({ date: targetDate, ok: true });
    }

    if (anyWritten) await sheet.saveUpdatedCells();

    return NextResponse.json({
      ok: true,
      teacher,
      student,
      studentRow: studentRow + 1, // 1-based for humans
      results,
    });
  } catch (err) {
    console.error("update-sheet error:", err);
    const message =
      err instanceof Error ? err.message : "Failed to update sheet";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
