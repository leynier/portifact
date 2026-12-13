# Accessibility

Portifact targets **WCAG 2.2 level AA** on every surface we build: the dashboard, the viewer with the Portifact bar, the annotation flow, the Markdown and TXT viewers, the CLI and the documentation. Accessibility is a requirement for a feature to be done, not a later pass. We cannot make sites uploaded by users accessible, but nothing we inject or wrap around them may make them less accessible.

## Foundations

- **Semantic HTML first.** Use native elements (`button`, `a`, `label`, `table`, headings, landmarks) before ARIA. Add ARIA only when no native element fits, and never contradict native semantics.
- **Design system.** Accessible behavior lives in `packages/ui` components, built on Radix UI primitives, so screens inherit it. See [design.md](design.md). Do not rebuild a component in an app to change its behavior.
- **Contrast.** Semantic color tokens meet 4.5:1 for text and 3:1 for large text, icons, focus indicators and control borders, in both light and dark themes. A token change that breaks contrast fails the check.
- **Theme.** People can choose System, Light or Dark (`ThemeSwitcher`, a native radio group with a legend; "Theming" in [design.md](design.md)). System is the default, so the operating system's preference is respected until someone picks otherwise, and both themes are held to the same contrast.
- **Owner branding.** On a branded viewer bar the brand chip's text is black or white, whichever contrasts more with the owner's accent (at least 4.58:1 for any color), the logo is decorative (`alt=""`) beside the name, which names the link with "(opens in a new tab)", and the hosting notice keeps the report link reachable at every width. The Branding page's color control is a text box with a visible label (`#rrggbb`), so the keyboard and screen readers never depend on the browser's color picker beside it.
- **Color is never the only signal.** Status, errors, access mode and annotation state also use text or an icon. The palette is monochromatic (see [design.md](design.md)), so this is required by construction: states differ by icon, label, weight and border, never by tone alone.
- **Motion.** Respect `prefers-reduced-motion`; no essential information is conveyed only through animation.
- **Language.** Every page sets `lang` and `dir` on `html` for the language it shows (prerendered on the static pages, set before the first render in the dashboard and by the auth pages' script). Text in another language is marked with its own `lang`: language names in the switchers, the English legal text inside a localized legal page, the suggestion notes. Longer translations reflow instead of scrolling sideways: buttons wrap their label when it does not fit, and the e2e suite checks 320 px in the longest languages. The language switchers are native controls: links (a `details` disclosure in the top bar that Escape closes, a row in the footer) on the static and auth pages, and the design system's select in the dashboard.
- **Zoom and reflow.** Content works at 200% zoom and at 320 CSS pixels wide without horizontal scrolling, except data tables, which scroll inside their own region.

## Keyboard and focus

- Everything that works with a pointer works with a keyboard, in a logical order.
- Focus is always visible, using the focus token, and never hidden behind sticky headers; sections reached from a sticky guide keep a scroll margin that clears it.
- Dialogs and menus trap focus while open, close with Escape and return focus to the control that opened them.
- Selects follow the WAI-ARIA select-only combobox pattern: focus stays on the trigger, the active option is announced through `aria-activedescendant`, and the keys of a native select work (arrows, Home, End, Page keys, typeahead, Enter, Space, Escape, Tab).
- The space menu is a disclosure navigation: a button with `aria-expanded` whose visible text (the word "Space", the space and the role) is its name, opening a list of links where the current space has `aria-current`, a check and weight; Escape closes it and returns focus to the button. Controls a role cannot use are left out or disabled with the reason in text next to them, never shown and then refused.
- In-page section guides ("On this page") are a labelled `navigation` before the content: following a link moves focus to the section and marks the link `aria-current`, the scroll respects reduced motion, and on narrow screens the guide is a native disclosure that closes after a choice.
- A card or row that takes a press anywhere uses one real link or label stretched over it, never nested interactive elements, and keeps its own controls above it.
- Pages provide a skip link to the main content.
- Shortcuts never override browser or assistive technology keys and can be discovered from the UI.

## Forms and feedback

- Every control has a visible label. Placeholders are not labels.
- Errors appear next to the field and are linked with `aria-describedby`. On submit, a form with several fields in error summarizes them at the top and moves focus to the summary; a form with one validated field moves focus to that field instead, whose linked error is read with it (the `Form` of `@portifact/ui/forms` does this).
- Long operations (uploads, restores, exports) announce progress and completion through a polite live region and never rely on a spinner alone.
- Toasts are announced, stay long enough to read, and any action they offer is also available elsewhere. The same message posted again is announced again (a new node in the live region), and its icon says whether it is a result, progress or a failure, never by color.
- A notice that stays on screen across pages (the grace notice) is announced once per change of what it says: its visible box has no live role (`Callout` with `live={false}`), and a polite live region holds its words only for a moment and is then emptied, so reading the page hears them once. The tab remembers what it announced (session storage), so moving between pages, reloading or coming back to the space does not announce them again, and pages that show the same thing themselves (the Plan page, the download page) get no live region for it.
- Time limits, such as OTP expiry, are stated in text, and the user can request a new code.

## Annotations

Annotation must be fully possible without a mouse:

- Text selected with the keyboard (Shift plus arrow keys) can be annotated through a visible "Comment" control. In the viewer it appears next to the selection, a polite announcement says so, and it is the next stop in the tab order after the artifact frame; its composer takes focus, saves with Enter (Shift+Enter adds a line; on touch screens, whose keyboards have no Shift, Enter adds a line and Save posts), cancels with Escape and returns focus to the frame, keeping the text for the same selection.
- In `site` artifacts, a keyboard mode lets the user move through selectable elements and choose one; the highlighted target is announced.
- A region of a picked image ([decision 0028](decisions/0028-image-regions.md)) is marked without a pointer: the region layer takes focus, its instructions are its description, arrow keys move the rectangle and Shift with arrows resizes it, the rectangle is announced politely in percentages after each change, Enter opens the composer and Escape returns focus to the frame; "Comment on this region" and Cancel are also buttons. The drawn rectangle has a solid edge in the text color with a ring in the canvas color, so it stays visible over light and dark pictures.
- Highlights in the artifact are not focusable and add nothing to its tab order: each thread's "Show in the artifact" button in the sidebar scrolls the page to its text, and pointing at or focusing a thread outlines its text in the page. Clicking highlighted text selects every thread there, announced politely, without moving focus out of the artifact.
- The sidebar's compact controls (show, resolve or reopen, the thread and message menus) are icon buttons whose accessible name is also their tooltip, shown on hover and keyboard focus and dismissed with Escape. Menus follow the ARIA menu button pattern: arrow keys, Home and End move, Escape closes and returns focus to the button. A message's menu button is shown on hover and focus where there is a pointer, and always on touch screens.
- The threads panel is a landmark region, navigable with headings and lists, and new replies are announced politely.
- When an anchor cannot be placed, the thread says so in text ("Without location"), not only by changing a highlight.
- Comment attachments (decision 0029): "Attach a file" is the design system's `FilePicker` (a real file input, reachable and operable by keyboard), "Attach a screenshot" first shows a warning (check what the capture shows; it stays in the browser until you post) in a labelled group whose Continue button takes focus and opens the browser's own capture prompt, with Cancel beside it, each file to attach is a list item with its name, size and state in text ("Uploaded when you post", then uploading, uploaded or failed) and a named remove button, a file added is announced politely, and a refusal (too large, too many, an upload that failed at Post, capture cancelled) is an alert. Images on messages have the file's name as their text alternative, and every file has a named download button, so nothing depends on seeing the image.

## Viewers

- The Markdown viewer outputs semantic HTML: real headings, lists, tables with header cells, code blocks and links with meaningful text. Images keep the author's alt text; missing alt text is flagged to the creator in the dashboard.
- Highlighted code is never conveyed by tone alone: token kinds differ by weight and italics too, and the muted grey keeps 4.5:1 on code blocks in both schemes. A drawn Mermaid diagram is an image whose text alternative is the diagram's own `accTitle` and `accDescr`, or "Diagram"; its source stays one keyboard press away behind the "Diagram source" button (`aria-expanded`), and readers without scripts get the source itself.
- The TXT viewer keeps line numbers out of the text read by screen readers and the copy buffer.
- The viewer gives the artifact iframe an accessible title and does not trap focus inside it. Its bar is the page's `banner` with the artifact's name as the only `h1` (plain text after the mark), a skip link jumps to the artifact region, the comments sidebar is a labelled `complementary` landmark, and its toggle is a toggle button (`aria-pressed`, with `aria-controls` while the sidebar is open) whose name includes the count of open threads. Below the `lg` breakpoint the sidebar covers the artifact: opening it from the toggle moves focus into it, and its "Close comments" button returns focus to the toggle. Selecting text in the artifact never moves focus out of it.
- The bridge injected into sites adds no focusable elements, landmarks or announcements unless review mode is active, and it never changes the site's own semantics.

## CLI

- Output does not depend on color: every colored state also has a word or symbol.
- Respect `NO_COLOR` and non-TTY output; disable spinners and animation when stdout is not a terminal.
- Interactive prompts have non-interactive flags, so the CLI works with screen readers and in scripts.
- `--json` output is stable for tools that present the results differently.

## Testing

Accessibility is tested like any other behavior. See [testing.md](testing.md).

- Component tests query by role and accessible name, which also verifies the accessible name exists.
- `vitest-axe` runs on every component story and state in `packages/ui`.
- axe-core runs in real browsers in the end-to-end tests (`e2e/src/axe.ts`), in both themes, so contrast is checked too: `e2e/tests/design.spec.ts` covers the dashboard's main screens (list, artifact page, publish, history, account and the empty list), `e2e/tests/dashboard-layout.spec.ts` the phone layout at 375 px, and the sign-in specs cover the auth pages. Any violation fails the build. Accessible names of controls start with their visible label (WCAG 2.5.3), which this check enforces.
- End-to-end tests include keyboard-only paths: sign in, publish, change access, annotate text, annotate an element, reply and restore.
- Automated tools find only part of the problems. Before release, run a manual check with the keyboard alone, with VoiceOver or NVDA, at 200% zoom and with reduced motion.
