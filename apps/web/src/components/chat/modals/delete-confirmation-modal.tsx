"use client";

import { Loader2, Trash2 } from "lucide-react";
import { Sheet } from "../sheet";

interface DeleteConfirmationModalProps {
  show: boolean;
  setShow: (show: boolean) => void;
  selectedChatInfo: any;
  confirmDeleteGroup: () => void;
  isDeleting: boolean;
}

export function DeleteConfirmationModal({ show, setShow, selectedChatInfo, confirmDeleteGroup, isDeleting }: DeleteConfirmationModalProps) {
  if (!selectedChatInfo) return null;
  return (
    <Sheet open={show} onClose={() => !isDeleting && setShow(false)} z="z-[120]">
      <div className="flex flex-col items-center pt-3 text-center">
        <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-red-500/10 text-red-500">
          <Trash2 className="h-7 w-7" />
        </div>
        <h2 className="text-lg font-bold">Delete this group?</h2>
        <p className="mt-1 text-sm text-muted [overflow-wrap:anywhere]">
          <span className="font-semibold text-foreground">{selectedChatInfo.name}</span> and all its messages will be gone for every member. You can't undo this.
        </p>
      </div>
      <div className="mt-5 flex flex-col gap-2">
        <button
          type="button"
          onClick={confirmDeleteGroup}
          disabled={isDeleting}
          className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-red-500 py-3 text-sm font-semibold text-white disabled:opacity-60"
        >
          {isDeleting && <Loader2 className="h-4 w-4 animate-spin" />}
          {isDeleting ? "Deleting…" : "Delete for everyone"}
        </button>
        <button
          type="button"
          onClick={() => setShow(false)}
          disabled={isDeleting}
          className="w-full cursor-pointer rounded-2xl py-3 text-sm font-semibold hover:bg-foreground/5"
        >
          Keep the group
        </button>
      </div>
    </Sheet>
  );
}
