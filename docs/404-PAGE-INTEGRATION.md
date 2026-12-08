# 404 Page Integration Guide

## What Was Added

### New Files
1. **`src/components/not-found-scene.tsx`** - Main 404 component with animations
2. **`src/components/not-found-scene.module.css`** - Styling and animations
3. **`src/app/not-found.tsx`** - Next.js global 404 handler
4. **`docs/404-PAGE-IMPLEMENTATION.md`** - Full documentation

### How It Works

#### Global 404 Handler
Next.js automatically renders `src/app/not-found.tsx` for any unknown route:
```
GET /any-unknown-route → HTTP 404 + NotFoundScene component
```

#### Custom 404 in Dynamic Routes
Use `notFound()` from Next.js in your route handlers:
```tsx
import { notFound } from "next/navigation";

export default function UserProfile({ params }: { params: { id: string } }) {
  const user = await fetchUser(params.id);
  if (!user) notFound(); // Renders the 404 page
  return <div>{user.name}</div>;
}
```

#### Custom Message
Pass a custom subtitle:
```tsx
<NotFoundScene message="Usuário não encontrado" />
```

## Features

✅ **3D Perspective Room** - Rotating cuboid with gradient faces  
✅ **Animated "OPS!" Text** - 3D text-shadow extrusion effect  
✅ **404 Digits** - Individual 3D transforms with hover effects  
✅ **Interactive Hole & Ladder** - Glow effects and floating particles  
✅ **Pointer Parallax** - Desktop mouse tracking for depth  
✅ **Seasonal Decorations** - Christmas snow, etc.  
✅ **Smooth Animations** - Staggered entrance sequence  
✅ **Full Accessibility** - Keyboard nav, screen readers, reduced-motion  
✅ **Responsive Design** - Desktop, tablet, mobile, landscape  
✅ **Portuguese UI** - "OPS!" and "VOLTAR AO PAINEL"  

## Testing

### Quick Test
1. Navigate to any unknown URL: `http://localhost:3000/qualquer-coisa`
2. Should see the 3D 404 page with animations
3. Move mouse (desktop) to see parallax effect
4. Click "VOLTAR AO PAINEL" to return to dashboard
5. Check browser DevTools → Network → Status should be 404

### Accessibility Test
1. Press Tab to focus the button
2. Press Enter/Space to activate
3. Check DevTools → Accessibility tree for proper semantics
4. Enable "Prefers reduced motion" in OS settings → No animations

### Responsive Test
1. Desktop (1920px): Full 3D effects, parallax
2. Tablet (768px): Scaled down, touch-friendly
3. Mobile (375px): Compact layout, no parallax
4. Landscape (667px): Optimized for narrow viewport

## Customization

### Change Button Text
Edit `src/components/not-found-scene.tsx` line ~180:
```tsx
<Link href="/dashboard" className={styles.button}>
  <motion.span>YOUR TEXT HERE</motion.span>
</Link>
```

### Change Button Destination
Edit `src/components/not-found-scene.tsx` line ~179:
```tsx
<Link href="/your-route" className={styles.button}>
```

### Adjust Animation Speed
Edit `src/components/not-found-scene.tsx` transitions:
```tsx
transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
// Change duration from 0.8 to your value
```

### Disable Seasonal Decorations
Edit `src/components/not-found-scene.tsx` line ~95:
```tsx
{seasonActive && themesEnabled && season?.id === "christmas" && (
  // Remove this entire block to disable snow
)}
```

## Performance Notes

- **Animations**: Only transform/opacity (GPU-accelerated)
- **Particles**: Capped at 3 (idle) + 12 (snow) for performance
- **Parallax**: Disabled on touch devices
- **Reduced Motion**: All animations disabled automatically

## Browser Support

| Browser | Support | Notes |
|---------|---------|-------|
| Chrome | ✅ Full | All features |
| Firefox | ✅ Full | All features |
| Safari | ✅ Full | Needs `-webkit-` prefixes |
| Edge | ✅ Full | All features |
| Mobile | ✅ Full | No parallax, touch-optimized |

## Metadata

- **Title**: "Página não encontrada · energyOS"
- **Description**: "A página que você procura não existe."
- **Robots**: `noindex, nofollow` (prevents indexing)
- **HTTP Status**: 404 (automatic)

## Troubleshooting

### 404 page not showing
- Check that `src/app/not-found.tsx` exists
- Verify route doesn't match any other route
- Check browser console for errors

### Animations not playing
- Check if `prefers-reduced-motion` is enabled in OS
- Verify Framer Motion is installed: `npm list framer-motion`
- Check browser DevTools → Performance for frame drops

### Parallax not working
- Only works on desktop with mouse
- Disabled on touch devices
- Check if `prefers-reduced-motion` is enabled

### Seasonal decorations not showing
- Check if `SeasonProvider` is active in layout
- Verify `themesEnabled` is true
- Check if current season is "christmas"

## Next Steps

1. ✅ Test the 404 page on all devices
2. ✅ Verify accessibility with screen readers
3. ✅ Check performance on low-end devices
4. ✅ Customize colors/text if needed
5. ✅ Add to PR with screenshots

## Screenshots Checklist

- [ ] Desktop (1920px) with parallax
- [ ] Tablet (768px) landscape
- [ ] Mobile (375px) portrait
- [ ] Hover state on button
- [ ] Reduced motion version
- [ ] Christmas season with snow
- [ ] HTTP 404 status in DevTools

## References

- **Implementation**: `src/components/not-found-scene.tsx`
- **Styling**: `src/components/not-found-scene.module.css`
- **Handler**: `src/app/not-found.tsx`
- **Documentation**: `docs/404-PAGE-IMPLEMENTATION.md`
- **Design Tokens**: `src/lib/design-tokens.ts`
- **Seasonal System**: `src/components/seasonal/season-provider.tsx`
