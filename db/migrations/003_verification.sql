ALTER TABLE tasks ADD COLUMN max_attempts integer NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 20);
CREATE TABLE task_dependencies (
 organisation_id uuid NOT NULL, task_id uuid NOT NULL, prerequisite_id uuid NOT NULL,
 PRIMARY KEY (organisation_id,task_id,prerequisite_id),
 CHECK (task_id <> prerequisite_id),
 FOREIGN KEY (organisation_id,task_id) REFERENCES tasks(organisation_id,id),
 FOREIGN KEY (organisation_id,prerequisite_id) REFERENCES tasks(organisation_id,id)
);
CREATE TABLE verifications (
 organisation_id uuid NOT NULL, attempt_id uuid NOT NULL, verifier_id uuid NOT NULL,
 accepted boolean NOT NULL, rationale text NOT NULL CHECK (length(trim(rationale))>0),
 verified_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (organisation_id,attempt_id),
 FOREIGN KEY (organisation_id,attempt_id) REFERENCES attempts(organisation_id,id),
 FOREIGN KEY (organisation_id,verifier_id) REFERENCES agents(organisation_id,id)
);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['task_dependencies','verifications'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY tenant_scope ON %I USING (organisation_id = nullif(current_setting(''apiary.organisation_id'',true),'''')::uuid) WITH CHECK (organisation_id = nullif(current_setting(''apiary.organisation_id'',true),'''')::uuid)',t);
 END LOOP;
END $$;
