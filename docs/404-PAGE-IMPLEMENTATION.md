# energyOS 3D 404 Page Implementation

## Overview

A custom animated 3D 404 page for energyOS featuring:
- **3D Perspective Room** with rotating cuboid walls
- **Animated "OPS!" Text** with 3D text-shadow extrusion
- **404 Digits** with individual 3D transforms and hover effects
- **Interactive Hole & Ladder** with glow effects
- **Pointer Parallax** (desktop only) for depth perception
- **Seasonal Decorations** (Christmas snow, etc.)
- **Smooth Entrance Animations** with staggered timing
- **Full Accessibility** with reduced-motion support
- **Responsive Design** for all screen sizes

## Files

### Components
- **`src/components/not-found-scene.tsx`** (Client component)
  - Main 404 scene with all animations
  - Parallax tracking on desktop
  - Seasonal integration
  - Props: `message?: string` (custom subtitle)

- **`src/components/not-found-scene.module.css`**
  - All styling and animations
  - CSS variables for energyOS theme colors
  - Responsive breakpoints
  - Reduced-motion support

### Pages
- **`src/app/not-found.tsx`**
  - Next.js global 404 handler
  - Metadata with `robots: noindex`
  - HTTP 404 status code

## Usage

### Global 404 (Any Unknown Route)
Automatically handled by Next.js when a route doesn't exist:
```
GET /qualquer-coisa → 404 status + NotFoundScene
```

### Custom 404 in Dynamic Routes
Use `notFound()` from Next.js in dynamic route handlers:
```tsx
import { notFound } from "next/navigation";

export default function UserProfile({ params }: { params: { id: string } }) {
  const user = await fetchUser(params.id);
  if (!user) notFound(); // Renders the 404 page
  return <div>{user.name}</div>;
}
```

### Custom Message
Pass a custom subtitle via the `message` prop:
```tsx
<NotFoundScene message="Usuário não encontrado" />
```

## Features

### 1. 3D Perspective & Parallax
- **Desktop**: Mouse movement tilts the cuboid room
- **Touch**: Parallax disabled to prevent accidental tilts
- **Reduced Motion**: Static scene, no parallax

### 2. Entrance Animations
- Staggered timing (0.2s → 0.7s)
- Smooth easing: `[0.16, 1, 0.3, 1]` (energyOS standard)
- Reduced motion: Instant appearance

### 3. Idle Motion
- Floating particles rising from the hole (⚡)
- Gentle hole glow pulse (3s cycle)
- Disabled under `prefers-reduced-motion`

### 4. Hover Effects
- **Digits**: Lift up, slight rotation
- **Hole**: Brightness increase
- **Button**: Press-down animation with shadow collapse

### 5. Seasonal Integration
- **Christmas**: Falling snowflakes (12 particles)
- Uses `useSeason()` hook from `SeasonProvider`
- Respects `themesEnabled` flag

### 6. Accessibility
- Semantic HTML: `<h1>` for "OPS!", `<Link>` for button
- ARIA labels on interactive elements
- Keyboard navigation: Tab to button, Enter/Space to activate
- Focus-visible ring on button
- Screen reader friendly

### 7. Responsive Design
- **Desktop**: Full 3D effects, parallax, hover states
- **Tablet**: Scaled down, touch-friendly
- **Mobile**: Compact layout, no parallax, larger touch targets
- **Landscape**: Optimized for narrow viewports

## Design Tokens

Uses energyOS CSS variables:
- `--bg-primary`: Deep navy background
- `--accent`: Cyan (#71d4ff) for glow effects
- `--text`: Light text color
- `--border`: Subtle borders

Custom palette for 404:
- Primary blue: `#528cff` (button)
- Deep blue: `#336de2` (cuboid)
- Light blue: `#4d85f6` (accents)

## Performance

### Optimizations
- `will-change: transform` on animated elements
- `transform-style: preserve-3d` for 3D context
- `pointer-events: none` on decorative elements
- Minimal repaints: only transform/opacity animated
- Particle count capped at 3 (idle) + 12 (snow)

### Browser Support
- Chrome/Edge: Full support
- Firefox: Full support
- Safari: Full support (with `-webkit-` prefixes)
- Mobile browsers: Touch-optimized, no parallax

## Metadata

```tsx
{
  title: "Página não encontrada · energyOS",
  description: "A página que você procura não existe.",
  robots: {
    index: false,  // Prevent indexing
    follow: false,
  },
}
```

HTTP Status: **404 Not Found** (automatic via Next.js)

## Testing Checklist

### Visual
- [ ] Desktop: 3D room rotates with mouse movement
- [ ] Desktop: Digits lift on hover
- [ ] Desktop: Button presses down on hover
- [ ] Mobile: No parallax, touch-friendly layout
- [ ] Landscape: Fits without horizontal scroll
- [ ] Portrait: Readable on small phones

### Animations
- [ ] Entrance sequence plays smoothly (0.2s → 0.7s)
- [ ] Particles float up from hole continuously
- [ ] Hole glow pulses gently
- [ ] Button animation completes in ~150ms

### Accessibility
- [ ] Tab navigation reaches button
- [ ] Enter/Space activates button
- [ ] Focus ring visible on button
- [ ] Reduced motion: No animations, static scene
- [ ] Screen reader announces "OPS!" and button text

### Seasonal
- [ ] Christmas: Snowflakes fall (if season active)
- [ ] Other seasons: No snow
- [ ] Seasonal toggle works without page reload

### Routing
- [ ] `/unknown-route` → 404 page with HTTP 404
- [ ] `/dashboard` button → Redirects to dashboard
- [ ] Custom message prop works
- [ ] Metadata title appears in browser tab

## Customization

### Change Button Text
Edit `src/components/not-found-scene.tsx`:
```tsx
<Link href="/dashboard" className={styles.button}>
  <motion.span>VOLTAR AO PAINEL</motion.span>
</Link>
```

### Change Colors
Edit `src/components/not-found-scene.module.css`:
```css
.side:nth-child(1) {
  background: radial-gradient(
    circle at 100% 0%,
    rgba(YOUR_COLOR, 0.4),
    transparent 45vmin
  );
}
```

### Adjust Animation Timing
Edit `not-found-scene.tsx`:
```tsx
animate={{ opacity: 1, y: 0 }}
transition={{ duration: 0.6, delay: 0.2, ease: [0.16, 1, 0.3, 1] }}
```

### Add More Particles
Edit `not-found-scene.tsx`:
```tsx
{Array.from({ length: 5 }).map((_, i) => (
  // Increase from 3 to 5
))}
```

## Known Limitations

1. **3D Transforms**: Not supported in IE11 (graceful degradation)
2. **Parallax**: Disabled on touch devices to prevent accidental tilts
3. **Seasonal Snow**: Only on Christmas season (configurable)
4. **Performance**: Heavy on older devices (consider reducing particle count)

## Future Enhancements

- [ ] Add confetti burst on button click
- [ ] Implement device orientation parallax on mobile (if permission granted)
- [ ] Add sound effects (optional, muted by default)
- [ ] Animate the ladder swaying
- [ ] Add more seasonal variants (Halloween, Easter, etc.)
- [ ] Implement WebGL version for ultra-high-end devices

## References

- **CodePen Original**: 3D 404 room with ladder and digits
- **energyOS Design Tokens**: `src/lib/design-tokens.ts`
- **Seasonal System**: `src/components/seasonal/season-provider.tsx`
- **Framer Motion**: Animation library used throughout
