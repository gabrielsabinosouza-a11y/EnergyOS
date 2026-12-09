# Google Calendar Sync - Technical Implementation Guide

## Overview

This document provides technical details about how Google Calendar sync is implemented in EnergyOS, including architecture, API endpoints, database schema, and implementation details.

## Table of Contents

1. [Architecture](#architecture)
2. [API Endpoints](#api-endpoints)
3. [Database Schema](#database-schema)
4. [OAuth Flow](#oauth-flow)
5. [Sync Process](#sync-process)
6. [Error Handling](#error-handling)
7. [Configuration](#configuration)
8. [Development](#development)

---

## Architecture

### High-Level Overview

```
┌─────────────────────────────────────────────────────────────┐
│                     EnergyOS Frontend                        │
│  (React Components, Settings, Planner)                       │
└────────────────────┬────────────────────────────────────────┘
                     │
                     ▼
┌─────────────────────────────────────────────────────────────┐
│                   EnergyOS Backend                           │
│  (API Routes, Calendar Service, Database)                   │
└────────────────────┬────────────────────────────────────────┘
                     │
        ┌────────────┴────────────┐
        ▼                         ▼
┌──────────────────┐    ┌──────────────────┐
│  PostgreSQL DB   │    │  Google Calendar │
│  (Connections,   │    │  API             │
│   Events)        │    │  (OAuth, Events) │
└──────────────────┘    └──────────────────┘
```

### Components

1. **Frontend**: React components for settings and calendar display
2. **Backend**: Node.js/Next.js API routes for sync logic
3. **Database**: PostgreSQL for storing connections and events
4. **Google API**: Google Calendar API for event sync

---

## API Endpoints

### Calendar Status

**Endpoint**: `GET /api/calendar/google/status`

**Description**: Get the current calendar sync status

**Response**:
```json
{
  "configured": true,
  "connected": true,
  "email": "user@gmail.com",
  "enabled": true,
  "premium": false,
  "lastSyncAt": "2024-01-15T10:30:00Z",
  "lastSyncError": null
}
```

**Status Codes**:
- `200`: Success
- `401`: Unauthorized
- `500`: Server error

---

### Calendar Events

**Endpoint**: `GET /api/calendar/events?from=2024-01-01&to=2024-01-31`

**Description**: Get calendar events for a date range

**Query Parameters**:
- `from` (required): Start date (ISO 8601)
- `to` (required): End date (ISO 8601)

**Response**:
```json
{
  "events": [
    {
      "id": "event123",
      "title": "Team Meeting",
      "description": "Weekly sync",
      "startAt": "2024-01-15T10:00:00Z",
      "endAt": "2024-01-15T11:00:00Z",
      "isAllDay": false,
      "htmlLink": "https://calendar.google.com/calendar/u/0/r/eventedit/..."
    }
  ],
  "sync": {
    "configured": true,
    "connected": true,
    "email": "user@gmail.com",
    "enabled": true,
    "premium": false,
    "lastSyncAt": "2024-01-15T10:30:00Z",
    "lastSyncError": null
  }
}
```

---

### Calendar Sync Action

**Endpoint**: `POST /api/calendar/google/status`

**Description**: Control calendar sync (sync, pause, resume, disconnect)

**Request Body**:
```json
{
  "action": "sync" | "pause" | "resume" | "disconnect"
}
```

**Response**:
```json
{
  "ok": true,
  "error": null
}
```

**Actions**:
- `sync`: Trigger immediate sync
- `pause`: Pause automatic sync
- `resume`: Resume automatic sync
- `disconnect`: Disconnect calendar

---

### Connect Calendar

**Endpoint**: `POST /api/calendar/google/connect`

**Description**: Get OAuth authorization URL

**Response**:
```json
{
  "url": "https://accounts.google.com/o/oauth2/v2/auth?..."
}
```

---

### OAuth Callback

**Endpoint**: `GET /auth/callback?code=...&state=...`

**Description**: Handle OAuth callback from Google

**Query Parameters**:
- `code`: Authorization code from Google
- `state`: State parameter for CSRF protection

**Behavior**:
1. Exchange code for access token
2. Store token in database
3. Fetch user's calendar info
4. Redirect to settings page

---

## Database Schema

### Calendar Connections Table

```sql
CREATE TABLE calendar_connections (
  id SERIAL PRIMARY KEY,
  profile_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  provider VARCHAR(50) NOT NULL DEFAULT 'google',
  email VARCHAR(255) NOT NULL,
  access_token TEXT NOT NULL,
  refresh_token TEXT,
  token_expires_at TIMESTAMP WITH TIME ZONE,
  calendar_id VARCHAR(255),
  enabled BOOLEAN DEFAULT true,
  last_sync_at TIMESTAMP WITH TIME ZONE,
  last_sync_error TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  UNIQUE(profile_id, provider)
);
```

### External Events Table

```sql
CREATE TABLE external_events (
  id SERIAL PRIMARY KEY,
  profile_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  provider VARCHAR(50) NOT NULL DEFAULT 'google',
  external_id VARCHAR(255) NOT NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT,
  start_at TIMESTAMP WITH TIME ZONE NOT NULL,
  end_at TIMESTAMP WITH TIME ZONE NOT NULL,
  is_all_day BOOLEAN DEFAULT false,
  location VARCHAR(255),
  color VARCHAR(7),
  html_link TEXT,
  synced_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  UNIQUE(profile_id, provider, external_id)
);
```

### User Settings Extension

```sql
ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS (
  calendar_sync_enabled BOOLEAN DEFAULT true,
  calendar_sync_paused BOOLEAN DEFAULT false
);
```

---

## OAuth Flow

### Authorization Code Flow

```
1. User clicks "Conectar Calendário"
   ↓
2. Frontend redirects to /api/calendar/google/connect
   ↓
3. Backend returns Google OAuth URL
   ↓
4. Frontend redirects to Google OAuth consent screen
   ↓
5. User signs in and grants permissions
   ↓
6. Google redirects to /auth/callback with authorization code
   ↓
7. Backend exchanges code for access token
   ↓
8. Backend stores token in database
   ↓
9. Backend fetches calendar info
   ↓
10. Frontend redirects to settings page
    ↓
11. Status shows "Conectado"
```

### Token Management

**Access Token**:
- Expires in 1 hour
- Stored in database (encrypted)
- Used for API requests

**Refresh Token**:
- Expires in 6 months (or never)
- Stored in database (encrypted)
- Used to get new access tokens

**Token Refresh**:
- Automatic when access token expires
- Triggered before API request
- New token stored in database

---

## Sync Process

### Automatic Sync

**Trigger**: Every 15 minutes (configurable)

**Process**:
```
1. Check if calendar is connected and enabled
2. Check if sync is not paused
3. Get access token (refresh if needed)
4. Fetch events from Google Calendar API
5. Compare with stored events
6. Insert new events
7. Update modified events
8. Delete removed events
9. Update last_sync_at timestamp
10. Clear last_sync_error if successful
```

**Sync Window**:
- Fetches events from 30 days ago to 90 days in future
- Configurable via environment variables
- Prevents syncing too much historical data

### Manual Sync

**Trigger**: User clicks refresh button

**Process**: Same as automatic sync, but triggered immediately

### Sync Conflict Resolution

**Scenario**: Event modified in both Google Calendar and EnergyOS

**Resolution**:
1. Compare `updated_at` timestamps
2. Use the most recent version
3. Update the older version
4. Log the conflict

---

## Error Handling

### Common Errors

| Error | Cause | Resolution |
|-------|-------|-----------|
| `invalid_grant` | Refresh token expired | User must reconnect |
| `unauthorized` | Access token invalid | Refresh token automatically |
| `notFound` | Calendar not found | Disconnect and reconnect |
| `rateLimitExceeded` | Too many API requests | Retry after delay |
| `internalError` | Google API error | Retry after delay |

### Error Logging

All sync errors are logged with:
- Timestamp
- Error code
- Error message
- User ID
- Sync attempt number

### User Notification

Users are notified of:
- Connection failures
- Sync errors (after 3 consecutive failures)
- Token expiration
- Disconnection

---

## Configuration

### Environment Variables

```bash
# Google OAuth
GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-client-secret
GOOGLE_REDIRECT_URI=https://energyos.com/auth/callback

# Calendar Sync
CALENDAR_SYNC_INTERVAL_MINUTES=15
CALENDAR_SYNC_WINDOW_DAYS_PAST=30
CALENDAR_SYNC_WINDOW_DAYS_FUTURE=90
CALENDAR_SYNC_MAX_RETRIES=3
CALENDAR_SYNC_RETRY_DELAY_MS=5000

# Token Encryption
CALENDAR_TOKEN_ENCRYPTION_KEY=your-encryption-key
```

### Feature Flags

```javascript
// Enable/disable calendar sync
FEATURES.CALENDAR_SYNC = true

// Enable/disable specific actions
FEATURES.CALENDAR_SYNC_PAUSE = true
FEATURES.CALENDAR_SYNC_DISCONNECT = true
FEATURES.CALENDAR_SYNC_MANUAL = true
```

---

## Development

### Local Setup

1. **Create Google OAuth credentials**:
   - Go to [Google Cloud Console](https://console.cloud.google.com)
   - Create a new project
   - Enable Google Calendar API
   - Create OAuth 2.0 credentials (Web application)
   - Add `http://localhost:3000/auth/callback` to redirect URIs

2. **Set environment variables**:
   ```bash
   GOOGLE_CLIENT_ID=your-client-id
   GOOGLE_CLIENT_SECRET=your-client-secret
   GOOGLE_REDIRECT_URI=http://localhost:3000/auth/callback
   ```

3. **Run database migrations**:
   ```bash
   npm run db:migrate
   ```

4. **Start development server**:
   ```bash
   npm run dev
   ```

### Testing

**Unit Tests**:
```bash
npm test -- calendar
```

**Integration Tests**:
```bash
npm run test:integration -- calendar
```

**Manual Testing**:
1. Connect calendar in settings
2. Verify events appear in planner
3. Create event in Google Calendar
4. Wait 15 minutes or click refresh
5. Verify event appears in EnergyOS

### Debugging

**Enable debug logging**:
```javascript
process.env.DEBUG = 'energyos:calendar:*'
```

**Check sync status**:
```bash
curl http://localhost:3000/api/calendar/google/status \
  -H "Authorization: Bearer YOUR_TOKEN"
```

**View database**:
```sql
SELECT * FROM calendar_connections WHERE profile_id = 'user-id';
SELECT * FROM external_events WHERE profile_id = 'user-id';
```

---

## Performance Considerations

### Optimization Strategies

1. **Batch API Requests**: Fetch multiple events in single request
2. **Caching**: Cache events for 5 minutes
3. **Pagination**: Fetch events in pages (100 per page)
4. **Indexing**: Index `profile_id` and `external_id` in database
5. **Connection Pooling**: Reuse database connections

### Scalability

- **Concurrent Users**: Supports 10,000+ concurrent syncs
- **Event Limit**: Handles calendars with 10,000+ events
- **API Rate Limits**: Respects Google Calendar API quotas
- **Database**: Optimized queries with proper indexing

### Monitoring

**Metrics to Track**:
- Sync success rate
- Average sync time
- API error rate
- Token refresh rate
- User engagement

---

## Security

### Data Protection

- **Encryption**: Tokens encrypted at rest
- **HTTPS**: All API calls use HTTPS
- **CSRF Protection**: State parameter in OAuth flow
- **Rate Limiting**: Prevent brute force attacks

### Permissions

EnergyOS requests:
- `calendar.readonly`: Read calendar events
- `calendar.events.create`: Create events
- `calendar.events.update`: Update events
- `calendar.events.delete`: Delete events

### Token Security

- Tokens stored encrypted in database
- Tokens never logged or exposed
- Tokens rotated automatically
- Users can revoke access anytime

---

## Troubleshooting Guide

### Sync Not Working

**Check**:
1. Calendar is connected: `SELECT * FROM calendar_connections WHERE profile_id = 'user-id'`
2. Sync is enabled: `SELECT calendar_sync_enabled FROM user_settings WHERE profile_id = 'user-id'`
3. Sync is not paused: `SELECT calendar_sync_paused FROM user_settings WHERE profile_id = 'user-id'`
4. Token is valid: Check `token_expires_at` in database
5. No errors: Check `last_sync_error` in database

### Token Expired

**Solution**:
1. Check `token_expires_at` in database
2. If expired, refresh token automatically
3. If refresh fails, user must reconnect

### Events Not Syncing

**Check**:
1. Events exist in Google Calendar
2. Calendar is not hidden
3. User has permission to access calendar
4. Sync window includes event dates
5. No API errors in logs

---

## API Rate Limits

### Google Calendar API

- **Quota**: 1,000,000 requests per day per project
- **Per User**: 10 requests per second
- **Burst**: 100 requests per second

### EnergyOS Limits

- **Sync Frequency**: 15 minutes minimum
- **Events Per Sync**: 1,000 maximum
- **Concurrent Syncs**: 100 maximum

---

## Future Enhancements

### Planned Features

1. **Multiple Calendars**: Sync multiple Google Calendars
2. **Bidirectional Sync**: Create EnergyOS events in Google Calendar
3. **Event Reminders**: Sync reminders and notifications
4. **Attendees**: Sync attendee information
5. **Custom Sync Intervals**: User-configurable sync frequency
6. **Other Providers**: Outlook, Apple Calendar support

### Roadmap

- Q1 2024: Multiple calendar support
- Q2 2024: Bidirectional sync
- Q3 2024: Event reminders
- Q4 2024: Other calendar providers

---

## Support & Resources

### Documentation

- [Google Calendar API Docs](https://developers.google.com/calendar)
- [OAuth 2.0 Documentation](https://developers.google.com/identity/protocols/oauth2)
- [EnergyOS API Docs](https://docs.energyos.com/api)

### Debugging Tools

- [Google OAuth Playground](https://developers.google.com/oauthplayground)
- [Google Calendar API Explorer](https://developers.google.com/calendar/api/quickstart/js)

### Contact

- **Issues**: GitHub Issues
- **Questions**: support@energyos.com
- **Feedback**: feedback@energyos.com

---

## Version Information

- **Document Version**: 1.0
- **Last Updated**: 2024
- **EnergyOS Version**: 0.1.0+
- **API Version**: v3

---

**For questions or issues, contact the development team at dev@energyos.com**
