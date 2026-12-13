# 0031. Collaboration and discovery

All plans can use the new surfaces. Existing workspace, content, review and token permissions still apply. Migration 0101 adds regional listings and message origins plus global consent and inbox read markers. Migration 0102 adds the version number current at explicit resolution. Apply both to each database before serving the new code. The app Worker needs its ReviewRoom Durable Object migration and optional Workers AI binding. An absent model must leave ordinary search working.

## Review

The viewer uses short-lived WebSockets for refresh hints. It retrieves the actual threads with the existing authorization checks. At most 48 connections per artifact, four per authenticated reader and twelve visible names. Renew access after one minute. Only fellow workspace members can receive names and typing indicators, and participants can hide their identity. Keep anonymous counts for everyone else. A new publication can be followed voluntarily. Protect work in progress and keep the normal refresh path available.

The dashboard inbox at `/inbox` projects the last 50 visible thread updates and review requests in the selected space. Rows distinguish threads with a short reference and the page path. Message bodies stay out of the inbox. It stores one read-through timestamp per user and space, never a second copy of a message. Marking a page read cannot move the marker backwards or past server time. Owners may see earlier decisions. Opening the link selects its thread in the viewer after checking access again.

The server adapter stamps the channel of a new message. MCP identifies the transport, not a verified model or proof of authorship. Hidden bodies hide their channel too. Old records remain unattributed. Explicit resolution records the current publication number, separately from the thread's original version. Reopening clears that number. This is context for a reviewer, not proof that a proposed change was applied.

## Discovery

Use the dashboard to opt in to semantic ranking per personal space or workspace. Only the owner or workspace administrator may do so. In the default region, at most 40 recent readable entry points contribute bounded excerpts per query, including the source for related items. The quota is eight requests per minute per caller and 50 daily per space. Do not persist vectors. A restricted region must not fall back to inference elsewhere.

A public artifact is eligible for the gallery only after explicit listing. The listing belongs to one version and appears immediately. Creators can remove it and readers can report it through the abuse flow. Use the existing moderation controls to take content down. Public profiles group voluntary aliases within one owner and make no identity claim. Cap listings at 20 per space. Popularity counts directory opens, and featured ranks recent listings by opens. See the security guide for crawler and access rules.

## Sharing and onboarding

Generate QR images locally, including any link fragment. PNG and SVG files and clipboard images carry the link's authority. The public connection guide has a user-controlled one-minute tour. The site build copies the canonical Portifact skill into the public text endpoint. The MCP Apps resource is optional and renders untrusted content as text. Its buttons use host-mediated tool calls and the usual permissions.
