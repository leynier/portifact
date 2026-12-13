// The host supplies structured tool results over the Apps bridge. Nothing in the resource
// identifies a viewer. No remote scripts, artifact frames, ambient cookies or direct API calls.
import type { McpServer } from "@modelcontextprotocol/server";

export const CARD_URI = "ui://portifact/review-v1.html";
const mimeType = "text/html;profile=mcp-app";
const ui = {
  prefersBorder: true,
  csp: { connectDomains: [], resourceDomains: [], frameDomains: [] },
  permissions: { clipboardWrite: {} },
};
const cards = new Set([
  "publish_document",
  "commit_upload",
  "get_artifact",
  "list_open_feedback",
  "list_annotations",
  "read_artifact",
]);

export function cardMetadata(name: string) {
  return cards.has(name) ? { _meta: { ui: { resourceUri: CARD_URI } } } : {};
}

export function registerCard(server: McpServer) {
  server.registerResource("Portifact", CARD_URI, { mimeType, _meta: { ui } }, async () => ({
    contents: [{ uri: CARD_URI, mimeType, text: cardHtml, _meta: { ui } }],
  }));
}

const labels = {
  en: [
    "Open",
    "Copy link",
    "Preview",
    "Comments",
    "Reply",
    "Resolve",
    "Done",
    "Could not complete this action. Check access and try again.",
    "No open comments",
    "Expires",
    "Access",
    "Show details",
  ],
  es: [
    "Abrir",
    "Copiar enlace",
    "Vista previa",
    "Comentarios",
    "Responder",
    "Resolver",
    "Listo",
    "No se pudo completar la acción. Revisa el acceso e inténtalo de nuevo.",
    "Sin comentarios abiertos",
    "Vence",
    "Acceso",
    "Ver detalles",
  ],
  de: [
    "Öffnen",
    "Link kopieren",
    "Vorschau",
    "Kommentare",
    "Antworten",
    "Erledigen",
    "Fertig",
    "Aktion fehlgeschlagen. Prüfe den Zugriff und versuche es erneut.",
    "Keine offenen Kommentare",
    "Läuft ab",
    "Zugriff",
    "Details anzeigen",
  ],
  fr: [
    "Ouvrir",
    "Copier le lien",
    "Aperçu",
    "Commentaires",
    "Répondre",
    "Résoudre",
    "Terminé",
    "Action impossible. Vérifiez les accès et réessayez.",
    "Aucun commentaire ouvert",
    "Expiration",
    "Accès",
    "Afficher les détails",
  ],
  pt: [
    "Abrir",
    "Copiar link",
    "Prévia",
    "Comentários",
    "Responder",
    "Resolver",
    "Pronto",
    "Falha na ação. Confira o acesso e tente novamente.",
    "Sem comentários abertos",
    "Expira",
    "Acesso",
    "Ver detalhes",
  ],
  ru: [
    "Открыть",
    "Копировать ссылку",
    "Просмотр",
    "Комментарии",
    "Ответить",
    "Решить",
    "Готово",
    "Не удалось выполнить действие. Проверьте доступ и повторите попытку.",
    "Нет открытых комментариев",
    "Истекает",
    "Доступ",
    "Подробнее",
  ],
  ja: [
    "開く",
    "リンクをコピー",
    "プレビュー",
    "コメント",
    "返信",
    "解決",
    "完了",
    "操作できませんでした。アクセス権を確認し、もう一度お試しください。",
    "未解決のコメントはありません",
    "期限",
    "アクセス",
    "詳細を表示",
  ],
  zh: [
    "打开",
    "复制链接",
    "预览",
    "评论",
    "回复",
    "解决",
    "完成",
    "操作失败。请检查访问权限后重试。",
    "没有待处理的评论",
    "到期时间",
    "访问权限",
    "查看详情",
  ],
};

// Fixed markup only. The host may render an artifact containing arbitrary scripts as plain text.
export const cardHtml = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Portifact</title>
<style>
body{color-scheme:light dark;font:var(--font-text-md,normal 1rem/1.5 system-ui);margin:1rem;color:var(--color-text-primary,CanvasText);overflow-wrap:anywhere}
button,a,textarea{box-sizing:border-box;font:inherit;color:inherit;padding:.5em .8em;background:var(--color-background-secondary,ButtonFace);border:1px solid var(--color-border-secondary,GrayText);border-radius:var(--border-radius-md,.5em);margin:.25em .25em .25em 0}
a,button{display:inline-block;cursor:pointer}textarea{width:100%}article,section{border-top:1px solid var(--color-border-secondary,GrayText);margin-top:1em}pre{white-space:pre-wrap;max-height:16em;overflow:auto}h2{font-size:1.1em}
</style><strong>Portifact</strong><main></main><p role="status"></p>
<script>
const messages = ${JSON.stringify(labels)};
const main = document.querySelector("main"),
  statusLine = document.querySelector("[role=status]");
let sequence = 0,
  origin,
  locale = navigator.language,
  hostLinks = false;
const waiting = new Map();
const t = (i) => (messages[locale.split("-")[0]] || messages.en)[i];
function send(data) {
  parent.postMessage({ jsonrpc: "2.0", ...data }, origin || "*");
}
function request(method, params) {
  return new Promise((ok, fail) => {
    const id = ++sequence;
    const timer = setTimeout(() => {
      waiting.delete(id);
      fail();
    }, 30000);
    waiting.set(id, { ok, fail, timer });
    send({ id, method, params });
  });
}
async function call(name, args) {
  const response = await request("tools/call", { name, arguments: args });
  if (response.isError || !response.structuredContent) throw Error();
  return response.structuredContent;
}
function add(root, tag, text) {
  const n = document.createElement(tag);
  n.textContent = text || "";
  root.append(n);
  return n;
}
function action(root, label, run) {
  const b = add(root, "button", t(label));
  b.onclick = async () => {
    statusLine.textContent = "";
    b.disabled = true;
    try {
      await run();
    } catch {
      statusLine.textContent = t(7);
    } finally {
      b.disabled = false;
    }
  };
}
function thread(root, id, item) {
  const block = add(root, "section");
  for (const msg of item.messages)
    if (msg.body) add(block, "p", (msg.author?.name || "") + " · " + msg.body);
  if (!item.current || item.state !== "open") return;
  const field = add(block, "textarea");
  field.setAttribute("aria-label", t(4));
  field.maxLength = 8192;
  let key, previous;
  action(block, 4, async () => {
    const body = field.value.trim();
    if (!body) {
      field.focus();
      return;
    }
    if (body !== previous) {
      key = crypto.randomUUID();
      previous = body;
    }
    const result = await call("reply_annotation", {
      artifactId: id,
      threadId: item.id,
      body,
      idempotencyKey: key,
    });
    add(block, "p", result.messages.at(-1)?.body);
    field.value = "";
    previous = undefined;
    statusLine.textContent = t(6);
  });
  action(block, 5, async () => {
    await call("resolve_annotation", { artifactId: id, threadId: item.id });
    block.replaceChildren();
    add(block, "p", t(6));
  });
}
function render(data) {
  main.replaceChildren();
  if (data.items) {
    if (!data.items.length) add(main, "p", t(8));
    for (const item of data.items) {
      const wrap = add(main, "article");
      summary(wrap, item.artifact);
      thread(wrap, item.artifact.id, item.thread);
    }
    return;
  }
  if (data.threads) {
    comments(main, data);
    return;
  }
  if (typeof data.content === "string") {
    add(main, "pre", data.content.slice(0, 4000));
    return;
  }
  summary(main, data);
}
function comments(root, page) {
  const open = page.threads.filter((x) => x.state === "open");
  if (!open.length && !page.hasMore) add(root, "p", t(8));
  for (const item of open) thread(root, page.artifactId, item);
  if (page.hasMore)
    action(root, 11, async () => {
      const next = await call("list_annotations", {
        artifactId: page.artifactId,
        cursor: page.cursor,
      });
      root.replaceChildren();
      comments(root, next);
    });
}
function summary(root, data) {
  const artifactId = data.artifactId || data.id;
  const detail = add(root, "div");
  function describe(a) {
    detail.replaceChildren();
    add(
      detail,
      "h2",
      (a.name || artifactId) + (data.versionNumber ? " · v" + data.versionNumber : ""),
    );
    if (a.accessMode) add(detail, "p", t(10) + " · " + a.accessMode);
    if (a.expiresAt)
      add(detail, "p", t(9) + " · " + new Date(a.expiresAt).toLocaleDateString(locale));
  }
  describe(data);
  if (data.url && new URL(data.url).protocol === "https:") {
    if (hostLinks)
      action(root, 0, async () => {
        const result = await request("ui/open-link", { url: data.url });
        if (result?.isError) throw Error();
      });
    else {
      const a = add(root, "a", t(0));
      a.href = data.url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
    }
    action(root, 1, async () => {
      await navigator.clipboard.writeText(data.url);
      statusLine.textContent = t(6);
    });
  }
  if (!data.accessMode)
    action(root, 11, async () => describe(await call("get_artifact", { artifactId })));
  const panel = document.createElement("div");
  action(root, 2, async () => {
    const r = await call("read_artifact", { artifactId });
    panel.replaceChildren();
    add(panel, "pre", r.content.slice(0, 4000));
  });
  action(root, 3, async () => {
    const r = await call("list_annotations", { artifactId });
    panel.replaceChildren();
    comments(panel, r);
  });
  root.append(panel);
}
addEventListener("message", (event) => {
  if (
    event.source !== parent ||
    !event.data ||
    event.data.jsonrpc !== "2.0" ||
    (origin && event.origin !== origin)
  )
    return;
  const m = event.data;
  if (m.method === "ui/notifications/tool-result" && m.params?.structuredContent) {
    render(m.params.structuredContent);
    return;
  }
  const q = waiting.get(m.id);
  if (!q || m.method) return;
  if (event.origin !== "null") origin = event.origin;
  clearTimeout(q.timer);
  waiting.delete(m.id);
  if (m.error) q.fail();
  else q.ok(m.result);
});
request("ui/initialize", {
  appInfo: { name: "Portifact", version: "1.0.0" },
  appCapabilities: {},
  protocolVersion: "2026-01-26",
})
  .then((r) => {
    hostLinks = Boolean(r?.hostCapabilities?.openLinks);
    locale = r?.hostContext?.locale || locale;
    document.documentElement.lang = locale;
    send({ method: "ui/notifications/initialized", params: {} });
    new ResizeObserver(() =>
      send({
        method: "ui/notifications/size-changed",
        params: { height: document.documentElement.offsetHeight },
      }),
    ).observe(document.body);
  })
  .catch(() => {
    statusLine.textContent = t(7);
  });
</script></html>`;
