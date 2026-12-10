-- Local commercial identity lifecycle. Auth generation remains outside restored DB.
ALTER TABLE sessions ADD COLUMN browser_hash TEXT CHECK(browser_hash IS NULL OR length(browser_hash)=64);
ALTER TABLE sessions ADD COLUMN login_flow TEXT CHECK(login_flow IS NULL OR length(login_flow)=64);
CREATE INDEX sessions_browser ON sessions(browser_hash);
ALTER TABLE auth_challenges ADD COLUMN prior_token_hash TEXT CHECK(prior_token_hash IS NULL OR length(prior_token_hash)=64);
CREATE TABLE browser_flows (
 browser_hash TEXT PRIMARY KEY CHECK(length(browser_hash)=64),
 state_hash TEXT NOT NULL CHECK(length(state_hash)=64),
 generation TEXT NOT NULL,
 expires_at INTEGER NOT NULL,
 consumed INTEGER NOT NULL DEFAULT 0 CHECK(consumed IN(0,1))
) STRICT;
CREATE INDEX flows_expiry ON browser_flows(expires_at);
CREATE TABLE login_commands (
 state_hash TEXT PRIMARY KEY CHECK(length(state_hash)=64),
 browser_hash TEXT NOT NULL CHECK(length(browser_hash)=64),
 generation TEXT NOT NULL,
 token_hash TEXT NOT NULL CHECK(length(token_hash)=64),
 prior_token_hash TEXT,
 new_account TEXT NOT NULL CHECK(length(new_account)=36),
 subject TEXT NOT NULL CHECK(length(subject) BETWEEN 1 AND 255),
 email TEXT CHECK(email IS NULL OR length(email)<=254),
 verified_auth_at INTEGER
) STRICT;
CREATE TRIGGER issue_session AFTER INSERT ON login_commands BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM browser_flows f WHERE f.browser_hash=NEW.browser_hash
 AND f.state_hash=NEW.state_hash AND f.generation=NEW.generation AND f.consumed=1 AND f.expires_at>unixepoch())
 THEN RAISE(ABORT,'login_guard') END;
 INSERT INTO accounts(id,issuer,subject,email,created_at) VALUES(NEW.new_account,'https://accounts.google.com',NEW.subject,NEW.email,unixepoch())
 ON CONFLICT(issuer,subject) DO NOTHING;
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM accounts WHERE issuer='https://accounts.google.com' AND subject=NEW.subject AND disabled=0)
 THEN RAISE(ABORT,'account_disabled') END;
 UPDATE accounts SET email=NEW.email WHERE issuer='https://accounts.google.com' AND subject=NEW.subject AND disabled=0 AND NEW.email IS NOT NULL;
 UPDATE sessions SET revoked_at=unixepoch() WHERE (browser_hash=NEW.browser_hash OR token_hash=NEW.prior_token_hash) AND revoked_at IS NULL;
 INSERT INTO sessions(token_hash,account_id,generation,issued_at,expires_at,last_seen,verified_auth_at,browser_hash,login_flow)
 SELECT NEW.token_hash,id,NEW.generation,unixepoch(),unixepoch()+604800,unixepoch(),NEW.verified_auth_at,NEW.browser_hash,NEW.state_hash
 FROM accounts WHERE issuer='https://accounts.google.com' AND subject=NEW.subject AND disabled=0;
 SELECT CASE WHEN changes()!=1 THEN RAISE(ABORT,'session_count') END;
 DELETE FROM browser_flows WHERE browser_hash=NEW.browser_hash AND state_hash=NEW.state_hash;
 DELETE FROM login_commands WHERE state_hash=NEW.state_hash;
END;
