# Premium 72-Hour Early Access - Technical Reference

## Window Computation

### Per-Season Calculation
Each season has its own 72-hour early access window computed independently:

```
Premium Early Access Start = Season Start Time - 72 hours
Premium Early Access End = Season End Time (same for everyone)
```

### Example: Halloween 2026
- **Normal Start**: October 1, 2026 00:00:00 (America/Sao_Paulo)
- **Premium Start**: September 28, 2026 00:00:00 (72 hours earlier)
- **End**: October 31, 2026 23:59:59 (same for everyone)

### Example: Christmas 2026
- **Normal Start**: November 1, 2026 00:00:00 (America/Sao_Paulo)
- **Premium Start**: October 29, 2026 00:00:00 (72 hours earlier)
- **End**: December 31, 2026 23:59:59 (same for everyone)

## Implementation Details

### Server-Side Enforcement
All checks happen on the server clock (America/Sao_Paulo timezone):

```typescript
// In src/config/seasons.ts
export function isSeasonPurchasableNow(
  seasonId: string | null | undefined,
  now: Date = new Date(),
  env: Record<string, string | undefined> = {},
  isPremium: boolean = false,  // ← Premium flag
): boolean {
  if (!seasonId) return true;
  const season = SEASONS.find((s) => s.id === seasonId);
  if (!season) return false;
  
  const t = now.getTime();
  const [year] = spDateKey(now).split("-").map(Number);
  const { start, end } = seasonWindowForYear(season, year);
  
  // Premium users: 72 hours early access
  const premiumStart = isPremium ? start.getTime() - 72 * 60 * 60 * 1000 : start.getTime();
  
  return t >= premiumStart && t <= end.getTime();
}
```

### Purchase Flow
1. User attempts to purchase seasonal item
2. Backend fetches user's entitlements (includes `isPremium` flag)
3. Calls `isSeasonPurchasableNow(seasonId, now, env, isPremium)`
4. If false: returns `ForbiddenError("Esta edição acabou.")`
5. If true: proceeds with purchase

### Visibility Rules
- **Out-of-season unowned items**: Never sent to client (hidden completely)
- **Out-of-season owned items**: Always visible/equippable (KEEP_OWNED_SEASONAL_VISIBLE)
- **In-season items**: Visible to everyone
- **In 72h early access window**: Visible only to Premium users (not yet in-season)

## Testing

### Dev Override
Use `SEASON_OVERRIDE` environment variable to test any season on any day:

```bash
# Force Halloween season active
SEASON_OVERRIDE=halloween npm run dev

# Then visit store - Halloween items will be purchasable
```

### Manual Testing Checklist

#### Free User Before Season Start
```
1. Set SEASON_OVERRIDE=halloween
2. Login as free user
3. Go to store
4. ✅ Halloween items should be LOCKED
5. ✅ Should see "Volta em [date]" label
```

#### Premium User in 72h Early Access
```
1. Set SEASON_OVERRIDE=halloween
2. Login as Premium user
3. Go to store
4. ✅ Halloween items should be UNLOCKED
5. ✅ Should see "Premium early access" badge (optional)
6. ✅ Should be able to purchase
```

#### Premium User Before 72h Window
```
1. Don't set SEASON_OVERRIDE (use real date)
2. Choose a season that starts in future (e.g., Christmas in July)
3. Login as Premium user
4. Go to store
5. ✅ Christmas items should be LOCKED
6. ✅ Should see countdown to early access
```

#### Free User After Season Start
```
1. Set SEASON_OVERRIDE=halloween
2. Login as free user
3. Go to store
4. ✅ Halloween items should be UNLOCKED
5. ✅ Should be able to purchase
```

## API Endpoints

### Decoration Purchase
```
POST /api/store/decorations
Body: { decorationId: "frame_halloween_cobweb" }

Server checks:
- Is decoration seasonal? (season_id not null)
- If yes: isSeasonPurchasableNow(season_id, now, env, isPremium)
- If false: 403 Forbidden "Esta edição acabou."
```

### Aura Purchase
```
POST /api/store/auras
Body: { auraType: "jack_o_lantern" }

Server checks:
- Is aura seasonal? (SEASONAL_AURA_SEASON.get(auraType))
- If yes: isSeasonPurchasableNow(seasonId, now, env, isPremium)
- If false: 403 Forbidden "Esta edição acabou."
```

## Database Queries

### Check if Item is Seasonal
```sql
-- Decorations
SELECT season_id FROM avatar_decorations WHERE id = $1;

-- Auras (hardcoded in SEASONAL_AURA_SEASON map)
-- No DB query needed - checked against SEASONAL_AURAS array
```

### Get User Premium Status
```sql
-- Via entitlements (computed from subscriptions table)
SELECT * FROM premium_subscriptions WHERE profile_id = $1 AND status = 'active';
```

## Edge Cases

### Timezone Handling
- All season windows are computed in America/Sao_Paulo timezone
- Server clock is authoritative (client date never trusted)
- `spDateKey()` helper converts any Date to "YYYY-MM-DD" in SP timezone

### Dev Override Precedence
```
1. Check NODE_ENV === "production" → override disabled
2. Check SEASON_OVERRIDE env var → if set, use that season
3. Check NEXT_PUBLIC_FORCE_SEASON → fallback
4. Otherwise use real season window
```

### Southern Hemisphere Adjustment
Some seasons have `southernHemisphereShift` (e.g., Easter):
```typescript
const shift = season.southernHemisphereShift ?? 0;
const { start, end } = seasonWindowForYear(season, year, shift);
```
This shifts the season window by N months for Southern Hemisphere users.

## Performance

### Query Optimization
- Premium status fetched once per purchase (via `getEntitlements()`)
- Season window computed in-memory (no DB queries)
- 72-hour offset is simple arithmetic (no expensive calculations)

### Caching
- Season definitions are static (SEASONS array)
- Premium status cached in entitlements (fetched once per request)
- No additional DB queries needed for 72-hour window

## Monitoring

### Logs to Check
```
// Successful early access purchase
[INFO] Purchase decoration: frame_halloween_cobweb (Premium early access)

// Blocked purchase (not yet available)
[WARN] Purchase blocked: frame_halloween_cobweb (not in season window)

// Blocked purchase (Premium required)
[WARN] Purchase blocked: frame_halloween_cobweb (free user, early access only)
```

### Metrics to Track
- Premium users purchasing in 72h early access window
- Free users attempting to purchase during early access (should fail)
- Seasonal item purchase volume by user type (Premium vs Free)
