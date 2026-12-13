# Google Calendar Sync Setup Guide for EnergyOS

## Overview

EnergyOS integrates with Google Calendar to sync your events and tasks. This guide walks you through setting up the integration, connecting your Google account, and managing your calendar sync preferences.

## Table of Contents

1. [Prerequisites](#prerequisites)
2. [Initial Setup](#initial-setup)
3. [Connecting Your Google Account](#connecting-your-google-account)
4. [Managing Calendar Sync](#managing-calendar-sync)
5. [Troubleshooting](#troubleshooting)
6. [FAQ](#faq)

---

## Prerequisites

Before you begin, make sure you have:

- ✅ An active EnergyOS account
- ✅ A Google account (Gmail or Google Workspace)
- ✅ Access to your Google Calendar
- ✅ Permission to authorize third-party apps
- ✅ A modern web browser (Chrome, Firefox, Safari, Edge)

### Browser Requirements

- JavaScript enabled
- Cookies enabled
- Pop-ups allowed for Google OAuth
- HTTPS connection (required for security)

---

## Initial Setup

### Step 1: Access Settings

1. Log in to your EnergyOS account
2. Navigate to **Configurações** (Settings) from the sidebar or main menu
3. Scroll down to the **Integrações** (Integrations) section
4. Look for the **Google Calendar** card

### Step 2: Locate the Calendar Integration Card

In the Integrations section, you'll see:

```
┌─────────────────────────────────────┐
│  📅 Google Calendar                 │
│  Sincronize seu fluxo               │
│                                     │
│  Status: Desconectado               │
│  [Conectar Calendário]              │
└─────────────────────────────────────┘
```

---

## Connecting Your Google Account

### Step 1: Click "Conectar Calendário" (Connect Calendar)

1. In the Google Calendar card, click the **"Conectar Calendário"** button
2. A new window or tab will open with Google's login screen

### Step 2: Sign In to Google

1. Enter your Google email address
2. Enter your password
3. If you have 2-factor authentication enabled, complete the verification

### Step 3: Grant Permissions

EnergyOS requests the following permissions:

- **View your calendars**: Read your calendar events
- **Create events**: Add events to your calendar
- **Modify events**: Update existing events
- **Delete events**: Remove events from your calendar

**Important**: These permissions are necessary for full sync functionality. You can review and revoke them anytime in your Google Account settings.

### Step 4: Authorize the Connection

1. Review the permissions requested
2. Click **"Permitir"** (Allow) to authorize EnergyOS
3. You'll be redirected back to EnergyOS
4. The connection status should now show as **"Conectado"** (Connected)

### Step 5: Verify Connection

After connecting, you should see:

```
┌─────────────────────────────────────┐
│  📅 Google Calendar                 │
│  Sincronize seu fluxo               │
│                                     │
│  Status: Conectado ✓                │
│  Email: seu.email@gmail.com         │
│  Última sincronização: Agora        │
│                                     │
│  [Pausar Sincronização]             │
│  [Desconectar]                      │
└─────────────────────────────────────┘
```

---

## Managing Calendar Sync

### Sync Status Indicators

| Status | Meaning | Action |
|--------|---------|--------|
| **Conectado** | Calendar is connected and syncing | Events are being synced |
| **Pausado** | Sync is paused | Click "Retomar" to resume |
| **Desconectado** | Calendar is not connected | Click "Conectar" to connect |
| **Erro** | Sync encountered an error | Check troubleshooting section |

### Sync Frequency

- **Automatic**: EnergyOS syncs your calendar every 15 minutes
- **Manual**: Click the refresh icon to sync immediately
- **Real-time**: Changes in Google Calendar appear in EnergyOS within 15 minutes

### Pause Synchronization

To temporarily stop syncing without disconnecting:

1. Go to **Configurações** → **Integrações** → **Google Calendar**
2. Click **"Pausar Sincronização"** (Pause Sync)
3. Sync will stop, but your connection remains active
4. Click **"Retomar"** (Resume) to restart syncing

### Disconnect Calendar

To completely disconnect your Google Calendar:

1. Go to **Configurações** → **Integrações** → **Google Calendar**
2. Click **"Desconectar"** (Disconnect)
3. Confirm the action
4. Your calendar will no longer sync with EnergyOS

**Note**: Disconnecting does not delete any events. You can reconnect anytime.

### View Synced Events

To see your Google Calendar events in EnergyOS:

1. Navigate to **Planejador** (Planner)
2. Select your desired date range (day, week, month, or year view)
3. Google Calendar events appear alongside your EnergyOS tasks
4. Events show:
   - Event title
   - Start and end time
   - Calendar color
   - Event description (if available)

---

## Sync Features

### What Gets Synced

✅ **From Google Calendar to EnergyOS:**
- Event title
- Start and end time
- Event description
- Calendar color
- All-day events
- Recurring events
- Event location

✅ **From EnergyOS to Google Calendar:**
- Tasks marked as "Done" can be exported as events
- Event creation from EnergyOS tasks
- Event updates and modifications

### What Doesn't Sync

❌ **Not synced:**
- Attendees and guest information
- Event reminders and notifications
- Event attachments
- Event visibility (public/private)
- Event categories (only color is synced)

### Sync Behavior

**Automatic Sync:**
- Runs every 15 minutes
- Triggered when you open the Planner
- Triggered when you connect/disconnect
- Triggered when you pause/resume

**Conflict Resolution:**
- If an event is modified in both places, the most recent change wins
- EnergyOS timestamps are used as the source of truth
- Manual sync can be triggered to force an update

---

## Troubleshooting

### Connection Issues

#### "Erro ao conectar" (Connection Error)

**Possible Causes:**
- Google account not accessible
- Browser cookies disabled
- Pop-ups blocked
- Network connectivity issue

**Solutions:**
1. Clear your browser cookies and cache
2. Disable browser extensions (especially ad blockers)
3. Allow pop-ups for energyos.com
4. Try a different browser
5. Check your internet connection
6. Try again in a few minutes

#### "Permissão negada" (Permission Denied)

**Possible Causes:**
- You clicked "Deny" during authorization
- Your Google account has restricted third-party access
- Your organization blocks third-party integrations

**Solutions:**
1. Click "Desconectar" and try connecting again
2. Check your Google Account security settings
3. Ensure you're using a personal Google account (not restricted)
4. Contact your organization's IT if using a work account

### Sync Issues

#### Events Not Appearing

**Possible Causes:**
- Sync is paused
- Calendar is not connected
- Events are in a hidden calendar
- Sync hasn't run yet (up to 15 minutes)

**Solutions:**
1. Verify calendar is "Conectado" in settings
2. Check that sync is not "Pausado"
3. Click the refresh icon to sync immediately
4. Wait 15 minutes for automatic sync
5. Check that the calendar is visible in Google Calendar

#### Events Disappearing

**Possible Causes:**
- Calendar was disconnected
- Events were deleted in Google Calendar
- Sync was paused
- Calendar was hidden

**Solutions:**
1. Check Google Calendar directly
2. Verify calendar is still connected
3. Check if sync is paused
4. Restore deleted events from Google Calendar trash

#### Duplicate Events

**Possible Causes:**
- Event was created in both EnergyOS and Google Calendar
- Sync ran multiple times
- Browser cache issue

**Solutions:**
1. Delete the duplicate in Google Calendar
2. Clear browser cache
3. Disconnect and reconnect calendar
4. Wait for next sync cycle

### Performance Issues

#### Slow Sync

**Possible Causes:**
- Large number of events (1000+)
- Slow internet connection
- Server overload
- Browser performance issues

**Solutions:**
1. Check your internet speed
2. Close other browser tabs
3. Disable browser extensions
4. Try a different browser
5. Contact support if issue persists

#### High Battery Usage (Mobile)

**Possible Causes:**
- Sync running too frequently
- Background sync enabled
- Large calendar

**Solutions:**
1. Pause sync when not needed
2. Disable background sync in settings
3. Reduce calendar size by archiving old events
4. Use WiFi instead of mobile data

---

## FAQ

### General Questions

**Q: Is Google Calendar sync free?**
A: Yes, Google Calendar sync is included with all EnergyOS accounts. No additional cost.

**Q: Can I sync multiple Google Calendars?**
A: Currently, EnergyOS syncs your primary Google Calendar. Support for multiple calendars is planned for future releases.

**Q: Is my data secure?**
A: Yes. EnergyOS uses OAuth 2.0 for secure authentication. Your password is never stored. You can revoke access anytime in your Google Account settings.

**Q: Can I sync EnergyOS with other calendar apps?**
A: Currently, only Google Calendar is supported. Other integrations are planned.

### Technical Questions

**Q: How often does EnergyOS sync with Google Calendar?**
A: Automatic sync runs every 15 minutes. You can also manually sync by clicking the refresh icon.

**Q: What happens if I disconnect my calendar?**
A: Syncing stops, but no data is deleted. You can reconnect anytime. Events remain in both EnergyOS and Google Calendar.

**Q: Can I export EnergyOS events to Google Calendar?**
A: Yes. Tasks marked as "Done" can be exported as events. This feature is available in the Planner view.

**Q: What if I change my Google password?**
A: Your EnergyOS connection remains active. You don't need to reconnect unless you revoke access in your Google Account settings.

**Q: Can I sync events from Google Calendar to my EnergyOS tasks?**
A: Yes. Google Calendar events appear in the Planner view and can be referenced when creating tasks.

### Troubleshooting Questions

**Q: Why aren't my events syncing?**
A: Check that:
1. Calendar is "Conectado" (Connected)
2. Sync is not "Pausado" (Paused)
3. Your internet connection is active
4. The calendar is visible in Google Calendar
5. You have permission to access the calendar

**Q: How do I fix a sync error?**
A: Try these steps:
1. Refresh the page
2. Disconnect and reconnect the calendar
3. Clear your browser cache
4. Try a different browser
5. Contact support if the issue persists

**Q: Can I sync past events?**
A: Yes. EnergyOS syncs all events from your Google Calendar, including past events. However, only future events are displayed in the Planner by default.

**Q: What if I have a very large calendar?**
A: EnergyOS can handle calendars with thousands of events. However, sync may take longer. Consider archiving old events in Google Calendar to improve performance.

---

## Advanced Settings

### Sync Preferences

In **Configurações** → **Integrações** → **Google Calendar**, you can:

- **Enable/Disable Sync**: Toggle sync on or off
- **View Last Sync Time**: See when the last sync occurred
- **Manual Sync**: Click refresh to sync immediately
- **View Connected Email**: See which Google account is connected
- **Disconnect**: Remove the calendar connection

### Revoking Access

To revoke EnergyOS access to your Google Calendar:

1. Go to [myaccount.google.com/permissions](https://myaccount.google.com/permissions)
2. Find "EnergyOS" in the list of connected apps
3. Click on it and select "Remove access"
4. Confirm the action

**Note**: This will disconnect your calendar from EnergyOS immediately.

---

## Best Practices

### For Optimal Sync Performance

1. **Keep calendars organized**: Use calendar colors to distinguish different types of events
2. **Regular cleanup**: Archive or delete old events to keep your calendar manageable
3. **Consistent naming**: Use clear, descriptive event titles
4. **Avoid duplicates**: Don't create the same event in both EnergyOS and Google Calendar
5. **Check permissions**: Ensure you have edit access to your calendar

### For Data Security

1. **Review permissions**: Regularly check what permissions EnergyOS has
2. **Use strong passwords**: Protect your Google account with a strong password
3. **Enable 2FA**: Use two-factor authentication on your Google account
4. **Revoke when needed**: Disconnect the calendar if you no longer need sync
5. **Monitor activity**: Check your Google Account activity log periodically

### For Better Productivity

1. **Use calendar colors**: Assign colors to different types of events
2. **Set reminders**: Use Google Calendar reminders for important events
3. **Create recurring events**: Set up recurring events for regular activities
4. **Link tasks to events**: Reference calendar events when creating EnergyOS tasks
5. **Review regularly**: Check your calendar weekly to stay organized

---

## Support & Feedback

### Getting Help

If you encounter issues with Google Calendar sync:

1. **Check this guide**: Review the troubleshooting section
2. **Check FAQ**: Look for answers to common questions
3. **Contact support**: Email support@energyos.com with details about your issue
4. **Community forum**: Ask other users in the EnergyOS community

### Reporting Issues

When reporting a sync issue, please include:

- Your browser and version
- Your operating system
- Steps to reproduce the issue
- Screenshots or error messages
- Your timezone
- Number of events in your calendar

### Feature Requests

Have an idea for improving Google Calendar sync? We'd love to hear it!

- Email: feedback@energyos.com
- Community forum: [energyos.com/community](https://energyos.com/community)
- Feature request form: [energyos.com/features](https://energyos.com/features)

---

## Changelog

### Version 1.0 (Current)

- ✅ Google Calendar connection
- ✅ Event sync (15-minute intervals)
- ✅ Pause/resume sync
- ✅ Disconnect calendar
- ✅ View synced events in Planner
- ✅ Manual sync trigger

### Planned Features

- 🔄 Multiple calendar support
- 🔄 Event creation from EnergyOS to Google Calendar
- 🔄 Attendee and guest sync
- 🔄 Event reminder sync
- 🔄 Custom sync intervals
- 🔄 Selective calendar sync
- 🔄 Outlook and Apple Calendar support

---

## Additional Resources

### Google Calendar Help

- [Google Calendar Help Center](https://support.google.com/calendar)
- [Google Calendar Settings](https://calendar.google.com/calendar/u/0/r/settings)
- [Manage your Google Account](https://myaccount.google.com)

### EnergyOS Resources

- [EnergyOS Documentation](https://docs.energyos.com)
- [EnergyOS Community](https://community.energyos.com)
- [EnergyOS Blog](https://blog.energyos.com)

### OAuth & Security

- [OAuth 2.0 Explained](https://oauth.net/2/)
- [Google OAuth Documentation](https://developers.google.com/identity/protocols/oauth2)
- [Data Privacy FAQ](https://energyos.com/privacy)

---

## Version Information

- **Document Version**: 1.0
- **Last Updated**: 2024
- **EnergyOS Version**: 0.1.0+
- **Status**: Active

---

## License & Disclaimer

This guide is provided as-is for EnergyOS users. While we strive for accuracy, features and procedures may change. Always refer to the latest version of this guide for the most current information.

For the most up-to-date information, visit [energyos.com/docs](https://energyos.com/docs).

---

**Need help?** Contact support@energyos.com or visit our community forum at [community.energyos.com](https://community.energyos.com)
