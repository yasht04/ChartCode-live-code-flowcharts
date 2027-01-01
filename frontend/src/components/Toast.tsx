import { AlertCircle, CheckCircle2 } from 'lucide-react';

export interface ToastState {
  message: string;
  kind: 'success' | 'error';
}

export function Toast({ toast }: { toast: ToastState | null }) {
  if (!toast) return null;

  const isSuccess = toast.kind === 'success';

  return (
    <div className="fixed bottom-9 left-1/2 -translate-x-1/2 z-50 pointer-events-none">
      <div
        className="inline-flex items-center gap-2 px-3 h-[32px] text-[12px] font-medium border ide-floating ide-transition"
        style={{
          background: 'var(--bg-elevated)',
          borderColor: isSuccess ? 'var(--sem-success)' : 'var(--sem-error)',
          borderRadius: 'var(--radius-2)',
          color: 'var(--text-primary)',
        }}
      >
        {isSuccess ? (
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--sem-success)' }} />
        ) : (
          <AlertCircle className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--sem-error)' }} />
        )}
        <span>{toast.message}</span>
      </div>
    </div>
  );
}
