import { useState } from 'react';

interface AcademyCrestProps {
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

const CREST_SRC = '/assets/aistudio/WhatsApp_Image_2026-11-09_at_4.51.43_PM__1__82548d8d.jpeg';

export function AcademyCrest({ className = '', size = 'md' }: AcademyCrestProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const dims =
    size === 'sm' ? 'w-10 h-10' : size === 'lg' ? 'w-20 h-20' : 'w-12 h-12';

  if (imgFailed) {
    return (
      <div
        className={`${dims} ${className} rounded-full bg-[#0B1F3A] text-white flex items-center justify-center shrink-0 border border-[#1B3B6F]`}
        aria-label="Kadalarasan Silambam Academy Crest"
      >
        <svg viewBox="0 0 40 40" className="w-3/4 h-3/4" fill="none" stroke="currentColor" strokeWidth="2.2">
          <path d="M20 4L33 9V20C33 27.5 27.3 33.6 20 36C12.7 33.6 7 27.5 7 20V9L20 4Z" />
          <line x1="12" y1="27" x2="28" y2="11" strokeLinecap="round" />
          <line x1="28" y1="27" x2="12" y2="11" strokeLinecap="round" />
        </svg>
      </div>
    );
  }

  return (
    <img
      src={CREST_SRC}
      alt="Kadalarasan Silambam Sports & Martial Arts Academy Crest"
      referrerPolicy="no-referrer"
      onError={() => setImgFailed(true)}
      className={`${dims} ${className} rounded-full object-cover bg-white border border-slate-200 shrink-0`}
    />
  );
}
