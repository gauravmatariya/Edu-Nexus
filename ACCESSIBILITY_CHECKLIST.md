# EduNexus — WCAG 2.1 AA Accessibility Checklist

**Version:** Phase 11  
**Standard:** WCAG 2.1 Level AA  
**Status Legend:** ✅ Verified | ⚠️ Needs Fix | ❌ Failed | 🔲 Not Tested

---

## 1. Keyboard Navigation

| # | Test | Status | Notes |
|---|---|---|---|
| 1.1 | All interactive elements reachable via Tab | 🔲 | Verify sidebar, modals, dropdowns |
| 1.2 | Tab order follows visual reading order | 🔲 | Left-to-right, top-to-bottom |
| 1.3 | No keyboard traps (except modal dialogs) | 🔲 | Esc should close all modals |
| 1.4 | Modal dialogs trap focus correctly | 🔲 | Tab cycles within modal only |
| 1.5 | Focus returns to trigger element after modal close | 🔲 | |
| 1.6 | All buttons/links activatable with Enter/Space | 🔲 | |
| 1.7 | Dropdown menus navigable with arrow keys | 🔲 | |
| 1.8 | Skip-to-content link present and functional | 🔲 | First focusable element |
| 1.9 | Data tables navigable with keyboard | 🔲 | Use arrow keys in table cells |

---

## 2. Screen Reader Compatibility

| # | Test | Status | Notes |
|---|---|---|---|
| 2.1 | Page has unique, descriptive `<title>` per route | 🔲 | |
| 2.2 | Single `<h1>` per page, logical heading hierarchy | 🔲 | |
| 2.3 | All form inputs have associated `<label>` | 🔲 | Or aria-label/aria-labelledby |
| 2.4 | Error messages linked to inputs with aria-describedby | 🔲 | |
| 2.5 | Dynamic content changes announced via aria-live | 🔲 | Notifications, status updates |
| 2.6 | Icons without visible text have aria-label | 🔲 | Sidebar icons, action buttons |
| 2.7 | Tables have `<caption>` or aria-label | 🔲 | |
| 2.8 | Table headers use `<th scope="col/row">` | 🔲 | |
| 2.9 | Dialogs have role="dialog" + aria-labelledby | 🔲 | |
| 2.10 | Navigation has aria-label distinguishing nav regions | 🔲 | Main, secondary, breadcrumb |
| 2.11 | Loading states announced (aria-busy or live region) | 🔲 | |
| 2.12 | Success/error notifications announced | 🔲 | Toast messages |

---

## 3. Color and Contrast

| # | Test | Status | Notes |
|---|---|---|---|
| 3.1 | Normal text (< 18pt): ≥ 4.5:1 contrast ratio | 🔲 | Use WebAIM Contrast Checker |
| 3.2 | Large text (≥ 18pt / 14pt bold): ≥ 3:1 ratio | 🔲 | |
| 3.3 | UI components and focus indicators: ≥ 3:1 ratio | 🔲 | |
| 3.4 | Information not conveyed by color alone | 🔲 | Error states, status badges |
| 3.5 | Focus indicator clearly visible | 🔲 | Outline or visible ring |
| 3.6 | Dark mode maintains contrast requirements | 🔲 | |

---

## 4. Images and Media

| # | Test | Status | Notes |
|---|---|---|---|
| 4.1 | All `<img>` have descriptive `alt` attribute | 🔲 | |
| 4.2 | Decorative images have `alt=""` | 🔲 | |
| 4.3 | SVG icons have `aria-hidden="true"` when decorative | 🔲 | |
| 4.4 | Graphs/charts have text alternative | 🔲 | Description or data table |
| 4.5 | PDFs embedded in modals are accessible | 🔲 | |

---

## 5. Forms

| # | Test | Status | Notes |
|---|---|---|---|
| 5.1 | Required fields clearly identified | 🔲 | Not only by color |
| 5.2 | Error messages describe the problem and solution | 🔲 | Not just "Invalid input" |
| 5.3 | Form validation errors announced to screen readers | 🔲 | aria-live or focus on error |
| 5.4 | Autocomplete attributes on standard fields | 🔲 | username, email, name |
| 5.5 | File upload inputs have visible label | 🔲 | |
| 5.6 | Select/dropdown accessible by keyboard | 🔲 | |
| 5.7 | Checkbox and radio groups have `<fieldset>/<legend>` | 🔲 | |
| 5.8 | Date picker inputs keyboard-accessible | 🔲 | |

---

## 6. Responsive Layout

| # | Test | Status | Notes |
|---|---|---|---|
| 6.1 | Content visible at 320px width (no horizontal scroll) | 🔲 | |
| 6.2 | Text resizes to 200% without loss of content | 🔲 | |
| 6.3 | Touch targets ≥ 44×44px on mobile | 🔲 | |
| 6.4 | Sidebar collapses correctly on small screens | 🔲 | |
| 6.5 | Tables scroll horizontally on small screens | 🔲 | |
| 6.6 | Modals fit within viewport on mobile | 🔲 | |

---

## 7. Motion and Animation

| # | Test | Status | Notes |
|---|---|---|---|
| 7.1 | All animations respect `prefers-reduced-motion` | 🔲 | Check CSS and JS animations |
| 7.2 | No auto-playing animations that can't be paused | 🔲 | |
| 7.3 | No content that flashes > 3 times per second | 🔲 | |
| 7.4 | Page transitions don't cause motion sickness | 🔲 | Slide transitions should be subtle |

---

## 8. How to Run Automated Checks

### Axe DevTools (Browser Extension)
1. Install [axe DevTools](https://www.deque.com/axe/devtools/) in Chrome/Firefox
2. Navigate to each EduNexus page
3. Open DevTools → axe tab → Scan
4. All violations must be resolved before release

### jest-axe (Automated)
```bash
cd frontend
npm install --save-dev jest-axe
CI=true npm test -- --watchAll=false src/tests/accessibility/
```

### Manual Screen Reader Test
1. Enable NVDA (Windows) or VoiceOver (Mac)
2. Navigate entire login → dashboard → module fill → submit workflow
3. Verify all actions are announced correctly
4. Verify no orphaned focus or invisible-to-SR elements

---

## 9. Release Criteria

**Do not release if any of the following are open:**
- Any `critical` or `serious` axe violation
- Any keyboard trap outside of modal dialogs
- Any form input without associated label
- Color contrast failures on primary content
- Missing `alt` text on informational images
- Page lacks unique `<h1>`

**Minor issues (can ship, must fix in next sprint):**
- Redundant alt text
- Missing decorative `aria-hidden`
- Suboptimal focus order (not broken, just non-ideal)
