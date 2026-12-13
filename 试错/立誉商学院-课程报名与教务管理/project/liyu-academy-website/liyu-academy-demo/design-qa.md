# Design QA

## Comparison target

- Source visual truth: `C:/Users/fo9c/Documents/ChatGPT/立誉-学院软件/reference/liyu-main-home.png`
- Implementation screenshot: `C:/Users/fo9c/Documents/ChatGPT/立誉-学院软件/liyu-academy-demo/screenshots/home-desktop.png`
- Supporting implementation evidence: `qa/02-course-functional-comparison.png`, `qa/03-learning-progress-comparison.png`, `qa/04-admin-extension.png`
- State: public homepage, course conversion path, signed-in learner portal, and administration pages with demonstration data.
- Requested CSS viewport: 1440 × 1000, devicePixelRatio 1.
- Source pixels: 1265 × 712. Implementation pixels: 1265 × 712. Both were captured in the same in-app browser session and normalized into equal-size cards in `qa/01-brand-comparison.png`.

## Full-view comparison evidence

`qa/01-brand-comparison.png` places the current client main-site homepage and the academy homepage side by side. The academy deliberately carries over the orange, dark charcoal, large white headline and high-contrast hero treatment, while replacing the consumer-advertising mascot with a relevant offline-training photograph. The implementation is a brand extension, not a pixel clone.

The remaining QA boards show that every proposed flow is presented as a desktop website: top navigation for public and learner pages, two- or three-column content grids, a dual-column course detail page, a desktop login page, a learner portal, and a left-sidebar administration area.

## Focused-region comparison

No additional crop was required. The original 1265 × 712 captures keep the navigation, hero typography, call-to-action treatment and course/portal card anatomy readable. The equal-size boards were used only for comparison and document layout.

## Required fidelity surfaces

- Fonts and typography: Microsoft YaHei/HarmonyOS-style Chinese sans-serif fallbacks, strong display weights and smaller operational labels remain readable. No clipping or broken wrapping was found in desktop captures.
- Spacing and layout rhythm: public pages use a consistent 1180px content system, wide hero sections and 24px card gaps. Learner pages preserve clear whitespace; administration pages use denser 16px panel gaps appropriate to operations.
- Colors and visual tokens: burnt orange, charcoal, warm white, green success and amber warning tokens are consistent across the whole site and visually related to the client main site.
- Image quality: real raster training, ecommerce and consulting images are used in all major visual slots. No CSS drawings, emoji assets or inline-SVG illustration substitutes appear.
- Copy and content: all product-specific copy describes offline training, class dates, attendance, make-up sessions, enrollment and consulting. Every screen is clearly marked as demonstration data.
- Icons and controls: one Phosphor icon family is used consistently. Active navigation, filters, detail tabs, participant selection and save success states are visible.
- Accessibility: semantic links, buttons, labels and image alt text are present; focus outlines are defined; checked and active states are not communicated by color alone.

## Findings and comparison history

### Iteration 1

- [P1] The earlier presentation resembled a mini-program because learner screenshots were captured at phone size and the narrow layout used a fixed bottom five-tab navigation.
  - Fix: removed the `MobileNav` component and all `.mobile-nav` styles, removed the bottom body reserve, restored the website footer on narrow screens, and kept the top website navigation visible with horizontal reflow.
  - Post-fix evidence: `qa/02-course-functional-comparison.png` and `qa/03-learning-progress-comparison.png` contain desktop website captures only.
- [P2] Course-detail actions were fixed above the bottom tab bar on narrow screens, reinforcing an app-like visual pattern.
  - Fix: returned the detail action area to normal document flow at narrow widths.
- [P2] The learner header continued to show a generic login button after entering signed-in pages.
  - Fix: signed-in routes now show `王珺 · 个人中心`, and active top-level navigation receives a visible orange state.

### Final comparison

- P0: none.
- P1: none.
- P2: none.
- P3: the academy homepage is intentionally calmer and more photographic than the client main site's highly promotional mascot hero. This is acceptable for a business-training sub-brand.

## Interaction and browser checks

- Course city filter: selecting `义乌` produced 2 matching course cards.
- Course detail tabs: `课程安排` displayed 4 schedule rows.
- Enrollment: the participant selector opens as a centered website dialog with two demo employees and an add-employee action.
- Login: `登录学习中心` navigated to `#/student`.
- Learner state filter: `进行中` displayed one matching course card.
- Attendance: `保存并更新进度` displayed the success message and recalculation state.
- Console: zero error logs in the checked flows.
- Responsive resilience: at 1024 × 800 and 720 × 900, document `scrollWidth` matched `clientWidth`, the top navigation remained visible and `.mobile-nav` count remained zero.

## Implementation checklist

- [x] Pure Web navigation across public, learner and account pages.
- [x] Desktop course discovery, detail and enrollment flow.
- [x] Desktop learner portal, progress, profile and order pages.
- [x] Desktop administration for courses, students, attendance and progress.
- [x] Updated screenshots, document boards and project proposal.

final result: passed
