"use client";

import { useState } from "react";
import Link from "next/link";
import { Menu, X } from "lucide-react";
import { ConnectButton } from "../ConnectButton";
import Image from "next/image";

const NAV_LINKS = [
  { label: "Home", href: "#home" },
  { label: "About", href: "#about" },
  { label: "Features", href: "#features" },
  { label: "Team", href: "#team" },
  { label: "Contact", href: "#contact" },
];

export default function NavBar() {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  return (
    <header className="fixed top-0 w-full z-50 animate-fadein">
      {/* Floating pill navbar */}
      <div className="max-w-5xl mx-auto px-4 pt-5">
        <div className="flex items-center justify-between h-14 px-5 bg-slate-900/95 backdrop-blur-xl rounded-2xl border border-white/10 shadow-2xl shadow-black/20">
          {/* Brand */}
          <Link href="/" className="flex items-center gap-2.5 group">
            <Image
              src="/skledge-logo.png"
              width={30}
              height={30}
              alt="SK-Ledge Logo"
            />
            <span className="whitespace-nowrap font-extrabold text-base text-white tracking-tight">
              SK-Ledge
            </span>
          </Link>

          {/* Desktop Nav */}
          <nav className="hidden lg:flex items-center gap-1">
            {NAV_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="text-xs font-semibold text-slate-400 hover:text-white px-3.5 py-2 rounded-xl hover:bg-white/8 transition-all"
              >
                {item.label}
              </Link>
            ))}
          </nav>

          {/* Desktop CTAs */}
          <div className="hidden lg:flex items-center gap-3">
            <ConnectButton />

            <Link
              href="/login"
              className="whitespace-nowrap px-4 py-2 bg-white/10 text-white text-xs font-bold rounded-xl hover:bg-white/20 transition-all border border-white/10"
            >
              Sign In
            </Link>
          </div>

          {/* Mobile Toggle */}
          <button
            className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-all"
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            aria-label="Toggle menu"
          >
            {isMobileMenuOpen ? (
              <X className="w-5 h-5" />
            ) : (
              <Menu className="w-5 h-5" />
            )}
          </button>
        </div>

        {/* Mobile Menu */}
        {isMobileMenuOpen && (
          <div className="lg:hidden mt-2 bg-slate-900/98 backdrop-blur-xl rounded-2xl border border-white/10 shadow-2xl overflow-hidden">
            <div className="flex flex-col p-3 gap-2">
              {NAV_LINKS.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="text-sm font-semibold text-slate-400 hover:text-white hover:bg-white/8 px-4 py-3 rounded-xl transition-all"
                >
                  {item.label}
                </Link>
              ))}
              <div className="h-px bg-white/8 my-1" />

              {/* 3. Inilagay din ang ConnectButton sa Mobile Menu para sa mga naka-smartphone */}
              <div className="flex justify-center py-1">
                <ConnectButton />
              </div>

              <Link
                href="/login"
                onClick={() => setIsMobileMenuOpen(false)}
                className="text-center px-4 py-3 bg-primary text-white text-sm font-bold rounded-xl hover:bg-primary/90 transition-all"
              >
                Sign In
              </Link>
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
