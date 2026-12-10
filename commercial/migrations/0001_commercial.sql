-- R7 local-only initial schema. No operational workspace or shipping fields.
PRAGMA foreign_keys = ON;
CREATE TABLE accounts (
 id TEXT PRIMARY KEY CHECK(length(id)=36),
 issuer TEXT NOT NULL CHECK(issuer='https://accounts.google.com'),
 subject TEXT NOT NULL CHECK(length(subject) BETWEEN 1 AND 255),
 email TEXT CHECK(email IS NULL OR length(email)<=254),
 disabled INTEGER NOT NULL DEFAULT 0 CHECK(disabled IN(0,1)),
 created_at INTEGER NOT NULL CHECK(created_at>=0),
 UNIQUE(issuer,subject)
) STRICT;
CREATE TABLE memberships (
 account_id TEXT PRIMARY KEY REFERENCES accounts(id),
 status TEXT NOT NULL DEFAULT 'inactive' CHECK(status IN('inactive','active','suspended')),
 paid_through INTEGER NOT NULL DEFAULT 0 CHECK(paid_through>=0 AND paid_through<=253402300799),
 revision INTEGER NOT NULL DEFAULT 0 CHECK(revision>=0),
 CHECK(status!='inactive' OR paid_through=0)
) STRICT;
CREATE TRIGGER initial_membership AFTER INSERT ON accounts BEGIN
 INSERT INTO memberships(account_id) VALUES(NEW.id);
END;
CREATE TABLE admin_roles (
 account_id TEXT PRIMARY KEY REFERENCES accounts(id),
 active INTEGER NOT NULL CHECK(active IN(0,1))
) STRICT;
CREATE TABLE sessions (
 token_hash TEXT PRIMARY KEY CHECK(length(token_hash)=64),
 account_id TEXT NOT NULL REFERENCES accounts(id),
 generation TEXT NOT NULL CHECK(length(generation) BETWEEN 1 AND 128),
 issued_at INTEGER NOT NULL CHECK(issued_at>=0),
 expires_at INTEGER NOT NULL CHECK(expires_at>issued_at),
 last_seen INTEGER NOT NULL CHECK(last_seen>=issued_at AND last_seen<expires_at),
 verified_auth_at INTEGER CHECK(verified_auth_at IS NULL OR verified_auth_at<=issued_at+60),
 revoked_at INTEGER CHECK(revoked_at IS NULL OR revoked_at>=issued_at)
) STRICT;
CREATE INDEX sessions_account ON sessions(account_id);
CREATE INDEX sessions_expiry ON sessions(expires_at);
CREATE TABLE auth_challenges (
 state_hash TEXT PRIMARY KEY CHECK(length(state_hash)=64),
 browser_hash TEXT NOT NULL CHECK(length(browser_hash)=64),
 nonce TEXT NOT NULL,
 verifier_ciphertext TEXT NOT NULL,
 generation TEXT NOT NULL,
 expires_at INTEGER NOT NULL CHECK(expires_at>=0)
) STRICT;
CREATE INDEX challenges_expiry ON auth_challenges(expires_at);
CREATE TABLE membership_previews (
 id TEXT PRIMARY KEY CHECK(length(id)=36),
 actor TEXT NOT NULL REFERENCES accounts(id),
 target TEXT NOT NULL REFERENCES accounts(id),
 token_hash TEXT NOT NULL CHECK(length(token_hash)=64),
 generation TEXT NOT NULL,
 action TEXT NOT NULL CHECK(action IN('extend','suspend','reinstate')),
 term TEXT CHECK(term IN('30d','12m')),
 payment_reference TEXT CHECK(payment_reference IS NULL OR length(payment_reference) BETWEEN 5 AND 100),
 reason TEXT NOT NULL CHECK(reason IN('verified-payment','owner-suspension','owner-reinstatement')),
 expected_revision INTEGER NOT NULL CHECK(expected_revision>=0),
 old_status TEXT NOT NULL CHECK(old_status IN('inactive','active','suspended')),
 old_expiry INTEGER NOT NULL CHECK(old_expiry>=0),
 new_status TEXT NOT NULL CHECK(new_status IN('active','suspended')),
 new_expiry INTEGER NOT NULL CHECK(new_expiry>=0 AND new_expiry<=253402300799),
 basis INTEGER NOT NULL CHECK(basis>=0),
 expires_at INTEGER NOT NULL CHECK(expires_at=basis+120),
 CHECK((action='extend' AND term IS NOT NULL AND payment_reference IS NOT NULL AND reason='verified-payment') OR
       (action='suspend' AND term IS NULL AND payment_reference IS NULL AND reason='owner-suspension') OR
       (action='reinstate' AND term IS NULL AND payment_reference IS NULL AND reason='owner-reinstatement'))
) STRICT;
CREATE INDEX previews_expiry ON membership_previews(expires_at);
CREATE TABLE membership_ops (
 operation_id TEXT PRIMARY KEY CHECK(length(operation_id)=36),
 preview_id TEXT NOT NULL UNIQUE CHECK(length(preview_id)=36),
 actor TEXT NOT NULL REFERENCES accounts(id),
 target TEXT NOT NULL REFERENCES accounts(id),
 action TEXT NOT NULL CHECK(action IN('extend','suspend','reinstate')),
 term TEXT CHECK(term IN('30d','12m')),
 payment_reference TEXT UNIQUE,
 reason TEXT NOT NULL CHECK(reason IN('verified-payment','owner-suspension','owner-reinstatement')),
 previous_revision INTEGER NOT NULL CHECK(previous_revision>=0),
 new_revision INTEGER NOT NULL CHECK(new_revision=previous_revision+1),
 previous_status TEXT NOT NULL CHECK(previous_status IN('inactive','active','suspended')),
 new_status TEXT NOT NULL CHECK(new_status IN('active','suspended')),
 previous_expiry INTEGER NOT NULL CHECK(previous_expiry>=0),
 new_expiry INTEGER NOT NULL CHECK(new_expiry>=0),
 committed_at INTEGER NOT NULL CHECK(committed_at>=0),
 CHECK((action='extend' AND term IS NOT NULL AND payment_reference IS NOT NULL AND reason='verified-payment') OR
       (action='suspend' AND term IS NULL AND payment_reference IS NULL AND reason='owner-suspension') OR
       (action='reinstate' AND term IS NULL AND payment_reference IS NULL AND reason='owner-reinstatement'))
) STRICT;
CREATE INDEX ops_target_revision ON membership_ops(target,new_revision);
CREATE TRIGGER immutable_ops_update BEFORE UPDATE ON membership_ops BEGIN
 SELECT RAISE(ABORT,'immutable_receipt');
END;
CREATE TRIGGER immutable_ops_delete BEFORE DELETE ON membership_ops BEGIN
 SELECT RAISE(ABORT,'immutable_receipt');
END;
-- The command inbox is transient: successful command inserts leave no credential
-- identifier in durable audit. No separate check-then-write transaction.
CREATE TABLE membership_commands (
 operation_id TEXT PRIMARY KEY CHECK(length(operation_id)=36),
 preview_id TEXT NOT NULL CHECK(length(preview_id)=36),
 token_hash TEXT NOT NULL CHECK(length(token_hash)=64),
 generation TEXT NOT NULL
) STRICT;
CREATE TRIGGER apply_membership_command AFTER INSERT ON membership_commands BEGIN
 SELECT CASE WHEN NOT EXISTS (
  SELECT 1 FROM membership_previews p
  JOIN sessions s ON s.token_hash=NEW.token_hash AND s.account_id=p.actor
  JOIN accounts a ON a.id=p.actor AND a.disabled=0
  JOIN accounts t ON t.id=p.target AND t.disabled=0
  JOIN admin_roles r ON r.account_id=p.actor AND r.active=1
  JOIN memberships m ON m.account_id=p.target
  WHERE p.id=NEW.preview_id AND p.token_hash=NEW.token_hash
    AND p.generation=NEW.generation AND s.generation=NEW.generation
    AND s.revoked_at IS NULL AND s.expires_at>unixepoch()
    AND s.last_seen>unixepoch()-86400
    AND s.verified_auth_at BETWEEN unixepoch()-900 AND unixepoch()+60
    AND p.basis<=unixepoch() AND p.expires_at>unixepoch()
    AND m.revision=p.expected_revision AND m.status=p.old_status AND m.paid_through=p.old_expiry
    AND (
     (p.action='extend' AND p.new_expiry>max(p.basis,p.old_expiry)
       AND p.new_expiry>unixepoch()
       AND (p.term!='30d' OR p.new_expiry=max(p.basis,p.old_expiry)+2592000)
       AND p.new_status=CASE WHEN p.old_status='suspended' THEN 'suspended' ELSE 'active' END)
     OR (p.action='suspend' AND p.old_status='active' AND p.new_status='suspended' AND p.new_expiry=p.old_expiry)
     OR (p.action='reinstate' AND p.old_status='suspended' AND p.old_expiry>unixepoch() AND p.new_status='active' AND p.new_expiry=p.old_expiry)
    )
 ) THEN RAISE(ABORT,'membership_guard') END;
 INSERT INTO membership_ops(operation_id,preview_id,actor,target,action,term,payment_reference,reason,previous_revision,new_revision,previous_status,new_status,previous_expiry,new_expiry,committed_at)
 SELECT NEW.operation_id,p.id,p.actor,p.target,p.action,p.term,p.payment_reference,p.reason,p.expected_revision,p.expected_revision+1,p.old_status,p.new_status,p.old_expiry,p.new_expiry,unixepoch()
 FROM membership_previews p WHERE p.id=NEW.preview_id;
 SELECT CASE WHEN changes()!=1 THEN RAISE(ABORT,'receipt_count') END;
 UPDATE memberships SET status=(SELECT new_status FROM membership_previews WHERE id=NEW.preview_id),
  paid_through=(SELECT new_expiry FROM membership_previews WHERE id=NEW.preview_id),
  revision=revision+1
 WHERE account_id=(SELECT target FROM membership_previews WHERE id=NEW.preview_id)
  AND revision=(SELECT expected_revision FROM membership_previews WHERE id=NEW.preview_id);
 SELECT CASE WHEN changes()!=1 THEN RAISE(ABORT,'revision_count') END;
 DELETE FROM membership_commands WHERE operation_id=NEW.operation_id;
END;
