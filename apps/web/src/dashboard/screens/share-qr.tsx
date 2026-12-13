import { Button, Dialog } from "@portifact/ui";
import { QrCode } from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";
import { encode, renderSVG } from "uqr";
import { useT } from "../context.tsx";

const options = { ecc: "M", border: 4 } as const;

// Share links include a bearer secret in the fragment. Never send them to a QR service.
export function qrImage(url: string) {
  const { data } = encode(url, options);
  const path = data
    .map((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : "")).join(""))
    .join("");
  return { size: data.length, path };
}

async function raster(url: string) {
  const { data } = encode(url, options);
  const canvas = document.createElement("canvas");
  const scale = Math.ceil(1024 / data.length);
  canvas.width = canvas.height = data.length * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "black";
  for (const [y, row] of data.entries())
    for (const [x, dark] of row.entries())
      if (dark) ctx.fillRect(x * scale, y * scale, scale, scale);
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("PNG unavailable"))),
      "image/png",
    ),
  );
}

export function ShareQr({ url }: { url: string }) {
  const t = useT();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState("");
  const image = useMemo(() => (open ? qrImage(url) : null), [url, open]);
  const view = useRef<HTMLDivElement>(null);
  async function run(action: "svg" | "png" | "copy" | "full") {
    setStatus("");
    try {
      if (action === "full") {
        await view.current?.requestFullscreen();
        return;
      }
      if (action === "copy") {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": raster(url) })]);
        setStatus(t("copy.copied"));
        return;
      }
      const blob =
        action === "svg"
          ? new Blob([renderSVG(url, options)], { type: "image/svg+xml" })
          : await raster(url);
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `portifact-qr.${action}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch {
      setStatus(t("qr.failed"));
    }
  }
  return (
    <>
      <Button
        intent="ghost"
        onClick={() => {
          setStatus("");
          setOpen(true);
        }}
      >
        <QrCode aria-hidden="true" className="size-4" />
        {t("qr.title")}
      </Button>
      <Dialog
        open={open}
        labelledBy={id}
        closeLabel={t("dataGrant.close")}
        onClose={() => setOpen(false)}
      >
        <h2 id={id} className="text-lg font-semibold">
          {t("qr.title")}
        </h2>
        <p className="text-sm text-text-muted">{t("qr.hint")}</p>
        <div ref={view} className="my-4 flex items-center justify-center bg-surface">
          {image && (
            <svg
              role="img"
              aria-label={t("qr.title")}
              className="aspect-square max-h-screen w-full"
              viewBox={`0 0 ${image.size} ${image.size}`}
              shapeRendering="crispEdges"
            >
              <title>{t("qr.title")}</title>
              <rect width="100%" height="100%" fill="white" />
              <path fill="black" d={image.path} />
            </svg>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {(["copy", "png", "svg", "full"] as const).map((action) =>
            action === "full" && !document.fullscreenEnabled ? null : (
              <Button key={action} intent="secondary" onClick={() => void run(action)}>
                {t(`qr.${action}`)}
              </Button>
            ),
          )}
        </div>
        <p role="status" className="text-sm">
          {status}
        </p>
      </Dialog>
    </>
  );
}
