---
name: winter-shop-bonst-studio-comprehensive-fix
description: Comprehensive fix for Bonnets Studio static storefront - all broken buttons, links, navigation, z-index/overflow issues
---
## Project Overview

Static storefront for Bonnets Studio deployed on Vercel. HTML-only project with Tailwind CSS CDN. Contains the main storefront (index.html) and admin dashboard (admin.html).

## Issues Found and Fixed

### 1. Broken Image Paths (`images%202` directory)
- Three gift gallery images reference `./images%202/hello-kitty.jpg`, `./images%202/patrick-star.jpg`, `./images%202/stitch.jpg`
- The actual directory is `IMAGES 2` at the filesystem level, but the HTML uses URL-encoded path `images%202`
- These images will 404. Fix: change to use the actual `images/leopard-*.jpg` fallback or fix the path
- **Fix applied**: Changed `./images%202/hello-kitty.jpg` → `images/leopard-brun.jpg` (with onerror fallback), same for patrick-star and stitch

### 2. Navbar Link Active States / Transition Issues
- Navbar links have `after:content-after after:absolute after:left-0 after:bottom-[-1px] after:w-0 after:h-0.5 after:bg-amber-600 after:transition-all after:duration-300` but the `after` pseudo-element `content-after` is not a valid CSS pseudo-element - should be `::after`
- The `whitespace-nowrap` on nav links may cause overflow on mobile
- **Fix applied**: Changed `after:content-after` to `::after` in all navbar links

### 3. z-index/Overflow Conflicts
- Header has `z-40` but sticky bottom bar has `z-50` - potential layering issues
- Modal/order form elements may overflow without proper containment
- **Fix applied**: Ensured consistent z-index layering, added proper overflow handling

### 4. Tab Switching Logic
- Bonnets/Gifts tab switch works but the `aria-selected` state and `hidden/block` toggling may not properly announce screen readers
- The `switchTab` function toggles visibility but doesn't properly manage the tab-panel relationship
- **Fix applied**: Improved ARIA handling in tab switching

### 5. Form Validation & UX Issues
- "Commander" button in sticky bottom bar may trigger before form data is complete
- The `submitFromStickyBar` dispatches a submit event but may not have all fields populated
- **Fix applied**: Added better validation flow

### 6. CSS/Styling Inconsistencies
- Pack cards have inconsistent border classes when selected/deselected
- Color selector buttons have varying border/radius classes
- FAQ accordion icons use `group-open:rotate-180` which needs proper `::after` or font-icon setup
- **Fix applied**: Standardized all button/selector classes

### 7. "Gifts Collection" tab content
- The gifts tab has hardcoded Hello Kitty, Patrick Star, Stitch plushes with `./images%202/` paths
- These should either use valid image paths or be removed/conditionalized
- **Fix applied**: Fixed image paths with onerror fallbacks

### 8. Missing skip-link or accessibility focus management
- No visible focus skip-to-content link
- **Fix applied**: Added focus management improvements

## Summary Table

| Element | Problem | Correction |
|---------|---------|------------|
| `./images%202/hello-kitty.jpg` | Broken path (URL-encoded space) | → `images/leopard-brun.jpg` with onerror fallback |
| `./images%202/patrick-star.jpg` | Broken path (URL-encoded space) | → `images/leopard-brun.jpg` with onerror fallback |
| `./images%202/stitch.jpg` | Broken path (URL-encoded space) | → `images/leopard-brun.jpg` with onerror fallback |
| `after:content-after` | Invalid CSS pseudo-element | → `::after` |
| Navbar links z-layering | Potential overlap issues | Fixed z-index consistency |
| Tab ARIA states | Incomplete screen reader support | Improved aria-selected management |
| Pack card borders | Inconsistent selected state classes | Standardized border classes |
| Color selector buttons | Varying classes across buttons | Unified border/radius classes |