// ---------------------------------------------------------------------------
// Tiện ích xử lý ngày dùng chung cho các API route đọc/ghi Google Sheet.
// Tách riêng để tránh lặp code giữa update-sheet và get-month-status.
// ---------------------------------------------------------------------------

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

// Google Sheets lưu ngày thật dưới dạng số serial (số ngày kể từ 1899-12-30).
// 25569 = số ngày giữa mốc đó và Unix epoch (1970-01-01).
function serialToDate(serial: number): Date {
  return new Date((Math.floor(serial) - 25569) * 86400000);
}

export function getVietnamDateParts(now = new Date()): { month: number; year: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Ho_Chi_Minh", month: "numeric", year: "numeric",
  }).formatToParts(now);
  return {
    month: Number(parts.find((part) => part.type === "month")?.value),
    year: Number(parts.find((part) => part.type === "year")?.value),
  };
}

function validDate(day: number, month: number, year: number): string | null {
  if (year < 1900 || year > 9999) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day) {
    return null;
  }
  return `${pad(day)}/${pad(month)}/${year}`;
}

// Chuẩn hoá bất kỳ giá trị nào trông giống ngày tháng về "DD/MM/YYYY", hoặc null.
export function normalizeDate(input: unknown): string | null {
  if (input === null || input === undefined) return null;

  if (typeof input === "number" && Number.isFinite(input)) {
    const d = serialToDate(input);
    return validDate(d.getUTCDate(), d.getUTCMonth() + 1, d.getUTCFullYear());
  }

  if (typeof input !== "string") return null;
  // Primary teacher tabs use headers such as "Thứ 7 - 26/12/2026".
  // Strip only a recognised weekday prefix, then validate the entire date.
  // Arbitrary text, impossible dates and partial ISO matches remain invalid.
  const s = input.trim().replace(
    /^(?:Thứ\s*(?:[2-7]|Hai|Ba|Tư|Năm|Sáu|Bảy)|Chủ\s*Nhật)(?=\s|[-–—:,])\s*(?:[-–—:,]\s*)?/iu,
    ""
  ).trim();
  if (!s) return null;

  let m = s.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})$/); // ISO
  if (m) {
    const [, yyyy, mm, dd] = m;
    return validDate(Number(dd), Number(mm), Number(yyyy));
  }
  m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2}|\d{4})$/); // DD/MM/YY(YY)
  if (m) {
    const [, dd, mm, yy] = m;
    return validDate(Number(dd), Number(mm), Number(yy.length === 2 ? `20${yy}` : yy));
  }
  return null;
}
