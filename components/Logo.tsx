// ---------------------------------------------------------------------------
// Logo K-Maths hiển thị trên thanh tiêu đề (đặt trong khung trắng bo góc để
// nổi bật trên nền xanh navy của header). File ảnh: public/logo.png
// ---------------------------------------------------------------------------
export default function Logo({ className = "h-12" }: { className?: string }) {
  return (
    <div className={`flex shrink-0 items-center rounded-lg bg-white px-2 py-1.5 shadow-sm ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo.png" alt="K-Maths" className="h-full w-auto object-contain" />
    </div>
  );
}
