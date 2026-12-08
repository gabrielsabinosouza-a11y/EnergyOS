# Language Preference Implementation Summary

## Overview
Added multi-language support to energyOS with Portuguese (Brazil), Spanish, and English. Users can select their preferred language in Settings, which persists across devices and sessions.

## Architecture

### Database
- **Migration**: `2026-12-11-user-language-preference.sql`
  - Added `language` column to `user_settings` table
  - Default: `'pt-BR'`
  - Constraint: `CHECK (language in ('pt-BR', 'es', 'en'))`

### Frontend Structure

#### Translation Files
- `src/messages/pt-BR.json` - Portuguese (Brazil) - 149 keys
- `src/messages/es.json` - Spanish - 149 keys  
- `src/messages/en.json` - English - 149 keys

All files validated to have identical key structures.

#### Language Context
- **File**: `src/lib/language-context.tsx`
- **Exports**: `LanguageProvider`, `useLanguage()`, `Language` type
- **Features**:
  - Loads language from: database → localStorage → browser language → default (pt-BR)
  - Updates HTML `lang` attribute for accessibility
  - Persists to both localStorage (instant) and database (background)
  - Handles offline scenarios gracefully

#### Language Selector Component
- **File**: `src/components/settings/language-selector.tsx`
- **Styles**: `src/components/settings/language-selector.module.css`
- **Features**:
  - Radio-button style selector with 3 options
  - Shows both English and native language names
  - Immediate UI update on selection
  - Accessible with ARIA labels

#### Type Updates
- **File**: `src/types/index.ts`
- Added `language?: "pt-BR" | "es" | "en"` to `UserSettings` interface

#### API Client
- **File**: `src/lib/api-client.ts`
- `saveSettings()` already supports language field
- No changes needed (generic implementation)

### Validation
- **Script**: `scripts/validate-translations.mjs`
- Runs on every build (`npm run build` and `npm run build:check`)
- Checks all 3 language files have identical keys
- Fails build if any language is missing a key
- Command: `npm run i18n:validate`

## Implementation Details

### Language Detection Priority
1. **Saved preference** (database) - highest priority
2. **Browser language** - if no saved preference
   - Detects: `es*` → Spanish, `en*` → English, `pt*` → Portuguese, else Portuguese
3. **Default** - Portuguese (Brazil)

### Persistence Strategy
- **Immediate**: localStorage (`energyos:language:local`)
- **Background**: Database via `api.saveSettings({ language })`
- **Fallback**: If database save fails, local change still applies

### HTML Lang Attribute
- Updated on language change: `document.documentElement.lang = lang`
- Enables proper text rendering, screen reader pronunciation, and spell-checking

## Integration Points

### Settings Page
The language selector should be added to `src/app/configuracoes/page.tsx`:

```tsx
import { LanguageSelector } from '@/components/settings/language-selector';

// In the settings sections, add a new section:
<SettingsSection id="language" title="Idioma" kicker="ESCOLHA SEU IDIOMA" icon={<Globe size={18} />} delay={0.2} reducedMotion={reduceMotion}>
  <LanguageSelector />
</SettingsSection>
```

### App Shell
Wrap the app with `LanguageProvider` in the root layout:

```tsx
import { LanguageProvider } from '@/lib/language-context';

export default function RootLayout({ children }) {
  return (
    <html>
      <body>
        <LanguageProvider>
          {children}
        </LanguageProvider>
      </body>
    </html>
  );
}
```

## Translation Keys (149 total)

### Categories
- `common` - Basic UI terms (back, save, cancel, etc.)
- `settings` - All Settings page text
  - `appearance`, `social`, `schedule`, `reminders`, `premium`, `integrations`, `app`, `account`, `language`, `errors`
- `navigation` - Sidebar menu items
- `buttons` - Button labels
- `time` - Time picker labels

## Testing Checklist

### Functionality
- [ ] Language selector appears in Settings
- [ ] Clicking a language updates UI immediately
- [ ] Language persists after page refresh
- [ ] Language persists after logout/login
- [ ] Language follows browser preference on first visit
- [ ] Default to Portuguese if browser language not supported

### Screens to Test (All 3 Languages)
- [ ] Settings page (Configurações)
- [ ] Dashboard
- [ ] Sidebar navigation
- [ ] Buttons and modals
- [ ] Error messages
- [ ] Time picker
- [ ] Premium section
- [ ] Reminders section

### Localization Quality
- [ ] Spanish text doesn't break layouts on mobile
- [ ] Portuguese text doesn't break layouts on mobile
- [ ] English text doesn't break layouts on mobile
- [ ] Prices remain in BRL (R$) in all languages
- [ ] Dates format correctly by locale
- [ ] Numbers format correctly by locale

### Build & Validation
- [ ] `npm run i18n:validate` passes
- [ ] `npm run build` includes validation
- [ ] No console errors on language change
- [ ] No missing translation keys

## Deployment Notes

### Before Going Live
1. Run migration: `npm run db:migrate`
2. Validate translations: `npm run i18n:validate`
3. Test all 3 languages on staging
4. Verify Settings page integration
5. Check Vercel deployment

### Monitoring
- Watch for console errors related to missing keys
- Monitor Settings page performance
- Check language persistence in analytics

## Future Enhancements
- Add more languages (French, German, Italian, etc.)
- Implement date/number formatting by locale (currently uses pt-BR)
- Add language selector to landing page
- Support RTL languages (Arabic, Hebrew)
- Implement lazy-loading of translation files for large apps

## Files Created/Modified

### Created
- `migrations/2026-12-11-user-language-preference.sql`
- `src/i18n.ts`
- `src/messages/pt-BR.json`
- `src/messages/es.json`
- `src/messages/en.json`
- `src/lib/language-context.tsx`
- `src/components/settings/language-selector.tsx`
- `src/components/settings/language-selector.module.css`
- `scripts/validate-translations.mjs`

### Modified
- `src/types/index.ts` - Added language field to UserSettings
- `package.json` - Added i18n:validate script and build hooks

## Notes
- No external i18n library used (next-intl not installed) - using simple JSON files
- All text is in translation files; no hardcoded UI text
- User-generated content (names, tasks, messages) is NOT translated
- Brand name "energyOS" is NOT translated
- Prices always in BRL (R$) regardless of language
