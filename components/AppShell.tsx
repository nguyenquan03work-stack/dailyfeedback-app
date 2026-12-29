"use client";

import { useEffect, useState, type ReactNode } from "react";
import Logo from "./Logo";
import { isTetSeason } from "./seasonalTheme";

export default function AppShell({ children }: { children: ReactNode }) {
  const [tet, setTet] = useState(false);
  useEffect(() => {
    const refresh = () => setTet(isTetSeason());
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  return (
    <div className={`app-shell${tet ? " theme-tet" : ""}`}>
      <div className="page-frame">
        <header className="app-header">
          <Logo />
          <span className="header-note">{tet ? "Xuân Đinh Mùi · 2027" : "Mỗi ngày một bước tiến"}</span>
        </header>
        <main id="main-content">
          <section className="page-intro" aria-labelledby="page-title">
            <div className="intro-copy">
              <p className="eyebrow">{tet ? "KHAI XUÂN · VỮNG BƯỚC" : "ĐỒNG HÀNH CÙNG HỌC SINH"}</p>
              <h1 id="page-title">Nhật ký học tập<span className="title-dot">.</span></h1>
              <p className="intro-description">Lưu lại từng tiến bộ, vun đắp mỗi ngày.</p>
            </div>
            <div className="seasonal-art" aria-hidden="true"><TetDecoration /></div>
          </section>
          <div className="workflow-guide" aria-hidden="true">
            <span><b>01</b> Chọn học sinh</span><i />
            <span><b>02</b> Thêm ảnh</span><i />
            <span><b>03</b> Kiểm tra & gửi</span>
          </div>
          <section className="form-panel" aria-label="Cập nhật nhật ký học tập">
            <div className="panel-heading"><span className="section-marker" /><h2>Cập nhật nhật ký</h2><span className="panel-caption">Daily Feedback</span></div>
            <div className="app-form">{children}</div>
          </section>
        </main>
        <footer className="app-footer"><span className="footer-leaf" aria-hidden="true">✦</span> K-Maths <span>·</span> Nền tảng là cốt lõi</footer>
      </div>
    </div>
  );
}

function TetDecoration() {
  return (
    <svg viewBox="0 0 160 170" fill="none" focusable="false">
      <path d="M129 0v36M79 0v65" stroke="#c89b50" strokeWidth="1.5" />
      <g>
        <path d="M115 36h28v6h-28zM115 86h28v5h-28z" fill="#b88a42" />
        <ellipse cx="129" cy="64" rx="24" ry="24" fill="#ab3f35" />
        <ellipse cx="129" cy="64" rx="13" ry="24" stroke="#e8bd74" strokeWidth="1.2" />
        <path d="M129 42v44m0 5v17m-4-10v9m9-9v9" stroke="#e8bd74" strokeWidth="1.5" />
      </g>
      <g>
        <path d="M60 65h38v7H60zM60 130h38v6H60z" fill="#b88a42" />
        <ellipse cx="79" cy="101" rx="32" ry="31" fill="#8d302c" />
        <ellipse cx="79" cy="101" rx="18" ry="31" stroke="#e8bd74" strokeWidth="1.4" />
        <path d="M79 71v60m0 5v22m-6-14v13m12-13v13" stroke="#e8bd74" strokeWidth="1.5" />
        <path d="m79 88 10 13-10 13-10-13z" fill="#e8bd74" />
      </g>
      <path d="M0 140c23-8 25-33 40-39M17 130l-3-20" stroke="#8e7255" strokeWidth="2" strokeLinecap="round" />
      {[{x:15,y:109},{x:35,y:109},{x:5,y:135}].map(({x,y}) => (
        <g key={x} transform={`translate(${x} ${y})`}>
          {[0,72,144,216,288].map(a => <ellipse key={a} cy="-5" rx="3.5" ry="5" transform={`rotate(${a})`} fill="#e9bd62" />)}
          <circle r="2.5" fill="#ab3f35" />
        </g>
      ))}
    </svg>
  );
}
