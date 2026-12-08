# Quick Integration Guide: Language Selector in Settings

## Step 1: Add Import
In `src/app/configuracoes/page.tsx`, add this import at the top:

```tsx
import { LanguageSelector } from '@/components/settings/language-selector';
```

## Step 2: Add Language Section
In the `<div className="settings-content">` section, add this new section after the "App" section and before the account section:

```tsx
<SettingsSection id="language" title="Idioma" kicker="ESCOLHA SEU IDIOMA" icon={<Globe size={18} />} delay={0.17} reducedMotion={reduceMotion}>
  <LanguageSelector />
</SettingsSection>
```

## Step 3: Import Globe Icon
Add `Globe` to the lucide-react imports:

```tsx
import {
  AlertCircle, Bell, Check, CheckCircle2, ChevronLeft, ChevronRight, Clock3, HelpCircle, KeyRound,
  ExternalLink, Loader2, LogOut, Monitor, Moon, Palette, RefreshCw, ShieldCheck, Smartphone,
  Sparkles, Sun, Trash2, Users, Zap, CalendarSync, Globe,  // ← Add Globe here
} from "lucide-react";
```

## Step 4: Update Navigation
In the settings navigation array, add the language section:

```tsx
nav aria-label="Navegação das configurações" className="settings-nav">
  {[
    [\"appearance\", \"Aparência\", Palette],
    [\"social\", \"Social\", Users],
    [\"schedule\", \"Horários\", Clock3],
    [\"reminders\", \"Lembretes\", Bell],
    [\"language\", \"Idioma\", Globe],  // ← Add this line
    [\"app\", \"App\", Smartphone],
    ...(isAdmin ? [[\"administration\", \"Admin\", ShieldCheck]] : []),
  ].map(([id, label, Icon]) => {
```

## Step 5: Wrap App with LanguageProvider
In `src/app/layout.tsx`, add the LanguageProvider:

```tsx
import { LanguageProvider } from '@/lib/language-context';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html>
      <body>
        <LanguageProvider>
          {/* existing providers */}
          {children}
        </LanguageProvider>
      </body>
    </html>
  );
}
```

## Step 6: Run Migration
Apply the database migration:

```bash
npm run db:migrate
```

## Step 7: Validate
Run the validation script to ensure all translations are complete:

```bash
npm run i18n:validate
```

## Features

### Language Selector UI
- **Flag Icons**: Each language displays its country flag from `/public/languages/`
  - Portuguese: 🇧🇷 `portuguese.png`
  - Spanish: 🇪🇸 `spanish.png`
  - English: 🇬🇧 `english.png`
- **Responsive Grid**: Adapts to screen size (1-3 columns)
- **Visual Feedback**: Selected language highlighted with accent color
- **Checkmark**: Shows which language is currently active
- **Hover Effects**: Border and background change on hover

## Testing
1. Go to Settings → Idioma
2. Verify flag icons display correctly
3. Click on a different language
4. Verify the entire UI updates immediately
5. Refresh the page - language should persist
6. Logout and login - language should persist
7. Test on mobile - layout should not break

## Troubleshooting

### Flag icons not showing
- Verify files exist in `/public/languages/`:
  - `portuguese.png`
  - `spanish.png`
  - `english.png`
- Check browser console for image loading errors
- Ensure Next.js Image component is properly imported

### Language selector not appearing
- Check that `LanguageProvider` wraps the app in layout.tsx
- Verify import path is correct
- Check browser console for errors

### Language not persisting
- Check browser localStorage is enabled
- Verify database migration was applied
- Check API response for errors

### Missing translations
- Run `npm run i18n:validate` to find missing keys
- Add missing keys to all 3 language files
- Ensure keys are identical across all files

## Notes
- The language selector uses the existing settings styling
- Flag icons are 32x32px with rounded corners
- The component handles loading state automatically
- Language changes are saved to both localStorage and database
- Uses Next.js Image component for optimized loading
