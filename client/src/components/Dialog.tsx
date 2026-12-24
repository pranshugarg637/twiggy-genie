import { useEffect, useRef, type ReactNode } from "react";

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => e.target === ref.current && onClose()} className="m-auto max-h-[90dvh] w-[min(38rem,calc(100vw-1.5rem))] overflow-y-auto rounded-2xl bg-steel p-0 text-ink">
      <div className="p-5 sm:p-7">
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 className="font-display text-2xl leading-tight font-bold">{title}</h2>
          <button className="btn btn-plain min-h-10" onClick={onClose}>Close</button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
