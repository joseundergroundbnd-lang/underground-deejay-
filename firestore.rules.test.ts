import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = fs.existsSync(path.resolve('firestore.rules'))
  ? path.resolve('firestore.rules')
  : path.resolve('DRAFT_firestore.rules');
const blueprintPath = path.resolve('firebase-blueprint.json');

test('Dirty Dozen security invariants are explicitly enforced in Firestore rules and blueprint', () => {
  const rules = fs.readFileSync(rulesPath, 'utf-8');
  const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf-8'));

  // 1. Default deny catch-all at top
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);

  // 2. Email spoofing guard: admin check requires email_verified == true
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.match(rules, /joseundergroundbnd@gmail\.com/);

  // 3. Path ID poisoning guard
  assert.match(rules, /function isValidId\(id\)/);
  assert.ok(rules.includes("id.matches('^[a-zA-Z0-9_\\\\-]+$')"));

  // 4. Strict blueprint maxLengths synced into rules
  assert.equal(blueprint.entities.UserProfile.properties.displayName.maxLength, 120);
  assert.equal(blueprint.entities.SavedSession.properties.title.maxLength, 200);
  assert.match(rules, /data\.displayName\.size\(\) <= 120/);
  assert.match(rules, /data\.title\.size\(\) <= 200/);

  // 5. Shadow field protection (hasAll + hasOnly)
  assert.match(rules, /data\.keys\(\)\.hasAll\(/);
  assert.match(rules, /data\.keys\(\)\.hasOnly\(/);

  // 6. Action-based update with affectedKeys().hasOnly() + validation helper first
  assert.match(rules, /affectedKeys\(\)\.hasOnly\(/);

  // 7. Temporal integrity via request.time
  assert.match(rules, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rules, /incoming\(\)\.updatedAt == request\.time/);

  // 8. Total array guarding (max 120 tracks + map element type check)
  assert.match(rules, /data\.tracks is list/);
  assert.match(rules, /data\.tracks\.size\(\) <= 120/);
  assert.match(rules, /data\.tracks\[0\] is map/);

  // 9. Secure list query on saved_sessions (no blanket isSignedIn() list, zero get/exists in list)
  assert.match(rules, /allow list: if isVerifiedUser\(\) && \(resource\.data\.ownerId == request\.auth\.uid \|\| isBootstrappedAdmin\(\)\);/);

  // 10. PII isolation on users collection
  assert.match(rules, /allow list: if isBootstrappedAdmin\(\);/);

  // 11. Admins collection locked from all client writes
  assert.match(rules, /match \/admins\/\{adminUid\}\s*\{\s*allow read, write: if false;/);

  // 12. Relational parent check on saved_sessions create
  assert.match(rules, /exists\(\/databases\/\$\(database\)\/documents\/users\/\$\(request\.auth\.uid\)\)/);
});
