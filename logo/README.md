# Imagine — brand logo assets

Ready-to-upload logo files. Source vectors are `.svg`; raster exports are `.png`.

## Which file to use where

| Use | File |
| --- | --- |
| **Gmail / Google profile picture** (circle-cropped) | `imagine-avatar-512.png` (or `-1024`) |
| **Chrome Web Store — store icon (128×128 required)** | `imagine-icon-128.png` |
| **Web Store dev profile / general app icon** | `imagine-icon-512.png` |
| **High-res / print / anything large** | `imagine-icon-1024.png` |
| **Editing / re-export at any size** | `imagine-icon.svg`, `imagine-avatar.svg` |

- **`imagine-icon*`** — the brand app icon: navy **rounded** square, transparent outside the corners. Use anywhere the rounded shape should show.
- **`imagine-avatar*`** — same logo on a **full-bleed** navy square (no transparent corners) so it fills circle crops cleanly. Use for profile pictures / avatars.

## Brand colors
- Navy background: `#182E44`
- Neon-teal brackets: `#2EE6D6`
- Light "i": `#F2F8FB`

## Regenerating the PNGs
Edit the `.svg`, then re-render (headless Chrome → `sips` downscale). The extension's
toolbar icons live separately in `extension/icons/` and share the same artwork.
