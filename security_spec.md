# Mudai Firestore Security Specification

## Collections & Access Matrix
1. `/users/{userId}`:
   - Owner-only `get`, `create`, `update`, `delete` (`request.auth.uid == userId`). `list` denied.
   - Supports Email/Password, Anonymous Guest, Google, and Apple authenticated users (`isSignedIn()`).
   - Fields: `username` (`''` or `^[a-z0-9_]{3,15}$`), `isAdFree` (bool), `cookieSupporter` (bool), `cookies` (int `0..1000000`), `lastUsernameChange` (timestamp or null), `unlockedChapters` (string list `<= 500`).
   - Enforces **7-day cooldown** on username changes: changing from a non-empty username requires `request.time >= existing().lastUsernameChange + duration.value(7, 'd')` and stamps `incoming().lastUsernameChange == request.time`.
2. `/usernames/{handle}`:
   - `get` allowed for any signed-in user to check handle availability (`^[a-z0-9_]{3,15}$`). `list` denied.
   - `create` allowed for signed-in owner (`incoming().uid == request.auth.uid`), `update` denied, `delete` owner-only.
3. `/global_chat/{messageId}`:
   - `get` allowed for signed-in users. `list` allowed for signed-in users ONLY with `request.query.limit <= 20` (Spark free-tier protection).
   - `create` allowed for signed-in users when `senderId == request.auth.uid`, valid 3–15 char `username`, `text` 1..200 chars, and `createdAt == request.time`.
   - `update` denied (immutable messages). `delete` sender-only.
4. `/dms/{roomId}` and `/dms/{roomId}/messages/{messageId}`:
   - `roomId` format: `{sortedUid1}_{sortedUid2}`.
   - Participant-only access strictly bound to `request.auth.uid` appearing in `roomId` and `participants`.
   - `list` strictly enforces `request.query.limit <= 25` on threads and `<= 20` on messages.
   - Messages enforce `senderId == request.auth.uid`, `recipientId != senderId`, `text` 1..200 chars, `createdAt == request.time`, `update` denied, `delete` sender-only.
5. `/users/{userId}/friends/{friendUid}`:
   - Owner-only `get`, `list` (with `resource.data.uid == request.auth.uid && request.query.limit <= 50`), `create`, `update`, `delete`.
   - Enforces `friendUid != userId`, valid 3–15 char `username`, and parent user root existence.
6. `/users/{userId}/library/{entryId}`, `/readingLogs/{logId}`, `/extensions/{extensionId}`, `/extensionStores/{storeId}`:
   - Strictly owner-only CRUD with full field validation and parent user root existence check.

## Key Threat Scenarios ("Dirty Dozen")
- **Unauthenticated read/write**: Blocked on every collection (default deny).
- **Duplicate username hijack**: `/usernames/{handle}` blocks `update` and only allows `create` when nonexistent.
- **Username spam / bypassing 7-day cooldown**: Rejected when `request.time < existing().lastUsernameChange + duration.value(7, 'd')`.
- **Excessive chat reads / Spark-plan quota drain**: `list` on `global_chat` and `dms/{roomId}/messages` rejected if `request.query.limit > 20` or unbounded; `dms` rejected if `> 25`; `friends` rejected if `> 50`.
- **Chat message spoofing / flooding / oversize text**: Blocked if `senderId != request.auth.uid`, `text.size() > 200`, or `createdAt != request.time`.
- **DM eavesdropping**: Non-participants attempting to read or write `dms/{uidA_uidB}/messages` are denied by `isDmParticipant(roomId)`.
- **Self-friending or cross-user friend tampering**: Blocked by `friendUid != userId` and `isOwner(userId)`.
- **Negative or overflow cookies**: Blocked by `cookies is int && cookies >= 0 && cookies <= 1000000`.
