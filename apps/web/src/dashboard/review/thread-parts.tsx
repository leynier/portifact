// Read-only pieces of a thread shared by the review viewer and the history's earlier
// conversations. Quotes, names and bodies are untrusted text and are only rendered as text.
import { regionPercent } from "@portifact/anchors";
import type {
  AnnotationMessageView,
  AnnotationTarget,
  ImageRegionRequest,
  ImageRegionView,
} from "@portifact/contracts";
import { Avatar, Badge } from "@portifact/ui";
import { EyeOff } from "lucide-react";
import { createContext, type ReactNode, useContext } from "react";
import { useFormatDate, useRelativeTime, useT } from "../context.tsx";
import { MessageAttachments } from "./attachments.tsx";

/**
 * What the thread points at: the whole page, an element or a quote. `compact` keeps a long quote
 * to two lines, for a composer floating over the artifact.
 */
export function TargetSummary({
  target,
  region,
  compact = false,
}: {
  target: AnnotationTarget;
  /** The rectangle of the image the thread is about (decision 0028), if it has one. */
  region?: ImageRegionRequest | ImageRegionView | undefined;
  compact?: boolean;
}) {
  const t = useT();
  const { anchor } = target;
  if (region) {
    // The path and the numbers are untrusted data, rendered as text.
    return (
      <p className="text-sm text-text-muted break-words">
        {t("review.target.region", { path: region.image.path, ...regionPercent(region) })}
      </p>
    );
  }
  if (anchor.kind === "document") {
    return (
      <p className="text-sm text-text-muted">{t("review.target.general", { path: target.path })}</p>
    );
  }
  if (anchor.kind === "element") {
    return (
      <div className="text-sm break-words">
        <p className="font-mono text-xs text-text-muted">
          {t("review.target.element", { tag: anchor.tagName })}
        </p>
        {anchor.fingerprint ? (
          <blockquote
            className={`mt-1 border-l-2 border-border-strong pl-3 break-words ${compact ? "line-clamp-2" : ""}`}
          >
            {anchor.fingerprint}
          </blockquote>
        ) : null}
      </div>
    );
  }
  return (
    <figure className="text-sm leading-snug">
      <figcaption className="sr-only">{t("review.target.quote")}</figcaption>
      <blockquote
        className={`border-l-2 border-border-strong pl-3 break-words ${compact ? "line-clamp-2" : ""}`}
      >
        {anchor.quote.exact}
      </blockquote>
    </figure>
  );
}

/**
 * The minute the list of threads was last drawn. Its cards are memoized, so a new minute draws
 * their relative times again, and only them; without it a comment would read "now" for good.
 */
export const MinuteContext = createContext(0);

/** How long ago a moment was. */
function RelativeTime({ iso }: { iso: string }) {
  useContext(MinuteContext);
  return useRelativeTime()(iso);
}

/**
 * One message: the author's initial, name and how long ago they wrote it (the full date on
 * hover), whether it is hidden, and its body or why it has none. `actions` sit at the end of the
 * author's line, such as the message's menu.
 */
export function MessageContent({
  message,
  actions,
  artifactId,
}: {
  message: AnnotationMessageView;
  actions?: ReactNode;
  /** The artifact the message is on, to fetch its files (decision 0029). */
  artifactId?: string;
}) {
  const t = useT();
  const formatDate = useFormatDate();
  const author = message.own
    ? t("review.message.you")
    : (message.author?.name ?? t("review.message.formerAccount"));
  let body: ReactNode;
  if (message.state === "deleted") {
    body = <p className="text-sm text-text-muted italic">{t("review.message.deleted")}</p>;
  } else if (message.body === null) {
    body = <p className="text-sm text-text-muted italic">{t("review.message.hidden")}</p>;
  } else {
    body = (
      <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">{message.body}</p>
    );
  }
  return (
    <div className="flex gap-2.5">
      <Avatar name={message.author?.name || author} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex min-h-6 items-center gap-2">
          <p className="min-w-0 flex-1 text-sm">
            <span className="font-medium break-words">{author}</span>{" "}
            {message.postedVia && message.postedVia !== "web" ? (
              <Badge emphasis="quiet">{t(`origin.${message.postedVia}`)}</Badge>
            ) : null}{" "}
            <span className="text-xs text-text-muted">
              <time dateTime={message.createdAt} title={formatDate(message.createdAt, true)}>
                <RelativeTime iso={message.createdAt} />
              </time>
              {message.editedAt ? ` · ${t("review.message.edited")}` : ""}
            </span>
          </p>
          {actions}
        </div>
        {message.state === "hidden" && message.body !== null ? (
          <div>
            <Badge emphasis="quiet" icon={<EyeOff className="size-3.5" />}>
              {t("review.message.hidden")}
            </Badge>
          </div>
        ) : null}
        {body}
        {artifactId && message.attachments && message.attachments.length > 0 ? (
          <MessageAttachments artifactId={artifactId} files={message.attachments} />
        ) : null}
      </div>
    </div>
  );
}
