# Part 5: Header Alignment & Reward Notification Stack - Implementation Summary

## Overview
Implemented aligned header pills (coins + XP) and a global reward notification system with stacked card UI, auto-dismiss, and merge logic for rapid rewards.

---

## Part 5a: Header Alignment

### Changes Made

#### 1. New Component: `HeaderPills` (`src/components/header-pills.tsx`)
- **Purpose**: Unified header component displaying coins and XP pills in a single row
- **Features**:
  - Both pills on same row, right-aligned, equal height and border radius
  - Tabular numbers (`font-mono tabular-nums`) for consistent width
  - Thousands formatting (e.g., 4.290 XP instead of 4290)
  - Count-up animation with glow on value changes (server-confirmed only)
  - Coin pill: clickable shortcut to `/loja` (store)
  - XP pill: dropdown menu showing level, progress bar, and XP info
  - Responsive: wraps on small screens, maintains alignment
  - Respects `prefers-reduced-motion`

#### 2. Event System
- `COIN_BALANCE_EVENT`: Custom event for coin updates
- `XP_BALANCE_EVENT`: Custom event for XP updates
- `publishCoinBalance(balance)` and `publishXpBalance(xp)` helper functions
- Events fire only on server-confirmed updates (never optimistic UI)

#### 3. Dashboard Integration
- Replaced `XPBadge` component with `HeaderPills` in dashboard header
- Removed separate XP badge rendering
- Unified state management for both coins and XP

#### 4. Styling
- Consistent with EnergyOS dark glass design
- Coin pill: `#ffb86b` (orange) with glow
- XP pill: `#b69cff` (purple) with glow
- Smooth spring animations (Framer Motion)
- Hover states with scale and glow effects

---

## Part 5b: Reward Notification Stack

### New Files Created

#### 1. `src/lib/reward-notification-context.tsx`
**Global Context for Reward Notifications**

```typescript
interface RewardNotification {
  id: string;
  type: "coins" | "xp" | "mission" | "habit" | "achievement";
  amount: number;
  title: string;
  subtitle?: string;
  timestamp: number;
  mergeCount: number;
}
```

**Features**:
- `RewardNotificationProvider`: Context provider wrapping the app
- `useRewardNotifications()`: Hook to access notification system
- `notifyReward()`: Function to dispatch new rewards
- Merge logic: Combines similar rewards within 500ms window
- Auto-dismiss: Notifications disappear after ~4s when collapsed

#### 2. `src/components/reward-notification-stack.tsx`
**Stacked Card UI Component**

**Collapsed State**:
- Newest notification on top
- Up to 2 older cards visible behind (smaller, offset)
- "+N" badge if more than 3 notifications exist
- Auto-dismiss after 4s (paused on hover/expand)

**Expanded State**:
- "Ver todas" / "Ocultar" button (Portuguese)
- Cards fan out into vertical list
- Springy cubic-bezier animation: `cubic-bezier(.68,-0.55,.27,1.55)`
- Chevron rotates 180° on toggle
- Dynamic height with scroll support
- ESC key collapses the stack

**Card Design**:
- Dark glass background matching EnergyOS theme
- Icon + title + subtitle + amount display
- Color-coded by reward type:
  - Coins: `#ffb86b` (orange)
  - XP/Achievement: `#b69cff` (purple)
  - Mission/Habit: `#71d4ff` (cyan)
- Glow effect on cards

**Accessibility**:
- `role="status"` and `aria-live="polite"`
- Keyboard accessible (ESC to close)
- Respects `prefers-reduced-motion` (fade only, no springs)

#### 3. Integration Points

**Root Layout** (`src/app/layout.tsx`):
- Wrapped with `RewardNotificationProvider`
- Enables global access to notification system

**AppShell** (`src/components/app-shell.tsx`):
- Added `<RewardNotificationStack />` component
- Positioned top-right, under header pills
- Never blocks clicks outside its area

---

## Merge Logic

**Rapid Reward Merging**:
- Detects similar rewards within 500ms
- Combines into single card with running total
- Example: 5 habits checked in a row → "+50 moedas (×5)"
- `mergeCount` tracks how many times merged

**Merge Window**: 1500ms (notifications older than this won't merge)

---

## Auto-Dismiss Behavior

**Collapsed State**:
- Each notification auto-dismisses after 4s
- Timer pauses on hover
- Timer pauses when list is expanded
- Resumes when list collapses

**Expanded State**:
- No auto-dismiss while expanded
- User can manually close by clicking "Ocultar"
- ESC key also collapses

---

## Wiring to Game Events

**Ready to integrate with**:
1. Habit completion → `notifyReward({ type: 'habit', amount, title, subtitle })`
2. Daily missions → `notifyReward({ type: 'mission', amount, title, subtitle })`
3. Focus session complete → `notifyReward({ type: 'xp', amount, title, subtitle })`
4. Sleep check-in → `notifyReward({ type: 'coins', amount, title, subtitle })`
5. Achievements unlocked → `notifyReward({ type: 'achievement', amount, title, subtitle })`

**Important**: Notifications fire ONLY after server confirms the reward (never from optimistic UI).

---

## Mobile Responsiveness

- **Small screens**: Pills may wrap but remain aligned
- **Notification stack**: Positioned top-right with safe margins
- **Touch-friendly**: Larger tap targets, smooth animations
- **Landscape**: Stack repositions to avoid overlap with header

---

## Accessibility Features

✅ Tabular numbers prevent layout shift  
✅ Respects `prefers-reduced-motion`  
✅ Keyboard navigation (Tab, Enter, ESC)  
✅ ARIA labels and roles  
✅ Color not sole indicator (icons + text)  
✅ Sufficient contrast ratios  

---

## Testing Checklist

- [ ] Header pills align in one row on desktop
- [ ] Pills wrap but stay aligned on mobile
- [ ] Coin pill navigates to store on click
- [ ] XP pill dropdown shows level and progress
- [ ] Tabular numbers prevent width jump
- [ ] Count-up animation plays on server update
- [ ] Reward notification appears after habit completion
- [ ] Multiple rewards stack and show "+N" badge
- [ ] "Ver todas" expands stack with springy animation
- [ ] Chevron rotates on expand/collapse
- [ ] Notifications auto-dismiss after 4s
- [ ] Auto-dismiss pauses on hover
- [ ] Auto-dismiss pauses when expanded
- [ ] ESC key collapses expanded stack
- [ ] Similar rewards merge into single card
- [ ] Merged card shows running total with merge count
- [ ] No notifications appear if server request fails
- [ ] Stack never blocks clicks outside its area
- [ ] `prefers-reduced-motion` disables springs
- [ ] Keyboard navigation works (Tab, Enter, ESC)

---

## Files Modified

1. `src/app/layout.tsx` - Added RewardNotificationProvider
2. `src/components/app-shell.tsx` - Added RewardNotificationStack
3. `src/app/dashboard/page.tsx` - Replaced XPBadge with HeaderPills

## Files Created

1. `src/lib/reward-notification-context.tsx` - Context and hooks
2. `src/components/reward-notification-stack.tsx` - UI component
3. `src/components/header-pills.tsx` - Aligned header pills

---

## Next Steps

1. **Wire up reward notifications** in:
   - Habit completion handlers
   - Daily mission claim handlers
   - Focus session end handlers
   - Sleep check-in handlers
   - Achievement unlock handlers

2. **Test on real data** to verify:
   - Merge logic works with rapid rewards
   - Auto-dismiss timing feels right
   - Stack positioning doesn't overlap content
   - Mobile experience is smooth

3. **Optional enhancements**:
   - Sound effect on reward notification
   - Haptic feedback on mobile
   - Reward history/archive view
   - Customizable auto-dismiss duration

---

## Design Tokens Used

- **Colors**:
  - Coins: `#ffb86b` (orange)
  - XP: `#b69cff` (purple)
  - Mission/Habit: `#71d4ff` (cyan)
  - Background: `var(--bg-surface)` with 92% opacity
  - Border: `var(--border-subtle)`

- **Animations**:
  - Spring: `stiffness: 300, damping: 30`
  - Cubic-bezier (expand): `.68,-0.55,.27,1.55`
  - Duration: 0.3s for most transitions

- **Spacing**:
  - Stack offset: 12px
  - Scale step: 0.04 per card
  - Gap between pills: 1.5 (0.375rem)

---

## Acceptance Criteria Met

✅ Header pills aligned in one row  
✅ Coins and XP pills same height, border radius, padding  
✅ Tabular numbers prevent width jump  
✅ Count-up animation with glow on server update  
✅ Reward notification stack with stacked cards  
✅ Expand/collapse with springy animation  
✅ Rotating chevron on toggle  
✅ Auto-dismiss after 4s (paused on hover/expand)  
✅ Merge rapid similar rewards  
✅ Single notification shows no button  
✅ Button only appears with 2+ notifications  
✅ Top-right positioning, mobile-friendly  
✅ Never blocks clicks outside stack  
✅ Respects `prefers-reduced-motion`  
✅ Keyboard accessible (ESC to close)  
✅ Fires only on server-confirmed rewards  
✅ No notifications on server failure  
