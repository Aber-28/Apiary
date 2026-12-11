CREATE TABLE organisations (id uuid PRIMARY KEY, name text NOT NULL);
CREATE TABLE projects (organisation_id uuid NOT NULL REFERENCES organisations(id), id uuid NOT NULL, name text NOT NULL, PRIMARY KEY (organisation_id,id));
CREATE TABLE agents (organisation_id uuid NOT NULL REFERENCES organisations(id), id uuid NOT NULL, name text NOT NULL, PRIMARY KEY (organisation_id,id));
CREATE TABLE tasks (organisation_id uuid NOT NULL, id uuid NOT NULL, project_id uuid NOT NULL, title text NOT NULL, status text NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','running','blocked','done','failed')), PRIMARY KEY (organisation_id,id), FOREIGN KEY (organisation_id,project_id) REFERENCES projects(organisation_id,id));
CREATE TABLE attempts (organisation_id uuid NOT NULL, id uuid NOT NULL, task_id uuid NOT NULL, agent_id uuid NOT NULL, generation bigint NOT NULL CHECK (generation > 0), status text NOT NULL CHECK (status IN ('running','succeeded','failed','interrupted')), PRIMARY KEY (organisation_id,id), UNIQUE (organisation_id,task_id,generation), FOREIGN KEY (organisation_id,task_id) REFERENCES tasks(organisation_id,id), FOREIGN KEY (organisation_id,agent_id) REFERENCES agents(organisation_id,id));
CREATE TABLE evidence (organisation_id uuid NOT NULL, id uuid NOT NULL, attempt_id uuid NOT NULL, kind text NOT NULL, payload jsonb NOT NULL, PRIMARY KEY (organisation_id,id), FOREIGN KEY (organisation_id,attempt_id) REFERENCES attempts(organisation_id,id));
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['projects','agents','tasks','attempts','evidence'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY tenant_scope ON %I USING (organisation_id = nullif(current_setting(''apiary.organisation_id'',true),'''')::uuid) WITH CHECK (organisation_id = nullif(current_setting(''apiary.organisation_id'',true),'''')::uuid)',t);
 END LOOP;
END $$;
ALTER TABLE organisations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organisations FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON organisations USING (id = nullif(current_setting('apiary.organisation_id',true),'')::uuid) WITH CHECK (id = nullif(current_setting('apiary.organisation_id',true),'')::uuid);
