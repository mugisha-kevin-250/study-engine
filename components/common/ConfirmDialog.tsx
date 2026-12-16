"use client";

import React, { useCallback } from "react";
import Modal from "./Modal";

type ConfirmDialogProps = {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

export default function ConfirmDialog({ open, title, message, confirmLabel = "Confirm", cancelLabel = "Cancel", destructive = false, onConfirm, onCancel }: ConfirmDialogProps) {
  const close = useCallback(() => onCancel(), [onCancel]);
  return (
    <Modal open={open} onClose={close} title={title} description={message} size="sm">
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={onCancel} className="min-h-11 rounded-xl border border-white/20 px-4 text-sm font-semibold hover:bg-white/10">{cancelLabel}</button>
        <button type="button" onClick={onConfirm} className={`min-h-11 rounded-xl px-4 text-sm font-bold text-white ${destructive ? "bg-rose-600 hover:bg-rose-500" : "bg-emerald-600 hover:bg-emerald-500"}`}>{confirmLabel}</button>
      </div>
    </Modal>
  );
}
