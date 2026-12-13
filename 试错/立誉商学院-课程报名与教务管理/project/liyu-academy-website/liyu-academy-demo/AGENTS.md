# Prototype Instructions

Run the local server yourself and open the preview in the browser available to this environment. Do not give the user server-start instructions when you can run it.

Before making substantial visual changes, use the Product Design plugin's `get-context` skill when the visual source is unclear or no longer matches the current goal. When the user gives durable prototype-specific design feedback, preferences, or decisions, record them in `AGENTS.md`.

When implementing from a selected generated mock, treat that image as the source of truth for layout, component anatomy, density, spacing, color, typography, visible content, and hierarchy.

Build app UI in `src/`. Keep `.openai/hosting.json`, `worker/index.js`, `scripts/prepare-sites-build.mjs`, and `tests/sites-worker.test.mjs` intact so the same local prototype can be handed to Sites. Before a Sites handoff, run `npm run build` and `npm run test:sites`; the build must leave `dist/client/index.html`, `dist/server/index.js`, and `dist/.openai/hosting.json`.

## Prototype-specific design decisions

- Use a burnt-orange, charcoal, warm-white business palette that stays visually related to `https://liyu1688.cn/`.
- The product combines public course marketing, course enrollment, the signed-in learner center, and a lightweight desktop administration area.
- Every deliverable is a pure Web page. Public pages, enrollment, learner center, account pages, and administration all use website information architecture; do not use mini-program bottom tabs, phone-frame compositions, or mobile-app navigation patterns.
- The primary presentation viewport is desktop (1440px wide). Narrow screens may reflow responsively, but must remain recognizably web pages with top navigation and footer.
- Basic responsive adaptation for the public site, login, learner center, and personal center is part of the standard website scope. Desktop screenshots remain the primary visual-confirmation artifact; a separate mobile prototype, mobile-only information architecture, or mobile-specific visual system is additional design scope.
- The phase-one administration area is formally operated and accepted on desktop browsers at 1366px or wider. Full mobile course editing, file upload, and attendance operations are not included unless separately confirmed.
- All names, prices, dates, counts, attendance states, and progress values in this prototype are clearly labeled demonstration data.
- The management prototype must cover both content operations and academic administration. Besides learners and attendance, administrators need working UI for creating/editing courses, maintaining a reusable instructor display library, binding one main instructor to multiple courses, configuring homepage course display, and separately maintaining advisor-consulting, course-enrollment, and learner-service QR entry points.
- The instructor library stores public display content only: name, public title, specialty, biography, and portrait. It must not collect, verify, or display identity documents or credential-review states. Courses reference this reusable display record to avoid duplicate edits.
- Keep the customer journey and administrator journey explicit. Visitors browse courses, instructors, advisor consulting, and enrollment without an account; signed-in learners use a separate learner-service contact; administrators maintain the records and bindings that those pages read from the backend.
- Keep requirements-confirmation DOCX files as separate versions. The `docs/` directory must contain at most the latest version and the immediately previous version; each DOCX contains only its own current-version content rather than an accumulated multi-version history.
- Maintain a cross-platform single-file offline demo build in `portable/`. It must open directly from `file://` on Windows and macOS without Node.js, a local server, shell scripts, or deployment, while retaining the hash-routed public, learner, and administration pages.
- Treat every visible primary action as part of the static prototype: links must open a real hash-routed page, and non-navigation actions must open a complete dialog, form, QR panel, download notice, or saved-state response instead of doing nothing.
- Course enrollment must support a course-specific registration dialog whose QR content comes from the dedicated enrollment setting and may use a `{slug}` placeholder. The detailed enrollment form remains available as a secondary path from that dialog.
- Authentication must use the site's own login pages. API authorization failures return normal JSON responses and must never trigger a browser-native username/password dialog. Successful learner and administrator sessions should survive refreshes and browser restarts until explicit logout or expiry.
- The learner profile does not include an online notification center; remove the message-notification entry and route rather than simulating detailed notices.
- Administrators select and upload portraits and other managed images from local files. Do not expose image URL/path text fields or depend on third-party asset hosting.
- Keep course content and actual class offerings conceptually separate, but avoid duplicate card actions. The course management entry should provide a public preview and organize course details and class management in one clear workspace; homepage visibility and ordering stay in the dedicated display configuration page.
- Student administration must distinguish account status, follow-up status, enrollment status, and per-lesson attendance status. Filters and editable records must use the correct status type, and each student needs accessible profile details, internal notes, and an enrolled-course list.
