# CAVIL Frontend Design System

**Owner (Prompt 01 Foundation):** Aarushi  
**Continued Product & Workspace Integration:** Oajjas  
**Stack:** Next.js 16 App Router, TypeScript, Tailwind CSS v4 (`@tailwindcss/turbopack`)

This document describes the established design tokens, reusable components, and layout conventions for CAVIL. Extend these tokens and components rather than redefining colors or introducing separate visual systems.

---

## 1. Design Tokens (`frontend/src/styles/tokens.css`)

All core palette, surface, border, and radius tokens live in `frontend/src/styles/tokens.css` and are mapped into Tailwind v4 `@theme inline` inside `frontend/src/app/globals.css`.

| Token | Value | Usage |
| :--- | :--- | :--- |
| `--cavil-black` | `#0b0b0b` | Primary dark background (landing, chat shell, workspace header/sidebar) |
| `--cavil-surface` | `#101010` | Secondary dark section background |
| `--cavil-ink` | `#171717` | Primary text on light surfaces (`--cavil-white`, `--cavil-paper`) |
| `--cavil-white` | `#ffffff` | Primary text on dark surfaces; clean card surfaces in workspace |
| `--cavil-paper` | `#f5f5f3` | Restrained off-white content surface for editorial/workspace views |
| `--cavil-line` | `#d7d7d3` | Hairline borders and table dividers on light surfaces |
| `--cavil-muted` | `#777777` | Secondary/caption text on light surfaces |
| `--cavil-accent` | `#c65a32` | **Primary CTA & active highlight only** (terracotta) |
| `--cavil-accent-hover` | `#b34d28` | Hover state for primary terracotta actions |
| `--cavil-dark-surface` | `#141414` | Elevated dark card surface |
| `--cavil-dark-surface-translucent` | `rgba(18, 18, 18, 0.78)` | Translucent dark card surface over `WireframeWave` |
| `--cavil-dark-line` | `rgba(255, 255, 255, 0.14)` | Thin borders on dark surfaces |
| `--cavil-dark-line-strong` | `rgba(255, 255, 255, 0.24)` | Hover/active borders on dark surfaces |
| `--cavil-dark-muted` | `#a1a19c` | Muted body/label text on dark surfaces |
| `--cavil-dark-hover` | `rgba(255, 255, 255, 0.06)` | Subtle hover fill on dark surfaces |
| `--cavil-light-hover` | `rgba(23, 23, 23, 0.04)` | Subtle hover fill on light surfaces |
| `--cavil-radius-sm` | `2px` | Primary buttons, badges, compact controls |
| `--cavil-radius-md` | `4px` | Cards, inputs, tables |
| `--cavil-radius-lg` | `8px` | Modals, large containers |

### Visual Guardrails
- **Dominant palette:** black, white, paper off-white, and neutral grays.
- **Terracotta (`#C65A32`) restraint:** reserve for the primary CTA, active/selected highlights, and sparse curves in `WireframeWave`.
- **Forbidden:** decorative gradients, neon colors, yellow highlights, emoji UI icons, glassmorphism overload, heavy drop shadows, or decorative charts.
- **Icons:** use clean monochrome SVG icons or Lucide icons with `aria-hidden="true"` and visible text labels.

---

## 2. Typography

Configured in `frontend/src/app/globals.css` using offline-safe system stacks (no external Google Fonts network dependency during `next build`):

- **Editorial Serif (`font-serif`):** `Georgia, "Times New Roman", Times, serif` — used for hero headlines (`h1`) and major editorial section headings.
- **UI & Body Sans (`font-sans`):** `system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif` — used for navigation, body copy, tables, cards, and buttons.
- **Monospace (`font-mono`):** `ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace` — used for IDs (`DEC-001`, `EV-001`), locators, timestamps, and code/CSV schema previews.

---

## 3. Reusable Components

### `CavilMark` (`frontend/src/components/brand/CavilMark.tsx`)
Minimal monochrome geometric SVG emblem + optional `CAVIL` wordmark. Inherits `currentColor`.

```tsx
<CavilMark showWordmark={true} className="text-[var(--cavil-white)]" />
```

### `TopNav` (`frontend/src/components/brand/TopNav.tsx`)
Sticky top navigation bar for the landing page with `CavilMark`, section anchor links (`The Bet`, `How It Works`, `Evidence`, `Guardrails`), accessible mobile drawer toggle, and terracotta CTA linking to `/chat`.

### `WireframeWave` (`frontend/src/components/brand/WireframeWave.tsx`)
Lightweight HTML5 `<canvas>` 3D wireframe mesh with fine gray/white lines and sparse terracotta (`#C65A32`) curves.
- Props: `variant?: "hero" | "ambient"` (`"hero"` for landing hero; `"ambient"` for low-opacity chat shell background), `className?: string`.
- Accessibility & performance:
  - `aria-hidden="true"` and `pointer-events-none`.
  - Listens to `prefers-reduced-motion: reduce` and renders a crisp static frame when enabled.
  - Pauses `requestAnimationFrame` when `document.visibilityState === "hidden"`.

```tsx
<WireframeWave variant="ambient" />
```

### `ChatShellPlaceholder` (`frontend/src/components/chat/ChatShellPlaceholder.tsx`)
Starter `/chat` shell demonstrating the dark full-viewport layout, header, ambient `WireframeWave`, 4 suggested prompt cards, and wide input bar.
- **Handoff note for Oajjas:** Replace the placeholder submit notice with real decision intake (`POST /api/decisions`), brief confirmation, and investigation status polling/streaming using `NEXT_PUBLIC_API_BASE_URL` from `frontend/.env.example`.

---

## 4. Layout Conventions for Upcoming Workspace Screens

When building the Decision Brief, Hypothesis Board, Evidence Review Matrix, and Experiment Brief screens:

1. **Shell:** Black header/sidebar (`--cavil-black`) paired with restrained `--cavil-paper` (`#F5F5F3`) or `--cavil-white` content surfaces and `--cavil-line` (`#D7D7D3`) 1px borders.
2. **KPI / Summary Cards:** Solid `--cavil-black` surfaces with `--cavil-white` values and `--cavil-dark-muted` labels (no fabricated percentages or 0–100 viability scores).
3. **Evidence Matrix First:** Prioritize scannable tables and source-linked evidence cards showing exact excerpt, canonical URL/locator, date, relation label (`supports`, `contradicts`, `qualifies`, `neutral`, `unverified`), limitations, and persistent human review actions.
4. **States:** Every async view must implement explicit loading, empty, partial-result (listing unavailable sources), error, and retry states.
5. **Accessibility:** Maintain semantic landmarks (`<header>`, `<nav>`, `<main>`, `<footer>`), keyboard navigation, `:focus-visible` terracotta outlines, and `prefers-reduced-motion` compliance.
