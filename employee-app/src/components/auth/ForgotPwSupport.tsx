import { ArrowLeft, Info } from "lucide-react";
import { Link } from "react-router-dom";

import BrandHeader from "./BrandHeader";

function ForgotPasswordPage() {
  return (
    <div className="min-h-screen bg-[radial-gradient(#b3dd87,transparent)] text-[#191c1d]">
      <BrandHeader />
      <main className="flex min-h-[calc(100vh-72px)] items-center justify-center px-8 py-16 sm:px-6 sm:py-24">
        <div className="w-full max-w-[448px]">
          <div className="rounded-xl bg-white p-6 shadow-lg sm:p-8">
            {/* Heading */}
            <h1 className="mb-5 text-center font-[Manrope,Inter,sans-serif] text-[24px] font-semibold leading-[34px] text-[#101828]">
              Forgot Password
            </h1>
            <div className="flex items-start gap-3 rounded-md bg-[#F1F3F5] px-4 py-5">
              <Info
                size={18}
                strokeWidth={2}
                className="mt-0.5 shrink-0 text-[#4F46E5]"
              />

              <p className="text-[14px] leading-6 text-[#101828]">
                Please contact administrator to check your email configurations.
              </p>
            </div>

            <Link
              to="/login"
              className="mt-6 flex h-[48px] w-full items-center justify-center gap-2 rounded-md bg-[#83bb49] text-sm font-semibold text-white transition-colors duration-200 hover:bg-[#334155]"
            >
              <ArrowLeft size={18} strokeWidth={2} />
              Back to Login
            </Link>
          </div>

          <footer className="mt-10 border-t border-[rgba(194,201,181,0.3)] pt-10 text-center text-sm text-[#625e58]">
            © 2026 iOneSoft Solutions
          </footer>
        </div>
      </main>
    </div>
  );
}

export default ForgotPasswordPage;
