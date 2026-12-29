export default function Logo() {
  return (
    <div className="brand" aria-label="K-Maths — Daily Feedback">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icons/icon-192.png" alt="" width={48} height={48} />
      <span><strong>K-MATHS</strong><small>DAILY FEEDBACK</small></span>
    </div>
  );
}
