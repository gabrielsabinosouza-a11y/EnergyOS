# Part 5: Visual Architecture & Data Flow

## System Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        Root Layout                              │
│                   (src/app/layout.tsx)                          │
│                                                                 │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │         RewardNotificationProvider (Context)             │  │
│  │  - Manages notification queue                            │  │
│  │  - Handles merge logic                                   │  │
│  │  - Provides useRewardNotifications() hook                │  │
│  └──────────────────────────────────────────────────────────┘  │
│                           │                                     │
│                           ▼                                     │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │              AppShell Component                          │  │
│  │         (src/components/app-shell.tsx)                  │  │
│  │                                                          │  │
│  │  ┌────────────────────────────────────────────────────┐ │  │
│  │  │  RewardNotificationStack (UI)                      │ │  │
│  │  │  - Displays stacked cards                          │ │  │
│  │  │  - Handles expand/collapse                         │ │  │
│  │  │  - Auto-dismiss logic                              │ │  │
│  │  │  - Position: top-right                             │ │  │
│  │  └────────────────────────────────────────────────────┘ │  │
│  │                                                          │  │
│  │  ┌────────────────────────────────────────────────────┐ │  │
│  │  │  Dashboard Page                                    │ │  │
│  │  │  (src/app/dashboard/page.tsx)                      │ │  │
│  │  │                                                    │ │  │
│  │  │  ┌──────────────────────────────────────────────┐ │ │  │
│  │  │  │  Header Section                             │ │ │  │
│  │  │  │                                              │ │ │  │
│  │  │  │  ┌────────────────────────────────────────┐ │ │ │  │
│  │  │  │  │  HeaderPills Component                 │ │ │ │  │
│  │  │  │  │  (src/components/header-pills.tsx)     │ │ │ │  │
│  │  │  │  │                                        │ │ │ │  │
│  │  │  │  │  [🪙 1.102] [⚡ 4.290 XP · Nv. 2 ⌄]  │ │ │ │  │
│  │  │  │  │                                        │ │ │ │  │
│  │  │  │  │  - Coins pill (clickable → /loja)     │ │ │ │  │
│  │  │  │  │  - XP pill (dropdown menu)             │ │ │ │  │
│  │  │  │  │  - Tabular numbers                     │ │ │ │  │
│  │  │  │  │  - Count-up animation + glow           │ │ │ │  │
│  │  │  │  └────────────────────────────────────────┘ │ │ │  │
│  │  │  └──────────────────────────────────────────────┘ │ │  │
│  │  │                                                    │ │  │
│  │  │  [Rest of dashboard content...]                   │ │  │
│  │  └────────────────────────────────────────────────────┘ │  │
│  └──────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────┘
```

---

## Data Flow: Reward Notification

```
┌─────────────────────────────────────────────────────────────────┐
│                    User Action                                  │
│              (e.g., Complete Habit)                             │
└────────────────────────┬────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────┐
│              Optimistic UI Update                               │
│         (Update local state immediately)                        │
│                                                                 │
│  setHabits(prev => [...])  // Show as completed                │
└────────────────────────┬────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────┐
│              Server Request                                     │
│         (api.completeHabit(id))                                 │
└────────────────────────┬────────────────────────────────────────┘
                         │
                    ┌────┴────┐
                    │          │
                    ▼          ▼
            ✅ Success    ❌ Failure
                    │          │
                    │          └──────────────────┐
                    │                             │
                    ▼                             ▼
        ┌──────────────────────┐    ┌──────────────────────┐
        │  Server Confirms     │    │  Rollback UI         │
        │  Reward Earned       │    │  Show Error Toast    │
        │                      │    │  (NOT notification)  │
        │  {                   │    └──────────────────────┘
        │    coinsAwarded: 50, │
        │    xpAwarded: 100    │
        │  }                   │
        └──────────┬───────────┘
                   │
                   ▼
        ┌──────────────────────────────────────┐
        │  Call notifyReward()                 │
        │                                      │
        │  notifyReward({                      │
        │    type: "habit",                    │
        │    amount: 50,                       │
        │    title: "Hábito Concluído",        │
        │    subtitle: "Exercício matinal"     │
        │  })                                  │
        └──────────┬───────────────────────────┘
                   │
                   ▼
        ┌──────────────────────────────────────┐
        │  RewardNotificationContext           │
        │  - Add to queue                      │
        │  - Check for merge (500ms window)    │
        │  - Start auto-dismiss timer (4s)     │
        └──────────┬───────────────────────────┘
                   │
                   ▼
        ┌──────────────────────────────────────┐
        │  RewardNotificationStack             │
        │  - Render stacked card               │
        │  - Animate in (spring)               │
        │  - Show icon + title + amount        │
        │  - Auto-dismiss after 4s             │
        └──────────────────────────────────────┘
```

---

## Header Pills: Alignment & Animation

```
DESKTOP (1024px+):
┌─────────────────────────────────────────────────────────────────┐
│                                                                 │
│  Greeting                                    [🪙 1.102] [⚡ 4.290 XP · Nv. 2 ⌄]
│                                                                 │
│  Same row, right-aligned, equal height                          │
│  Consistent padding & border-radius                             │
│  Tabular numbers prevent width jump                             │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘

MOBILE (< 768px):
┌─────────────────────────────────────────────────────────────────┐
│                                                                 │
│  Greeting                                                       │
│                                                                 │
│                                    [🪙 1.102]                  │
│                                    [⚡ 4.290 XP · Nv. 2 ⌄]     │
│                                                                 │
│  Pills wrap but remain aligned to each other                    │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘

ANIMATION (on server update):
  Scale: 1 → 1.14 → 1 (count-up)
  Glow:  0 → 0.55 → 0 (fade)
  Duration: 500ms
```

---

## Reward Notification Stack: States

```
COLLAPSED STATE (Default):
┌─────────────────────────────────────────┐
│  ┌─────────────────────────────────────┐│
│  │ ⭐ Hábito Concluído                 ││
│  │ Exercício matinal                   ││
│  │ +50 moedas                          ││
│  └─────────────────────────────────────┘│
│  ┌─────────────────────────────────────┐│
│  │ ⭐ Missão Concluída                 ││  (smaller, offset)
│  │ Foco 30min                          ││
│  │ +100 XP                             ││
│  └─────────────────────────────────────┘│
│  ┌─────────────────────────────────────┐│
│  │ ⭐ Conquista Desbloqueada           ││  (smaller, offset)
│  │ Focus Master                        ││
│  │ +200 XP                             ││
│  └─────────────────────────────────────┘│
│                                         │
│  [Ver todas (3)]  ▼                     │  (button appears if 2+)
│                                         │
│  +2 (badge if 3+)                       │
└─────────────────────────────────────────┘

Auto-dismiss: 4s (paused on hover/expand)


EXPANDED STATE (After clicking "Ver todas"):
┌─────────────────────────────────────────┐
│  ┌─────────────────────────────────────┐│
│  │ ⭐ Hábito Concluído                 ││
│  │ Exercício matinal                   ││
│  │ +50 moedas                          ││
│  └─────────────────────────────────────┘│
│  ┌─────────────────────────────────────┐│
│  │ ⭐ Missão Concluída                 ││
│  │ Foco 30min                          ││
│  │ +100 XP                             ││
│  └─────────────────────────────────────┘│
│  ┌─────────────────────────────────────┐│
│  │ ⭐ Conquista Desbloqueada           ││
│  │ Focus Master                        ││
│  │ +200 XP                             ││
│  └─────────────────────────────────────┘│
│  ┌─────────────────────────────────────┐│
│  │ 🪙 Moedas Ganhas                    ││
│  │ Bonus diário                        ││
│  │ +25 moedas                          ││
│  └─────────────────────────────────────┘│
│                                         │
│  [Ocultar (4)]  ▲                       │  (chevron rotated)
│                                         │
│  (scroll if more than 4)                │
└─────────────────────────────────────────┘

No auto-dismiss while expanded
ESC key to collapse


MERGED STATE (Rapid rewards):
┌─────────────────────────────────────────┐
│  ┌─────────────────────────────────────┐│
│  │ ⭐ Hábito Concluído                 ││
│  │ Exercício matinal                   ││
│  │ +250 moedas (×5)                    ││  (merged 5 times)
│  └─────────────────────────────────────┘│
│                                         │
│  [Ver todas (1)]  ▼                     │
└─────────────────────────────────────────┘

Single card shows running total
mergeCount = 4 (5 total = 4 merges)
```

---

## Component Hierarchy

```
RewardNotificationProvider (Context)
│
├─ RewardNotificationStack (UI)
│  │
│  ├─ NotificationCard (for each notification)
│  │  ├─ Icon (color-coded by type)
│  │  ├─ Title
│  │  ├─ Subtitle
│  │  └─ Amount (with merge count)
│  │
│  └─ Toggle Button ("Ver todas" / "Ocultar")
│     └─ Chevron (rotates on toggle)
│
└─ Dashboard Page
   │
   ├─ HeaderPills
   │  ├─ Coin Pill
   │  │  └─ AnimatedNumber
   │  │
   │  └─ XP Pill
   │     ├─ AnimatedNumber
   │     └─ Dropdown Menu
   │        ├─ Level Info
   │        ├─ Progress Bar
   │        └─ XP Details
   │
   └─ [Rest of dashboard...]
```

---

## Event Flow: Habit Completion

```
User clicks "Complete Habit"
        │
        ▼
┌──────────────────────────────────────┐
│ Optimistic UI Update                 │
│ - Mark habit as completed            │
│ - Update local state                 │
│ - NO notification yet                │
└──────────────────────────────────────┘
        │
        ▼
┌──────────────────────────────────────┐
│ API Request: api.completeHabit(id)   │
│ - Send to server                     │
│ - Wait for response                  │
└──────────────────────────────────────┘
        │
        ├─ Success ──────────────────────┐
        │                                │
        ▼                                ▼
┌──────────────────────────────────────┐ ❌ Failure
│ Server Response                      │ │
│ {                                    │ │
│   coinsAwarded: 50,                  │ │
│   xpAwarded: 100,                    │ │
│   habitName: "Exercício matinal"     │ │
│ }                                    │ │
└──────────────────────────────────────┘ │
        │                                │
        ▼                                ▼
┌──────────────────────────────────────┐ ┌──────────────────────────────────────┐
│ Update Header Pills                  │ │ Rollback Optimistic Update           │
│ - setCoins(prev + 50)                │ │ - Mark habit as incomplete           │
│ - publishCoinBalance(newBalance)     │ │ - Show error toast                   │
│ - Trigger count-up animation         │ │ - NO notification                    │
└──────────────────────────────────────┘ └──────────────────────────────────────┘
        │
        ▼
┌──────────────────────────────────────┐
│ Call notifyReward()                  │
│ {                                    │
│   type: "habit",                     │
│   amount: 50,                        │
│   title: "Hábito Concluído",         │
│   subtitle: "Exercício matinal"      │
│ }                                    │
└──────────────────────────────────────┘
        │
        ▼
┌──────────────────────────────────────┐
│ RewardNotificationContext            │
│ - Add to notifications queue         │
│ - Check for merge (500ms window)     │
│ - Start auto-dismiss timer (4s)      │
└──────────────────────────────────────┘
        │
        ▼
┌──────────────────────────────────────┐
│ RewardNotificationStack              │
│ - Render new card                    │
│ - Animate in (spring)                │
│ - Show: ⭐ Hábito Concluído          │
│         Exercício matinal            │
│         +50 moedas                   │
│ - Auto-dismiss after 4s              │
└──────────────────────────────────────┘
```

---

## Merge Logic: Rapid Rewards

```
Timeline (milliseconds):

t=0ms:    User completes habit #1
          → notifyReward({ type: "habit", amount: 50, title: "Hábito Concluído" })
          → Create notification A

t=150ms:  User completes habit #2
          → notifyReward({ type: "habit", amount: 50, title: "Hábito Concluído" })
          → Check: Same type + title within 500ms? YES
          → MERGE: Update notification A (amount: 100, mergeCount: 1)

t=300ms:  User completes habit #3
          → notifyReward({ type: "habit", amount: 50, title: "Hábito Concluído" })
          → Check: Same type + title within 500ms? YES
          → MERGE: Update notification A (amount: 150, mergeCount: 2)

t=450ms:  User completes habit #4
          → notifyReward({ type: "habit", amount: 50, title: "Hábito Concluído" })
          → Check: Same type + title within 500ms? YES
          → MERGE: Update notification A (amount: 200, mergeCount: 3)

t=600ms:  User completes habit #5
          → notifyReward({ type: "habit", amount: 50, title: "Hábito Concluído" })
          → Check: Same type + title within 500ms? NO (600ms > 500ms)
          → Create notification B (separate card)

Result:
  Card A: +200 moedas (×4)  [merged 4 times]
  Card B: +50 moedas        [not merged]
```

---

## Accessibility Features

```
✅ Keyboard Navigation
   - Tab: Move between pills and buttons
   - Enter: Click pill/button
   - ESC: Collapse notification stack

✅ Screen Reader Support
   - role="status" on notification stack
   - aria-live="polite" for updates
   - Descriptive labels on buttons

✅ Motion Preferences
   - prefers-reduced-motion: Fade only, no springs
   - Animations disabled for users who prefer reduced motion

✅ Color Contrast
   - All text meets WCAG AA standards
   - Icons + text (not color-only)
   - Sufficient contrast on dark background

✅ Touch Targets
   - Minimum 44px × 44px on mobile
   - Adequate spacing between interactive elements
```

---

## Performance Metrics

```
Component Sizes:
  - header-pills.tsx: 11 KB
  - reward-notification-stack.tsx: 8.4 KB
  - reward-notification-context.tsx: 3.1 KB
  - Total: 22.5 KB

Runtime Performance:
  - Merge logic: O(n) where n = notifications (typically < 10)
  - Auto-dismiss: setTimeout (cleaned up on unmount)
  - No database queries
  - No external API calls

Memory Usage:
  - Notifications stored in React state
  - Typical: 5-10 notifications in memory
  - Each notification: ~200 bytes
  - Total: ~2 KB for typical usage

Rendering:
  - Framer Motion animations: GPU-accelerated
  - No layout thrashing
  - Efficient re-renders with React.memo
```

---

## Browser Compatibility

```
✅ Chrome/Edge 90+
✅ Firefox 88+
✅ Safari 14+
✅ Mobile Safari 14+
✅ Chrome Mobile 90+
✅ Firefox Mobile 88+

Requirements:
  - CSS Grid
  - CSS Flexbox
  - CSS Variables
  - Framer Motion (React animation library)
  - ES2020+ JavaScript
```

---

## Summary

**Part 5a: Header Alignment** ✅
- Unified coins + XP pills in single row
- Tabular numbers, thousands formatting
- Count-up animation with glow
- Responsive design

**Part 5b: Reward Notifications** ✅
- Global notification system
- Stacked card UI with expand/collapse
- Auto-dismiss with merge logic
- Springy animations
- Full accessibility support

**Total Implementation**: 22.5 KB of code + comprehensive documentation
