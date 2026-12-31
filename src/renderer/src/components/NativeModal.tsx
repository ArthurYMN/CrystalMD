import React, { useEffect, useId, useRef } from 'react';

interface NativeModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  maxWidthClass?: string;
  error?: string | null;
  onDismissError?: () => void;
}

export const NativeModal: React.FC<NativeModalProps> = ({
  open,
  onClose,
  title,
  children,
  maxWidthClass = 'max-w-lg',
  error,
  onDismissError,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    if (error && errorRef.current) {
      errorRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [error]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) {
          dialogRef.current.close();
        }
      }}
      className={`m-auto w-[92vw] ${maxWidthClass} rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl`}
    >
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
        <h2 id={titleId} className="text-base font-semibold text-slate-900">
          {title}
        </h2>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          className="lj-icon-btn h-8 w-8 text-sm"
          aria-label="关闭对话框"
        >
          ✕
        </button>
      </div>
      <div className="p-5">
        {error && (
          <div
            ref={errorRef}
            role="alert"
            className="mb-3 flex items-start justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          >
            <span className="min-w-0 flex-1 break-words select-text leading-relaxed">{error}</span>
            {onDismissError && (
              <button
                type="button"
                onClick={onDismissError}
                aria-label="关闭错误提示"
                className="shrink-0 rounded px-1 py-0.5 text-rose-500 hover:bg-rose-100 hover:text-rose-800"
              >
                ✕
              </button>
            )}
          </div>
        )}
        {children}
      </div>
    </dialog>
  );
};
