-- R7c security is activated only on a new isolated database by its trusted owner.
-- R7a/b original databases retain exactly their Google freshness guard; the
-- staging entry requires the irreversible marker and never falls back to Google.
CREATE TABLE staging_policy (
 id INTEGER PRIMARY KEY CHECK(id=1),
 origin TEXT NOT NULL CHECK(length(origin) BETWEEN 8 AND 512),
 rp_id TEXT NOT NULL CHECK(length(rp_id) BETWEEN 1 AND 253)
) STRICT;
CREATE TRIGGER staging_empty_database BEFORE INSERT ON staging_policy BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM accounts) OR EXISTS(SELECT 1 FROM sessions)
 THEN RAISE(ABORT,'staging_requires_empty_database') END;
END;
CREATE TRIGGER staging_policy_no_update BEFORE UPDATE ON staging_policy BEGIN SELECT RAISE(ABORT,'staging_policy_immutable'); END;
CREATE TRIGGER staging_policy_no_delete BEFORE DELETE ON staging_policy BEGIN SELECT RAISE(ABORT,'staging_policy_immutable'); END;
CREATE TABLE staging_audience (
 subject TEXT PRIMARY KEY CHECK(length(subject) BETWEEN 1 AND 255),
 enabled INTEGER NOT NULL CHECK(enabled IN(0,1))
) STRICT;
CREATE TRIGGER staging_audience_immutable BEFORE UPDATE OF subject ON staging_audience BEGIN SELECT RAISE(ABORT,'staging_subject_immutable'); END;
CREATE TRIGGER staging_audience_no_delete BEFORE DELETE ON staging_audience BEGIN SELECT RAISE(ABORT,'disable_audience_instead'); END;
CREATE TABLE staging_credentials (
 id TEXT PRIMARY KEY CHECK(length(id) BETWEEN 16 AND 512),
 account_id TEXT NOT NULL REFERENCES accounts(id),
 origin TEXT NOT NULL CHECK(length(origin) BETWEEN 8 AND 512),
 rp_id TEXT NOT NULL CHECK(length(rp_id) BETWEEN 1 AND 253),
 public_key TEXT NOT NULL CHECK(length(public_key) BETWEEN 16 AND 2048),
 counter INTEGER NOT NULL CHECK(counter BETWEEN 0 AND 4294967295),
 device_type TEXT NOT NULL CHECK(device_type IN('singleDevice','multiDevice')),
 backed_up INTEGER NOT NULL CHECK(backed_up IN(0,1)),
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN(0,1)),
 CHECK(device_type!='singleDevice' OR backed_up=0)
) STRICT;
CREATE INDEX staging_credentials_account ON staging_credentials(account_id,active);
CREATE TRIGGER staging_credential_immutable BEFORE UPDATE OF id,account_id,origin,rp_id,public_key,device_type ON staging_credentials BEGIN
 SELECT RAISE(ABORT,'credential_immutable');
END;
CREATE TRIGGER staging_credential_no_reactivate BEFORE UPDATE OF active ON staging_credentials WHEN OLD.active=0 AND NEW.active=1 BEGIN
 SELECT RAISE(ABORT,'credential_revoked');
END;
CREATE TRIGGER staging_credential_no_delete BEFORE DELETE ON staging_credentials BEGIN SELECT RAISE(ABORT,'revoke_credential_instead'); END;
CREATE TABLE staging_challenges (
 token_hash TEXT PRIMARY KEY REFERENCES sessions(token_hash),
 account_id TEXT NOT NULL REFERENCES accounts(id),
 generation TEXT NOT NULL,
 credential_id TEXT NOT NULL REFERENCES staging_credentials(id),
 challenge TEXT NOT NULL CHECK(length(challenge) BETWEEN 32 AND 128),
 expires_at INTEGER NOT NULL
) STRICT;
CREATE TABLE staging_proofs (
 token_hash TEXT PRIMARY KEY REFERENCES sessions(token_hash),
 account_id TEXT NOT NULL REFERENCES accounts(id),
 generation TEXT NOT NULL,
 credential_id TEXT NOT NULL REFERENCES staging_credentials(id),
 verified_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL CHECK(expires_at=verified_at+900)
) STRICT;
CREATE VIEW staging_live_admin AS
 SELECT s.token_hash,s.account_id,s.generation FROM sessions s
 JOIN accounts a ON a.id=s.account_id AND a.disabled=0
 JOIN admin_roles r ON r.account_id=a.id AND r.active=1
 JOIN staging_audience q ON q.subject=a.subject AND q.enabled=1
 JOIN staging_policy p ON p.id=1
 WHERE s.revoked_at IS NULL AND s.expires_at>unixepoch() AND s.last_seen>unixepoch()-86400;
CREATE VIEW staging_fresh_proof AS
 SELECT p.token_hash,p.account_id,p.generation,p.verified_at FROM staging_proofs p
 JOIN staging_live_admin a ON a.token_hash=p.token_hash AND a.account_id=p.account_id AND a.generation=p.generation
 JOIN staging_credentials c ON c.id=p.credential_id AND c.account_id=p.account_id AND c.active=1
 JOIN staging_policy policy ON policy.id=1 AND policy.origin=c.origin AND policy.rp_id=c.rp_id
 WHERE p.verified_at<=unixepoch() AND p.expires_at>unixepoch();
-- Only an already authenticated and cryptographically verified assertion may
-- create this command in the Worker; the SQL guards recheck all mutable authority.
CREATE TABLE staging_proof_commands (
 token_hash TEXT PRIMARY KEY,
 account_id TEXT NOT NULL,
 generation TEXT NOT NULL,
 credential_id TEXT NOT NULL,
 challenge TEXT NOT NULL,
 old_counter INTEGER NOT NULL,
 old_version INTEGER NOT NULL,
 new_counter INTEGER NOT NULL CHECK(new_counter BETWEEN 0 AND 4294967295),
 backed_up INTEGER NOT NULL CHECK(backed_up IN(0,1))
) STRICT;
CREATE TRIGGER staging_issue_proof AFTER INSERT ON staging_proof_commands BEGIN
 SELECT CASE WHEN NOT EXISTS(
  SELECT 1 FROM staging_live_admin a
  JOIN staging_challenges h ON h.token_hash=a.token_hash AND h.account_id=a.account_id AND h.generation=a.generation
  JOIN staging_credentials c ON c.id=h.credential_id AND c.account_id=a.account_id AND c.active=1
  JOIN staging_policy policy ON policy.id=1 AND policy.origin=c.origin AND policy.rp_id=c.rp_id
  WHERE a.token_hash=NEW.token_hash AND a.account_id=NEW.account_id AND a.generation=NEW.generation
    AND h.challenge=NEW.challenge AND h.credential_id=NEW.credential_id AND h.expires_at>unixepoch()
    AND c.counter=NEW.old_counter AND c.version=NEW.old_version
    AND ((c.counter=0 AND NEW.new_counter=0) OR NEW.new_counter>c.counter)
    AND (c.device_type!='singleDevice' OR NEW.backed_up=0)
 ) THEN RAISE(ABORT,'stepup_guard') END;
 UPDATE staging_credentials SET counter=NEW.new_counter,backed_up=NEW.backed_up,version=version+1
 WHERE id=NEW.credential_id AND version=NEW.old_version AND active=1;
 SELECT CASE WHEN changes()!=1 THEN RAISE(ABORT,'stepup_guard') END;
 INSERT INTO staging_proofs(token_hash,account_id,generation,credential_id,verified_at,expires_at)
 VALUES(NEW.token_hash,NEW.account_id,NEW.generation,NEW.credential_id,unixepoch(),unixepoch()+900)
 ON CONFLICT(token_hash) DO UPDATE SET account_id=excluded.account_id,generation=excluded.generation,credential_id=excluded.credential_id,verified_at=excluded.verified_at,expires_at=excluded.expires_at;
 DELETE FROM staging_challenges WHERE token_hash=NEW.token_hash AND challenge=NEW.challenge;
 SELECT CASE WHEN changes()!=1 THEN RAISE(ABORT,'stepup_guard') END;
 DELETE FROM staging_proof_commands WHERE token_hash=NEW.token_hash;
END;
-- Reject enrollment at the same atomic boundary as account creation/session issuance.
CREATE TRIGGER staging_login_audience BEFORE INSERT ON login_commands WHEN EXISTS(SELECT 1 FROM staging_policy) BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM staging_audience WHERE subject=NEW.subject AND enabled=1)
 THEN RAISE(ABORT,'login_guard') END;
END;
CREATE TRIGGER staging_audience_revoked AFTER UPDATE OF enabled ON staging_audience WHEN OLD.enabled!=NEW.enabled BEGIN
 UPDATE sessions SET revoked_at=unixepoch() WHERE account_id IN(SELECT id FROM accounts WHERE subject=NEW.subject) AND revoked_at IS NULL;
 DELETE FROM staging_proofs WHERE account_id IN(SELECT id FROM accounts WHERE subject=NEW.subject);
 DELETE FROM staging_challenges WHERE account_id IN(SELECT id FROM accounts WHERE subject=NEW.subject);
END;
CREATE TRIGGER staging_role_changed AFTER UPDATE OF active ON admin_roles WHEN OLD.active!=NEW.active AND EXISTS(SELECT 1 FROM staging_policy) BEGIN
 UPDATE sessions SET revoked_at=unixepoch() WHERE account_id=NEW.account_id AND revoked_at IS NULL;
 DELETE FROM staging_proofs WHERE account_id=NEW.account_id;
 DELETE FROM staging_challenges WHERE account_id=NEW.account_id;
END;
CREATE TRIGGER staging_role_removed AFTER DELETE ON admin_roles WHEN EXISTS(SELECT 1 FROM staging_policy) BEGIN
 UPDATE sessions SET revoked_at=unixepoch() WHERE account_id=OLD.account_id AND revoked_at IS NULL;
 DELETE FROM staging_proofs WHERE account_id=OLD.account_id;
 DELETE FROM staging_challenges WHERE account_id=OLD.account_id;
END;
CREATE TRIGGER staging_role_added AFTER INSERT ON admin_roles WHEN EXISTS(SELECT 1 FROM staging_policy) BEGIN
 UPDATE sessions SET revoked_at=unixepoch() WHERE account_id=NEW.account_id AND revoked_at IS NULL;
 DELETE FROM staging_proofs WHERE account_id=NEW.account_id;
 DELETE FROM staging_challenges WHERE account_id=NEW.account_id;
END;
CREATE TRIGGER staging_account_changed AFTER UPDATE OF disabled ON accounts WHEN OLD.disabled!=NEW.disabled AND EXISTS(SELECT 1 FROM staging_policy) BEGIN
 UPDATE sessions SET revoked_at=unixepoch() WHERE account_id=NEW.id AND revoked_at IS NULL;
 DELETE FROM staging_proofs WHERE account_id=NEW.id;
 DELETE FROM staging_challenges WHERE account_id=NEW.id;
END;
CREATE TRIGGER staging_credential_revoked AFTER UPDATE OF active ON staging_credentials WHEN OLD.active!=NEW.active BEGIN
 DELETE FROM staging_proofs WHERE credential_id=NEW.id;
 DELETE FROM staging_challenges WHERE credential_id=NEW.id;
END;
CREATE TRIGGER staging_session_revoked AFTER UPDATE OF revoked_at ON sessions WHEN NEW.revoked_at IS NOT NULL BEGIN
 DELETE FROM staging_proofs WHERE token_hash=NEW.token_hash;
 DELETE FROM staging_challenges WHERE token_hash=NEW.token_hash;
END;
DROP TRIGGER apply_membership_command;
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
    AND (
      (NOT EXISTS(SELECT 1 FROM staging_policy) AND s.verified_auth_at BETWEEN unixepoch()-900 AND unixepoch()+60)
      OR EXISTS(SELECT 1 FROM staging_fresh_proof f WHERE f.token_hash=s.token_hash AND f.account_id=p.actor AND f.generation=NEW.generation)
    )
    AND (NOT EXISTS(SELECT 1 FROM staging_policy) OR EXISTS(
      SELECT 1 FROM staging_audience q WHERE q.subject=t.subject AND q.enabled=1
    ))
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
