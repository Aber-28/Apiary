CREATE TABLE task_claims (
 organisation_id uuid NOT NULL,
 task_id uuid NOT NULL,
 attempt_id uuid NOT NULL,
 generation bigint NOT NULL CHECK (generation > 0),
 expires_at timestamptz NOT NULL,
 PRIMARY KEY (organisation_id,task_id),
 FOREIGN KEY (organisation_id,task_id) REFERENCES tasks(organisation_id,id),
 FOREIGN KEY (organisation_id,attempt_id) REFERENCES attempts(organisation_id,id)
);
ALTER TABLE attempts ADD CONSTRAINT attempt_claim_identity UNIQUE (organisation_id,task_id,id,generation);
ALTER TABLE task_claims ADD CONSTRAINT claim_attempt_identity FOREIGN KEY (organisation_id,task_id,attempt_id,generation) REFERENCES attempts(organisation_id,task_id,id,generation);
ALTER TABLE task_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_claims FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON task_claims USING (organisation_id = nullif(current_setting('apiary.organisation_id',true),'')::uuid) WITH CHECK (organisation_id = nullif(current_setting('apiary.organisation_id',true),'')::uuid);
