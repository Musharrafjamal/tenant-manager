"use client";

import { AnimatePresence, motion } from "motion/react";
import { useCallback, useMemo, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { addDocuments, deleteDocument } from "@/app/actions";
import { DOCS_BUCKET } from "@/lib/env";
import { refreshData } from "@/lib/store";
import { compressImage } from "@/lib/image";
import { formatDate } from "@/lib/money";
import { DOC_KIND_LABEL, type DocumentKind, type TenantDocument } from "@/lib/types";
import { Sheet, SheetForm } from "./sheet";
import { buzz, useToast } from "./toast";
import { Field, Input, Section, cx } from "./ui";
import { useIsClient } from "./use-client";

export type DocWithUrl = TenantDocument & { url: string | null };

const MAX_BYTES = 10 * 1024 * 1024;
const KINDS: DocumentKind[] = ["id_proof", "agreement", "other"];

const isPdf = (d: { mime_type: string | null; file_path: string }) =>
  d.mime_type === "application/pdf" || d.file_path.toLowerCase().endsWith(".pdf");

/** ID proof, agreements and other papers for one tenant. Only you can see these. */
export function DocumentsSection({ tenantId, tenantName, docs }: { tenantId: string; tenantName: string; docs: DocWithUrl[] }) {
  const [adding, setAdding] = useState(false);
  const [openCount, setOpenCount] = useState(0);
  const [viewing, setViewing] = useState<DocWithUrl | null>(null);
  const [, start] = useTransition();
  const toast = useToast();
  const close = useCallback(() => setAdding(false), []);

  const remove = (d: DocWithUrl) => {
    if (!confirm(`Delete this ${DOC_KIND_LABEL[d.kind].toLowerCase()}? This can't be undone.`)) return;
    setViewing(null);
    start(async () => {
      const r = await deleteDocument(d.id);
      if (r.ok) await refreshData();
      toast.show(r.ok ? "Document deleted" : r.error, r.ok ? "neutral" : "error");
    });
  };

  return (
    <Section
      title="Documents"
      action={
        <button
          onClick={() => {
            setOpenCount((n) => n + 1);
            setAdding(true);
          }}
          className="h-9 rounded-full bg-neel-soft px-3.5 text-[14px] font-medium text-neel"
        >
          Add
        </button>
      }
    >
      {docs.length === 0 ? (
        <button
          onClick={() => {
            setOpenCount((n) => n + 1);
            setAdding(true);
          }}
          className="flex w-full items-center gap-3 rounded-[22px] border border-dashed border-line-strong px-5 py-5 text-left"
        >
          <DocIcon />
          <span>
            <span className="block text-[15px] font-medium">Add ID proof or agreement</span>
            <span className="block text-[13px] text-muted">A photo or a PDF. Only you can see these, not on their link.</span>
          </span>
        </button>
      ) : (
        <ul className="grid grid-cols-3 gap-2">
          {docs.map((d) => (
            <li key={d.id}>
              <button
                onClick={() => (isPdf(d) && d.url ? window.open(d.url, "_blank", "noopener") : setViewing(d))}
                className="block w-full text-left"
              >
                <span className="relative block aspect-[3/4] overflow-hidden rounded-2xl bg-surface">
                  {d.url && !isPdf(d) ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={d.url} alt="" className="absolute inset-0 h-full w-full object-cover" />
                  ) : (
                    <span className="absolute inset-0 grid place-items-center text-muted">
                      <DocIcon pdf={isPdf(d)} />
                    </span>
                  )}
                </span>
                <span className="mt-1.5 block truncate text-[13px] font-medium">{DOC_KIND_LABEL[d.kind]}</span>
                <span className="block truncate text-[12px] text-muted">{d.note || formatDate(d.created_at.slice(0, 10))}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <DocumentSheet key={openCount} open={adding} onClose={close} tenantId={tenantId} tenantName={tenantName} />
      <DocViewer doc={viewing} onClose={() => setViewing(null)} onDelete={remove} />
    </Section>
  );
}

function DocumentSheet({ open, onClose, tenantId, tenantName }: { open: boolean; onClose: () => void; tenantId: string; tenantName: string }) {
  const [kind, setKind] = useState<DocumentKind>("id_proof");
  const [files, setFiles] = useState<File[]>([]);
  const previews = useMemo(() => files.map((f) => (f.type.startsWith("image/") ? URL.createObjectURL(f) : null)), [files]);

  const upload = useCallback(
    async (fd: FormData) => {
      try {
        // Loaded only when a file is uploaded, so the app opens lighter.
        const { createClient } = await import("@/lib/supabase/client");
        const supabase = createClient();
        const { data } = await supabase.auth.getUser();
        if (!data.user) return "Please sign in again.";
        for (const f of files) {
          const pdf = f.type === "application/pdf";
          // Keep ID text readable: larger and sharper than meter photos.
          const blob = pdf ? f : await compressImage(f, 2200, 0.88);
          if (blob.size > MAX_BYTES) return `${f.name} is over 10 MB.`;
          const ext = pdf ? "pdf" : blob.type === "image/jpeg" ? "jpg" : f.name.split(".").pop()?.toLowerCase() || "jpg";
          const path = `${data.user.id}/${tenantId}/${crypto.randomUUID()}.${ext}`;
          const type = pdf ? "application/pdf" : blob.type || f.type || "image/jpeg";
          const { error } = await supabase.storage.from(DOCS_BUCKET).upload(path, blob, { contentType: type, upsert: false });
          if (error) return `The upload didn't work: ${error.message}`;
          fd.append("file_path", path);
          fd.append("mime_type", type);
          fd.append("size_bytes", String(blob.size));
        }
        return null;
      } catch (e) {
        return e instanceof Error ? e.message : "The upload didn't work.";
      }
    },
    [files, tenantId],
  );

  return (
    <Sheet open={open} onClose={onClose} title={`Document for ${tenantName.split(" ")[0]}`}>
      <SheetForm
        action={addDocuments}
        onDone={onClose}
        submitLabel={files.length > 1 ? `Save ${files.length} files` : "Save document"}
        beforeSubmit={upload}
        validate={() => (files.length ? null : "Take a photo or pick a file.")}
        optimistic={{ saving: files.length > 1 ? `Uploading ${files.length} files…` : "Uploading document…" }}
        savedMessage="Document saved"
      >
        <input type="hidden" name="tenant_id" value={tenantId} />
        <input type="hidden" name="kind" value={kind} />
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Kind of document">
          {KINDS.map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => setKind(k)}
              className={cx("h-10 rounded-full px-4 text-[14px] font-medium", kind === k ? "bg-ink text-white" : "bg-paper text-ink-soft")}
            >
              {DOC_KIND_LABEL[k]}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <PickButton label="Take photo" capture onPick={(f) => setFiles((x) => [...x, ...f])} />
          <PickButton label="Choose file" onPick={(f) => setFiles((x) => [...x, ...f])} />
        </div>
        {kind === "id_proof" && files.length === 1 ? (
          <p className="-mt-1 text-[13px] text-muted">Add the back side too if the ID has one.</p>
        ) : null}

        {files.length ? (
          <ul className="grid grid-cols-3 gap-2">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`} className="relative aspect-[3/4] overflow-hidden rounded-2xl bg-paper">
                {previews[i] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={previews[i]!} alt="" className="absolute inset-0 h-full w-full object-cover" />
                ) : (
                  <span className="absolute inset-0 grid place-items-center p-2 text-center text-[12px] text-ink-soft">
                    <DocIcon pdf />
                    <span className="mt-1 line-clamp-2 break-all">{f.name}</span>
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setFiles((x) => x.filter((_, j) => j !== i))}
                  className="absolute right-1.5 top-1.5 grid size-7 place-items-center rounded-full bg-ink/70 text-white"
                  aria-label="Remove"
                >
                  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
                    <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  </svg>
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        <Field label="Note (optional)">
          <Input name="note" placeholder="Aadhaar, front and back" />
        </Field>
      </SheetForm>
    </Sheet>
  );
}

function PickButton({ label, capture, onPick }: { label: string; capture?: boolean; onPick: (files: File[]) => void }) {
  return (
    <label className="flex h-12 cursor-pointer items-center justify-center gap-2 rounded-2xl bg-paper text-[15px] font-medium text-ink">
      {capture ? (
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.7">
          <path d="M4 8h3l2-3h6l2 3h3v11H4z" strokeLinejoin="round" />
          <circle cx="12" cy="13" r="3.5" />
        </svg>
      ) : (
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.7">
          <path d="M6 3h8l4 4v14H6z M14 3v4h4" strokeLinejoin="round" />
        </svg>
      )}
      {label}
      <input
        type="file"
        className="sr-only"
        accept={capture ? "image/*" : "image/*,application/pdf"}
        capture={capture ? "environment" : undefined}
        multiple={!capture}
        onChange={(e) => {
          const picked = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (picked.length) {
            buzz();
            onPick(picked);
          }
        }}
      />
    </label>
  );
}

function DocViewer({ doc, onClose, onDelete }: { doc: DocWithUrl | null; onClose: () => void; onDelete: (d: DocWithUrl) => void }) {
  const isClient = useIsClient();
  if (!isClient) return null;
  return createPortal(
    <AnimatePresence>
      {doc ? (
        <motion.div className="fixed inset-0 z-50 flex flex-col bg-[#0e100d]/95" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="flex items-center justify-between gap-3 px-5 pt-safe text-white">
            <p className="min-w-0 truncate py-4 text-[15px] font-medium">
              {DOC_KIND_LABEL[doc.kind]}
              {doc.note ? `, ${doc.note}` : ""}
            </p>
            <div className="flex shrink-0 gap-1">
              <button className="h-10 px-2 text-[15px] text-[#f3a9ae]" onClick={() => onDelete(doc)}>
                Delete
              </button>
              <button className="h-10 px-2 text-[15px]" onClick={onClose}>
                Close
              </button>
            </div>
          </div>
          <div className="flex flex-1 items-center justify-center overflow-auto p-3" onClick={onClose}>
            {doc.url ? (
              <motion.img
                src={doc.url}
                alt={DOC_KIND_LABEL[doc.kind]}
                className="max-h-full w-full object-contain"
                initial={{ scale: 0.95 }}
                animate={{ scale: 1 }}
                transition={{ type: "spring", stiffness: 300, damping: 30 }}
              />
            ) : (
              <p className="text-[15px] text-white/80">This file couldn&apos;t be loaded. Reload the page and try again.</p>
            )}
          </div>
          {doc.url ? (
            <a href={doc.url} target="_blank" rel="noopener" className="mx-auto mb-6 text-[14px] font-medium text-white/80 pb-safe">
              Open full size
            </a>
          ) : null}
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}

function DocIcon({ pdf }: { pdf?: boolean }) {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.5" className="shrink-0 text-muted">
      <path d="M6 3h8l4 4v14H6z M14 3v4h4" strokeLinejoin="round" />
      {pdf ? <path d="M9 14h6M9 17h4" strokeLinecap="round" /> : <circle cx="12" cy="13" r="2.5" />}
    </svg>
  );
}
