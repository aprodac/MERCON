import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, FileText, Loader2, Printer, X } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

export interface PdfPreviewModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Saved as this, without ".pdf". */
  filename: string;
  /** What is shown: the PDF is made again when it changes. */
  pdfKey: readonly unknown[];
  load: () => Promise<Blob>;
  /** Only to look at: no Download or Print. */
  previewOnly?: boolean;
  /** Extra buttons before Download. */
  actions?: ReactNode;
}

/** A document as the server makes it, to check, download or print. All three are the same file. */
export function PdfPreviewModal({ open, onClose, title, filename, pdfKey, load, previewOnly = false, actions }: PdfPreviewModalProps) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [url, setUrl] = useState<string | null>(null);

  const { data: pdf, error, isError, refetch, isFetching } = useQuery({
    queryKey: ['pdf', ...pdfKey],
    queryFn: load,
    enabled: open,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });

  useEffect(() => {
    if (!pdf) {
      setUrl(null);
      return;
    }
    const next = URL.createObjectURL(pdf);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [pdf]);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent hideCloseButton aria-describedby={undefined} className="max-w-4xl h-[92vh] p-0 sm:p-0 gap-0 border border-border shadow-2xl overflow-hidden flex flex-col rounded-xl">
        <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-b border-border shrink-0">
          <DialogTitle className="flex min-w-0 items-center gap-2 text-sm font-semibold">
            <FileText className="size-4 shrink-0 text-brand" /> <span className="truncate">{title}</span>
          </DialogTitle>
          <div className="flex items-center gap-2">
            {actions}
            {url && !previewOnly && (
              <>
                <Button asChild variant="outline" size="sm">
                  <a href={url} download={`${filename.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'document'}.pdf`}><Download className="size-4" /> Download</a>
                </Button>
                <Button size="sm" onClick={() => frameRef.current?.contentWindow?.print()}><Printer className="size-4" /> Print</Button>
              </>
            )}
            <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close"><X className="size-4" /></Button>
          </div>
        </div>
        <div className="flex-1 min-h-0 bg-muted">
          {url ? (
            <iframe ref={frameRef} src={previewOnly ? `${url}#toolbar=0` : url} title={title} className="h-full w-full border-0" />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center text-sm text-muted-foreground">
              {isError && !isFetching ? (
                <>
                  <p>{error instanceof Error ? error.message : 'The PDF could not be made.'}</p>
                  <Button variant="outline" size="sm" onClick={() => refetch()}>Try again</Button>
                </>
              ) : (
                <><Loader2 className="size-5 animate-spin" /><p>Preparing the PDF…</p></>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
