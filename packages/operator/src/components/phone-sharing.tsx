import type { PhoneLink } from "@oneverse/core";
import { Check, Copy, Maximize, Smartphone } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type FocusEvent } from "react";
import { useTranslation } from "react-i18next";
import { renderSVG } from "uqr";
import { Button } from "@oneverse/ui/components/button";
import { ConfirmButton } from "@oneverse/ui/components/confirm-button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { Input } from "@oneverse/ui/components/input";
import { ShareButton } from "@oneverse/ui/components/share-button";
import type { PhoneSharing } from "../host";

/** How often the open dialog counts the phones again. */
const COUNT_MS = 5_000;

/**
 * Share to phones (issue #818): the QR code and the link people follow the
 * set with, without an account, how many do, and stopping it. The code fills
 * the screen to be scanned from a few rows away.
 */
export function PhoneSharingDialog({ sharing, title, open, onOpenChange }: { sharing: PhoneSharing; /** The set's name, for the phone's own share sheet. */ title: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useTranslation();
  /** Undefined: not read yet. */
  const [link, setLink] = useState<PhoneLink | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [large, setLarge] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    let live = true;
    const read = () =>
      sharing
        .load()
        .then((answer) => live && setLink(answer.link))
        // Counted again next time; the first time, it can still be shared.
        .catch(() => live && setLink((now) => now ?? null));
    void read();
    const timer = setInterval(() => void read(), COUNT_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [open, sharing]);

  const run = useCallback(async (step: () => Promise<PhoneLink | null>) => {
    setBusy(true);
    setFailed(false);
    try {
      setLink(await step());
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }, []);
  const url = link?.url;
  const qr = useMemo(() => (url ? renderSVG(url, { pixelSize: 8, whiteColor: "#ffffff", blackColor: "#000000" }) : ""), [url]);
  // As people read it out and type it.
  const spoken = url?.replace(/^https?:\/\//, "");
  const code = <div className="aspect-square overflow-hidden rounded-lg bg-white [&_svg]:size-full" role="img" aria-label={t("screens.phones.scan")} dangerouslySetInnerHTML={{ __html: qr }} data-testid="phones-qr" />;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setLarge(false);
          setCopied(false);
          setFailed(false);
        }
        onOpenChange(next);
      }}
    >
      {link && large ? (
        // Black on white whatever the app's look: it's scanned across a room.
        <DialogContent closable={false} className="flex h-dvh max-w-none flex-col items-center justify-center gap-6 rounded-none border-0 bg-white text-black sm:max-w-none" data-testid="phones-large">
          <DialogTitle className="sr-only">{t("screens.phones.title")}</DialogTitle>
          <div className="w-[min(90vw,calc(100dvh-14rem))]">{code}</div>
          <p className="text-center font-mono text-[clamp(1.25rem,4vw,3rem)] font-semibold break-all">{spoken}</p>
          <Button size="lg" className="bg-black text-white hover:bg-black/80" onClick={() => setLarge(false)} data-testid="phones-reduce">
            {t("screens.phones.reduce")}
          </Button>
        </DialogContent>
      ) : (
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto" data-testid="phones-dialog">
          <DialogHeader>
            <DialogTitle>{t("screens.phones.title")}</DialogTitle>
            <DialogDescription>{t("screens.phones.description")}</DialogDescription>
          </DialogHeader>
          {link ? (
            <>
              <div className="flex flex-col items-center gap-3">
                <div className="w-56">{code}</div>
                <p className="text-center text-sm text-muted-foreground">{t("screens.phones.scan")}</p>
                <Button variant="outline" size="sm" onClick={() => setLarge(true)} data-testid="phones-enlarge">
                  <Maximize />
                  {t("screens.phones.enlarge")}
                </Button>
              </div>
              <div className="flex flex-wrap gap-2">
                <Input readOnly value={link.url} aria-label={t("screens.phones.address")} onFocus={(event: FocusEvent<HTMLInputElement>) => event.target.select()} className="min-w-48 flex-1" data-testid="phones-url" />
                <Button
                  variant="outline"
                  onClick={() =>
                    void navigator.clipboard
                      .writeText(link.url)
                      .then(() => setCopied(true))
                      .catch(() => undefined)
                  }
                >
                  {copied ? <Check /> : <Copy />}
                  {t(copied ? "screens.phones.copied" : "screens.phones.copy")}
                </Button>
                <ShareButton link={{ title, url: link.url }} label={t("common.share")} />
              </div>
              <p className="text-sm text-muted-foreground">{t("screens.phones.follows")}</p>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                <p className="flex items-center gap-2 text-sm font-medium" role="status" data-testid="phones-followers" data-count={link.followers}>
                  <Smartphone className="size-4" aria-hidden />
                  {t("screens.phones.followers", { count: link.followers })}
                </p>
                <ConfirmButton
                  label={t("screens.phones.stop")}
                  confirmLabel={t("screens.phones.stopConfirm")}
                  busyLabel={t("screens.phones.stopping")}
                  cancelLabel={t("common.cancel")}
                  busy={busy}
                  onConfirm={() => run(async () => { await sharing.stop(); return null; })}
                />
              </div>
            </>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">{t("screens.phones.rights")}</p>
              <Button className="self-start" disabled={busy || link === undefined} onClick={() => void run(async () => (await sharing.start()).link)} data-testid="phones-start">
                <Smartphone />
                {t("screens.phones.start")}
              </Button>
            </>
          )}
          {failed ? <p role="alert" className="text-sm text-destructive">{t("screens.phones.failed")}</p> : null}
        </DialogContent>
      )}
    </Dialog>
  );
}

/** Its button, on the set's page and in the operator's console; `compact`: its icon alone where there's little room. */
export function PhoneSharingButton({ sharing, title, compact = false }: { sharing: PhoneSharing; title: string; compact?: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)} title={t("screens.phones.title")} data-testid="phones-open">
        <Smartphone />
        <span className={compact ? "@max-3xl:sr-only" : undefined}>{t("screens.phones.title")}</span>
      </Button>
      <PhoneSharingDialog sharing={sharing} title={title} open={open} onOpenChange={setOpen} />
    </>
  );
}
