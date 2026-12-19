---
name: "ReviewIntel Design System"
description: "Crisp, high-signal SaaS analytics design system inspired by Linear and Stripe, built on deep navy, clean light surfaces, and teal/violet intelligence accents."
---

## Overview

ReviewIntel is an AI-powered restaurant review intelligence and customer experience analytics platform. The design system balances executive clarity with analytical depth, taking cues from Linear and Stripe dashboards. Deep navy anchors navigation and primary actions against crisp white and cool light-grey surfaces, while teal and violet highlight AI-synthesized insights, RAG evidence citations, and agentic workflows. Semantic green, red, and amber are reserved strictly for sentiment polarity and review quality states.

## Colors

The palette pairs a deep navy primary (`#0F1E36`) with clean neutral surfaces (`#FBF8FB` background, `#FFFFFF` cards) and dual intelligence accents: Teal (`#0D9488`) for verified metrics and positive momentum, and Violet (`#7C3AED`) for AI synthesis, RAG citations, and agent orchestration. Sentiment colors (positive green, negative red, neutral amber) are strictly semantic.

```yaml
colors:
  teal-accent: "#0D9488"
  teal-surface: "#CCFBF1"
  on-teal-surface: "#115E59"
  violet-accent: "#7C3AED"
  violet-surface: "#EDE9FE"
  on-violet-surface: "#5B21B6"
  positive: "#047857"
  on-positive: "#FFFFFF"
  positive-container: "#ECFDF5"
  on-positive-container: "#065F46"
  negative: "#B91C1C"
  on-negative: "#FFFFFF"
  negative-container: "#FEF2F2"
  on-negative-container: "#991B1B"
  neutral-sentiment: "#B45309"
  on-neutral-sentiment: "#FFFFFF"
  neutral-sentiment-container: "#FFFBEB"
  on-neutral-sentiment-container: "#92400E"
  light:
    primary: "#0F1E36"
    on-primary: "#FFFFFF"
    primary-container: "#223149"
    on-primary-container: "#D7E3FF"
    secondary: "#006A61"
    on-secondary: "#FFFFFF"
    secondary-container: "#86F2E4"
    on-secondary-container: "#005049"
    tertiary: "#5A00C6"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#EADDFF"
    on-tertiary-container: "#3F008E"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000A"
    background: "#F5F6FA"
    on-background: "#1B1B1D"
    surface: "#F5F6FA"
    surface-dim: "#DBD9DC"
    surface-bright: "#FFFFFF"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F8F9FC"
    surface-container: "#EFEDF0"
    surface-container-high: "#EAE7EA"
    surface-container-highest: "#E4E2E4"
    on-surface: "#1B1B1D"
    surface-variant: "#E1E2EA"
    on-surface-variant: "#44474D"
    outline: "#75777E"
    outline-variant: "#E2E5EE"
    inverse-surface: "#303032"
    inverse-on-surface: "#F2F0F2"
    inverse-primary: "#B8C7E6"
  dark:
    primary: "#B8C7E6"
    on-primary: "#0F1E36"
    primary-container: "#223149"
    on-primary-container: "#D7E3FF"
    secondary: "#6BD8CB"
    on-secondary: "#003732"
    secondary-container: "#005049"
    on-secondary-container: "#B3FFF3"
    tertiary: "#D2BBFF"
    on-tertiary: "#3F008E"
    tertiary-container: "#280060"
    on-tertiary-container: "#EADDFF"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    background: "#0B111E"
    on-background: "#E4E2E4"
    surface: "#0B111E"
    surface-dim: "#0B111E"
    surface-bright: "#1E293B"
    surface-container-lowest: "#080D17"
    surface-container-low: "#11192B"
    surface-container: "#162036"
    surface-container-high: "#1E2A44"
    surface-container-highest: "#273554"
    on-surface: "#E4E2E4"
    surface-variant: "#44474D"
    on-surface-variant: "#C5C6CE"
    outline: "#8F9098"
    outline-variant: "#273554"
    inverse-surface: "#E4E2E4"
    inverse-on-surface: "#303032"
    inverse-primary: "#515F7A"
```

## Typography

**Red Hat Display** brings geometric precision to KPI figures and page titles, **Commissioner** provides high-legibility humanist sans-serif clarity for review text and dense tables, and **Reddit Mono** handles review IDs, timestamps, and agent pipeline traces. All numeric metrics, ratings, and percentages use `tabular-nums`.

```yaml
typography:
  display-lg:
    fontFamily: "Red Hat Display"
    fontSize: 36px
    fontWeight: 700
    lineHeight: 44px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Red Hat Display"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 36px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Red Hat Display"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 32px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Red Hat Display"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.1px
  title-lg:
    fontFamily: "Red Hat Display"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  title-md:
    fontFamily: "Commissioner"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Commissioner"
    fontSize: 15px
    fontWeight: 400
    lineHeight: 22px
    letterSpacing: 0px
  body-md:
    fontFamily: "Commissioner"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Commissioner"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0.1px
  label-lg:
    fontFamily: "Commissioner"
    fontSize: 13px
    fontWeight: 600
    lineHeight: 18px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Commissioner"
    fontSize: 11px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.3px
  mono-sm:
    fontFamily: "Reddit Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

Desktop dashboards use a persistent `256px` left sidebar paired with a fluid main content area (`max-w-[1440px]`) and a 12-column responsive grid. A strict `4px` / `8px` spacing scale governs all padding and grid gutters. On tablet and mobile viewports, the sidebar collapses into a slide-over drawer and multi-column grids stack cleanly into single columns.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 32px
  page-margin: 24px
```

## Elevation & Depth

Hierarchy relies on **tonal layering and hairline borders** (`1px solid` using `outline-variant`) rather than heavy drop shadows, matching Linear and Stripe conventions. Cards sit on `surface-container-lowest` (`#FFFFFF`) over the `background` (`#F5F6FA`) canvas with a subtle `shadow-sm` only on floating popovers and modals.

## Shapes

Cards and containers use a crisp `12px` (`md`) radius, inputs and buttons use `8px` (`DEFAULT`), and sentiment/status pills use `full` (`9999px`) pill radii.

```yaml
rounded:
  sm: 4px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  xl: 20px
  full: 9999px
```

## Motion & Micro-interaction

Transitions are crisp and functional: hover states and tab switches settle in `120ms`, while drawers and modals decelerate smoothly in `200ms`. Nothing loops decoratively.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone of voice:** Direct, analytical, and evidence-first. Never speculate or present assumptions as confirmed causes.
- **Capitalisation:** Sentence case for headings, labels, and navigation items; Title Case only for proper nouns and restaurant names.
- **Terminology:** Use "Review", "Aspect", "Sentiment", "Evidence", and "Recommendation" consistently.
- **Button labels:** Verb + object (`Ask ReviewIntel`, `Flag for Review`, `Export Report`, `Compare Restaurants`).
- **Numbers:** Ratings to 1 decimal place (`4.3`), percentages as whole numbers or 1 decimal (`74%`), counts with commas (`1,284`).

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Table** → `@components/table.html` — `table-standard`, `table-interactive`, `table-selectable`
