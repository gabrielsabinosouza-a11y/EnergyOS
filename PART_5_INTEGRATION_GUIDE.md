# Part 5: Quick Integration Guide

## How to Wire Reward Notifications

The reward notification system is now globally available. To trigger a notification when a reward is earned, use:

```typescript
import { useRewardNotifications } from "@/lib/reward-notification-context";

function MyComponent() {
  const { notifyReward } = useRewardNotifications();

  const handleRewardEarned = (type, amount, title, subtitle) => {
    notifyReward({
      type,        // "coins" | "xp" | "mission" | "habit" | "achievement"
      amount,      // number
      title,       // string
      subtitle,    // optional string
    });
  };
}
```

---

## Integration Points

### 1. Habit Completion
**File**: `src/components/dashboard/habit-tracker.tsx` or wherever habits are checked

```typescript
const { notifyReward } = useRewardNotifications();

// After server confirms habit completion:
notifyReward({
  type: "habit",
  amount: coinsAwarded,
  title: "Hábito Concluído",
  subtitle: habitName,
});
```

### 2. Daily Missions / Quests
**File**: `src/components/dashboard/daily-quests.tsx`

```typescript
const { notifyReward } = useRewardNotifications();

// After server confirms mission claim:
notifyReward({
  type: "mission",
  amount: coinsAwarded,
  title: "Missão Concluída",
  subtitle: missionTitle,
});
```

### 3. Focus Session Complete
**File**: `src/components/dashboard/focus-timer.tsx`

```typescript
const { notifyReward } = useRewardNotifications();

// After endFocus() succeeds:
if (result.xpAwarded > 0 || result.coinsAwarded > 0) {
  notifyReward({
    type: "xp",
    amount: result.xpAwarded,
    title: "Sessão de Foco Concluída",
    subtitle: `+${result.coinsAwarded} moedas`,
  });
}
```

### 4. Sleep Check-in
**File**: `src/app/dashboard/page.tsx` (already has reward modal, add notification)

```typescript
const { notifyReward } = useRewardNotifications();

// After saveCheckin() succeeds:
if (result.xpAwarded > 0 || result.coinsAwarded > 0) {
  notifyReward({
    type: "coins",
    amount: result.coinsAwarded,
    title: "Check-in de Sono",
    subtitle: `+${result.xpAwarded} XP`,
  });
}
```

### 5. Achievement Unlocked
**File**: `src/components/achievement-unlock-modal.tsx` or achievement handler

```typescript
const { notifyReward } = useRewardNotifications();

// When achievement tier increases:
notifyReward({
  type: "achievement",
  amount: xpReward,
  title: "Conquista Desbloqueada",
  subtitle: achievementName,
});
```

---

## Important Notes

### ✅ DO:
- Call `notifyReward()` **ONLY after server confirms** the reward
- Use the exact reward amounts from the server response
- Include meaningful titles and subtitles
- Let the system handle merging of rapid rewards automatically

### ❌ DON'T:
- Call `notifyReward()` from optimistic UI updates
- Use `notifyReward()` for errors (use toast instead)
- Manually manage notification state
- Call multiple times for the same reward

---

## Example: Complete Habit Completion Flow

```typescript
async function completeHabit(habitId: number) {
  const { notifyReward } = useRewardNotifications();
  
  try {
    // 1. Optimistic UI update (no notification yet)
    setHabits(prev => prev.map(h => 
      h.id === habitId ? { ...h, completed: true } : h
    ));

    // 2. Server request
    const result = await api.completeHabit(habitId);

    // 3. Server confirmed - NOW show notification
    if (result.coinsAwarded > 0 || result.xpAwarded > 0) {
      notifyReward({
        type: "habit",
        amount: result.coinsAwarded,
        title: "Hábito Concluído",
        subtitle: result.habitName,
      });
      
      // 4. Update header pills
      setCoins(prev => prev + result.coinsAwarded);
      publishCoinBalance(coins + result.coinsAwarded);
    }
  } catch (error) {
    // Rollback optimistic update
    setHabits(prev => prev.map(h => 
      h.id === habitId ? { ...h, completed: false } : h
    ));
    // Show error toast (not notification)
    showError("Não foi possível completar o hábito");
  }
}
```

---

## Testing the System

### Manual Test:
1. Open browser DevTools console
2. Run:
```javascript
// Simulate a reward notification
const event = new CustomEvent('energyos:reward', {
  detail: {
    type: 'coins',
    amount: 100,
    title: 'Test Reward',
    subtitle: 'Testing the system'
  }
});
window.dispatchEvent(event);
```

### Automated Test:
```typescript
import { renderHook, act } from '@testing-library/react';
import { useRewardNotifications } from '@/lib/reward-notification-context';

test('notifyReward adds notification', () => {
  const { result } = renderHook(() => useRewardNotifications());
  
  act(() => {
    result.current.notifyReward({
      type: 'coins',
      amount: 100,
      title: 'Test',
    });
  });
  
  expect(result.current.notifications).toHaveLength(1);
});
```

---

## Troubleshooting

### Notification doesn't appear:
- Check that `RewardNotificationProvider` wraps the app (in `layout.tsx`)
- Verify `RewardNotificationStack` is in `AppShell`
- Ensure `notifyReward()` is called AFTER server confirms reward
- Check browser console for errors

### Notifications merge unexpectedly:
- Merge only happens within 500ms for same type + title
- If you don't want merging, use different titles
- Check `mergeCount` in notification object

### Auto-dismiss not working:
- Verify `prefers-reduced-motion` is not enabled
- Check that notification is in collapsed state (not expanded)
- Hover should pause the timer

---

## API Reference

### `useRewardNotifications()`

```typescript
interface RewardNotificationContext {
  notifications: RewardNotification[];
  notifyReward: (payload: {
    type: "coins" | "xp" | "mission" | "habit" | "achievement";
    amount: number;
    title: string;
    subtitle?: string;
  }) => void;
  dismissNotification: (id: string) => void;
  clearAll: () => void;
}
```

### `RewardNotification` Object

```typescript
interface RewardNotification {
  id: string;                    // Unique ID
  type: RewardType;              // Reward category
  amount: number;                // Reward amount
  title: string;                 // Display title
  subtitle?: string;             // Optional subtitle
  timestamp: number;             // When created (ms)
  mergeCount: number;            // How many times merged (0 = not merged)
}
```

---

## Performance Considerations

- Notifications are stored in React state (not persisted)
- Max ~10 notifications recommended before scrolling
- Merge logic is O(n) but n is small
- No database queries needed
- Auto-dismiss uses `setTimeout` (cleaned up on unmount)

---

## Accessibility

- All notifications have proper ARIA labels
- Keyboard navigation: Tab, Enter, ESC
- Respects `prefers-reduced-motion`
- Color + icon + text (not color-only)
- Sufficient contrast ratios

---

## Next: Wire Up All Events

1. **Habit completion** → `notifyReward({ type: 'habit', ... })`
2. **Mission claim** → `notifyReward({ type: 'mission', ... })`
3. **Focus session end** → `notifyReward({ type: 'xp', ... })`
4. **Sleep check-in** → `notifyReward({ type: 'coins', ... })`
5. **Achievement unlock** → `notifyReward({ type: 'achievement', ... })`

Each integration should follow the pattern: **Optimistic UI → Server Request → Server Confirms → Notify Reward**.
