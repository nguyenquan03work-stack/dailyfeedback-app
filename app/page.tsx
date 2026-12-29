import FeedbackForm from "@/components/FeedbackForm";
import Logo from "@/components/Logo";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col bg-slate-50">
      <header className="flex items-center gap-3 bg-brand-800 px-4 py-3 text-white shadow-sm">
        <Logo />
        <p className="text-sm font-medium text-brand-100">Nhật ký học tập hằng ngày</p>
      </header>
      <div className="flex-1 px-4 py-6">
        <FeedbackForm />
      </div>
    </main>
  );
}
