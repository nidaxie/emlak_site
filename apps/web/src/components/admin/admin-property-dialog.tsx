import { useEffect, useRef } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { inputClass } from '@/components/market-ui';

export function PropertyActionDialog({
  open,
  pending,
  title,
  description,
  facts,
  confirmLabel,
  confirmClassName,
  reason,
  error,
  onReason,
  onConfirm,
  onOpenChange,
}: {
  open: boolean;
  pending: boolean;
  title: string;
  description: string;
  facts: Array<{ label: string; value: string }>;
  confirmLabel: string;
  confirmClassName: string;
  reason: string;
  error: string;
  onReason: (value: string) => void;
  onConfirm: () => void;
  onOpenChange: (open: boolean) => void;
}) {
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const trimmed = reason.trim();
  const valid = trimmed.length >= 3 && trimmed.length <= 500;

  useEffect(() => {
    if (!open) return undefined;
    const frame = window.requestAnimationFrame(() => fieldRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && pending) return;
        onOpenChange(next);
      }}
    >
      <DialogContent
        className="max-w-lg"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          fieldRef.current?.focus();
        }}
        onEscapeKeyDown={(event) => {
          if (pending) event.preventDefault();
        }}
        onPointerDownOutside={(event) => {
          if (pending) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <dl className="grid gap-2 text-sm">
          {facts.map((fact) => (
            <div key={fact.label} className="flex justify-between gap-3">
              <dt className="text-[#4B5563]">{fact.label}</dt>
              <dd className="min-w-0 break-words text-right font-semibold text-[#1F2933]">{fact.value}</dd>
            </div>
          ))}
        </dl>
        <label className="grid gap-2 text-sm font-semibold" htmlFor="admin-property-reason">
          Gerekçe
          <textarea
            ref={fieldRef}
            id="admin-property-reason"
            className={`${inputClass} h-28 py-3`}
            data-testid="textarea-property-reason"
            value={reason}
            onChange={(event) => onReason(event.target.value)}
          />
        </label>
        <p className="text-xs text-[#4B5563]" data-testid="text-property-reason-count">
          {trimmed.length}/500
          {!valid && ' · Gerekçe boşluklar temizlendikten sonra 3 ile 500 karakter arasında olmalıdır.'}
        </p>
        {error && (
          <p role="alert" className="text-sm text-destructive" data-testid="text-property-action-error">
            {error}
          </p>
        )}
        <DialogFooter>
          <button
            type="button"
            className="h-10 rounded-xl border border-border px-4 text-sm font-semibold"
            disabled={pending}
            onClick={() => onOpenChange(false)}
          >
            İptal
          </button>
          <button
            type="button"
            data-testid="button-confirm-property-action"
            className={confirmClassName}
            disabled={!valid || pending}
            onClick={onConfirm}
          >
            {pending ? 'İşleniyor…' : confirmLabel}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
