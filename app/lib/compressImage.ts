import { MAX_IMAGE_BYTES, SUPPORTED_IMAGE_TYPES } from "./imageLimits";

export const IMAGE_MAX_DIMENSION = 2000;
export const IMAGE_QUALITY = 0.85;
export const IMAGE_SIZE_THRESHOLD = MAX_IMAGE_BYTES;
const DIMENSION_STEPS = [IMAGE_MAX_DIMENSION, 1600, 1300, 1000, 800];
const QUALITY_STEPS = [IMAGE_QUALITY, 0.75, 0.65, 0.55, 0.4];

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(new Error("Không đọc được ảnh đã chọn."));
    reader.readAsDataURL(file);
  });
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Trình duyệt không mở được ảnh."));
    img.src = url;
  });
}

function fitsBudget(base64: string): boolean {
  return base64.length > 0 && Math.ceil(base64.length * 3 / 4) <= MAX_IMAGE_BYTES;
}

export type PreparedImage = { base64: string; mimeType: string };

/** Keep the original or highest-quality JPEG that fits the request budget. */
export async function prepareImage(file: File): Promise<PreparedImage> {
  const mimeType = file.type || "image/jpeg";
  if (!SUPPORTED_IMAGE_TYPES.includes(mimeType) || file.size === 0) {
    throw new Error("Vui lòng chọn ảnh JPEG, PNG, WebP hoặc HEIC hợp lệ.");
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    const longest = Math.max(img.naturalWidth, img.naturalHeight);
    if (!Number.isFinite(longest) || longest <= 0) throw new Error("Ảnh không hợp lệ.");

    if (file.size <= IMAGE_SIZE_THRESHOLD && longest <= IMAGE_MAX_DIMENSION) {
      const base64 = await fileToBase64(file);
      if (fitsBudget(base64)) return { base64, mimeType };
    }

    for (const dim of DIMENSION_STEPS) {
      const scale = Math.min(1, dim / longest);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Không thể xử lý ảnh trên trình duyệt này.");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      for (const quality of QUALITY_STEPS) {
        const dataUrl = canvas.toDataURL("image/jpeg", quality);
        if (!dataUrl.startsWith("data:image/jpeg;base64,")) continue;
        const base64 = dataUrl.split(",")[1] ?? "";
        if (fitsBudget(base64)) return { base64, mimeType: "image/jpeg" };
      }
    }
    throw new Error("Không thể nén ảnh về dung lượng cho phép.");
  } catch {
    // Unsupported preview formats can still be read by AI, but only if small enough.
    if (file.size <= MAX_IMAGE_BYTES) {
      const base64 = await fileToBase64(file);
      if (fitsBudget(base64)) return { base64, mimeType };
    }
    throw new Error("Không thể xử lý ảnh trong giới hạn dung lượng. Vui lòng chụp lại hoặc chọn ảnh JPEG nhỏ hơn 3 MB.");
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
