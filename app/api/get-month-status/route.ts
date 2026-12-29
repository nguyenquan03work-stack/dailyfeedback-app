import { NextResponse } from "next/server";
import { getSpreadsheet } from "@/app/lib/googleSheet";
import { FIELD_KEYS } from "@/app/lib/fields";
import { normalizeDate, getVietnamDateParts } from "@/app/lib/dateUtils";

export const dynamic = "force-dynamic";

// Cho giáo viên biết những ngày nào trong THÁNG HIỆN TẠI (theo giờ
// Việt Nam) của học sinh đã có dữ liệu trên Google Sheet rồi,
// để không cần chụp lại các ngày đó nữa.
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const teacher = searchParams.get("teacher")?.trim();
  const student = searchParams.get("student")?.trim();

  if (!teacher || !student) {
    return NextResponse.json({ error: "Missing teacher or student" }, { status: 400 });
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

    const { month: curMonth, year: curYear } = getVietnamDateParts();

    // Load Row 1 (dates), giữ lại các cột thuộc tháng/năm hiện tại.
    await sheet.loadCells({
      startRowIndex: 0,
      endRowIndex: 1,
      startColumnIndex: 0,
      endColumnIndex: sheet.columnCount,
    });

    const monthCols: Array<{ date: string; col: number; day: number }> = [];
    for (let col = 0; col < sheet.columnCount; col++) {
      const cell = sheet.getCell(0, col);
      const key = normalizeDate(cell.value) ?? normalizeDate(cell.formattedValue);
      if (!key) continue;
      const [dd, mm, yyyy] = key.split("/").map(Number);
      if (mm === curMonth && yyyy === curYear && col + FIELD_KEYS.length <= sheet.columnCount) {
        monthCols.push({ date: key, col, day: dd });
      }
    }

    if (monthCols.length === 0) {
      return NextResponse.json({ teacher, student, month: curMonth, year: curYear, filledDates: [] });
    }

    // Load Column C (index 2) từ row 3, tìm dòng của học sinh.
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
        studentRow = row;
        break;
      }
    }
    if (studentRow === -1) {
      return NextResponse.json(
        { error: `Student "${student}" not found in column C of tab "${teacher}"` },
        { status: 404 }
      );
    }

    // Load đúng vùng cần thiết trên dòng của học sinh rồi kiểm tra từng khối ngày.
    const minCol = Math.min(...monthCols.map((m) => m.col));
    const maxCol = Math.max(...monthCols.map((m) => m.col)) + FIELD_KEYS.length;
    await sheet.loadCells({
      startRowIndex: studentRow,
      endRowIndex: studentRow + 1,
      startColumnIndex: minCol,
      endColumnIndex: maxCol,
    });

    const filledDates = monthCols
      .filter(({ col }) => {
        for (let i = 0; i < FIELD_KEYS.length; i++) {
          const v = sheet.getCell(studentRow, col + i).value;
          if (v != null && String(v).trim() !== "") return true;
        }
        return false;
      })
      .sort((a, b) => a.day - b.day)
      .map(({ date, day }) => ({ date, day }));

    return NextResponse.json({ teacher, student, month: curMonth, year: curYear, filledDates });
  } catch (err) {
    console.error("get-month-status error:", err);
    const message = err instanceof Error ? err.message : "Failed to load month status";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
