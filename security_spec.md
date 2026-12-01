# Security Specification — Underground DJ Community Firestore Rules

## 1. Data Invariants
1. **Verified Google Identity Required**: Every read and write on `/users/{userId}` and `/saved_sessions/{sessionId}` requires an authenticated user with `request.auth.token.email_verified == true`.
2. **PII Isolation**: `/users/{userId}` contains personal `email` and `displayName`. Non-owners cannot `get` or `list` other user documents; only the document owner (`uid == userId`) or the verified bootstrapped admin (`joseundergroundbnd@gmail.com` with `email_verified == true`) can read/list member profiles.
3. **Zero Privilege Escalation**: Users creating `/users/{userId}` must set `role == 'member'` and cannot modify `role`, `uid`, `email`, or `createdAt` on update. No client can write to `/admins/{adminUid}`.
4. **Relational Integrity (Master Gate)**: A `/saved_sessions/{sessionId}` document can only be created when `ownerId == request.auth.uid`, `id == sessionId`, and the parent user profile `/users/$(request.auth.uid)` exists.
5. **Temporal Integrity**: `createdAt`, `lastLoginAt`, and `updatedAt` must equal `request.time` on creation/update; `createdAt` is immutable after creation.
6. **Bounded Payloads & Anti-Resource-Poisoning**: Every document ID matches `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), every string enforces explicit `maxLength`, and `tracks` is bounded to `<= 120` native map items (never `JSON.stringify`).
7. **Secure List Queries**: `allow list` on `/saved_sessions` explicitly evaluates `resource.data.ownerId == request.auth.uid || isAdmin()`. `allow list` on `/users` is restricted solely to `isAdmin()`.

## 2. The "Dirty Dozen" Attack Payloads (All MUST fail with PERMISSION_DENIED)
1. **Unauthenticated Read**: `GET /users/uid_alice` with `auth == null`.
2. **Unverified Email Admin Spoof**: `LIST /users` with `auth.token.email == 'joseundergroundbnd@gmail.com'` and `auth.token.email_verified == false`.
3. **Cross-User PII Read**: `GET /users/uid_bob` signed in as verified `uid_alice`.
4. **Self-Assigned Admin Role**: `CREATE /users/uid_alice` with `{ role: 'admin', ... }`.
5. **Shadow Ghost Field on User Create**: `CREATE /users/uid_alice` including unexpected `{ isAdmin: true }`.
6. **Immutable Field Tampering on User Update**: `UPDATE /users/uid_alice` changing `createdAt` or `email` or `role`.
7. **ID Poisoning**: `CREATE /saved_sessions/../../etc/passwd` or 300-char session ID.
8. **Identity Spoofing on Session Create**: `CREATE /saved_sessions/sess_1` by `uid_alice` with `ownerId: 'uid_bob'`.
9. **Client-Forged Timestamp**: `CREATE /saved_sessions/sess_1` with client timestamp `createdAt != request.time`.
10. **Unbounded Track Array / Value Poisoning**: `CREATE /saved_sessions/sess_1` with `tracks: ['not-a-map']` or `tracks.size() > 120`.
11. **Cross-User Session Hijack / Update**: `UPDATE /saved_sessions/sess_bob` by `uid_alice` or changing `ownerId`.
12. **Client Write to Admins Collection**: `CREATE /admins/uid_alice` with `{ uid: 'uid_alice' }`.
