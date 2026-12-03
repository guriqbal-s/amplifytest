'use client';

export default function ReloadButton() {
  return (
    <button type="button" onClick={() => window.location.reload()} className="h-11 w-full rounded-full bg-fg text-[14px] font-medium text-bg">
      Try again
    </button>
  );
}
