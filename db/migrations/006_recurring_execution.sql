-- Definitions and reservations are inert until a dispatcher is integrated.
-- Every occurrence has its own identity and can never reopen the template task.
CREATE TABLE recurrence_rules (
 organisation_id uuid NOT NULL,
 id uuid NOT NULL,
 template_task_id uuid NOT NULL,
 worker_id uuid NOT NULL,
 frequency text NOT NULL CHECK (frequency IN ('daily','weekly')),
 local_time text NOT NULL CHECK (local_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
 timezone text NOT NULL CHECK (length(timezone) BETWEEN 1 AND 100),
 weekday integer,
 enabled boolean NOT NULL DEFAULT false,
 next_due_at timestamptz NOT NULL,
 last_skipped_through timestamptz,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY (organisation_id,id),
 FOREIGN KEY (organisation_id,template_task_id) REFERENCES tasks(organisation_id,id),
 FOREIGN KEY (organisation_id,worker_id) REFERENCES agents(organisation_id,id),
 CHECK ((frequency='daily' AND weekday IS NULL) OR (frequency='weekly' AND weekday IS NOT NULL AND weekday BETWEEN 1 AND 7))
);
CREATE INDEX due_recurrence_rules ON recurrence_rules (organisation_id,next_due_at,id) WHERE enabled;
CREATE TABLE recurrence_occurrences (
 organisation_id uuid NOT NULL,
 id uuid NOT NULL,
 recurrence_id uuid NOT NULL,
 due_at timestamptz NOT NULL,
 state text NOT NULL DEFAULT 'reserved' CHECK (state IN ('reserved','linked','cancelled')),
 linked_task_id uuid,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY (organisation_id,id),
 UNIQUE (organisation_id,recurrence_id,due_at),
 UNIQUE (organisation_id,linked_task_id),
 FOREIGN KEY (organisation_id,recurrence_id) REFERENCES recurrence_rules(organisation_id,id),
 FOREIGN KEY (organisation_id,linked_task_id) REFERENCES tasks(organisation_id,id),
 CHECK ((state='linked')=(linked_task_id IS NOT NULL))
);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['recurrence_rules','recurrence_occurrences'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY tenant_scope ON %I USING (organisation_id = nullif(current_setting(''apiary.organisation_id'',true),'''')::uuid) WITH CHECK (organisation_id = nullif(current_setting(''apiary.organisation_id'',true),'''')::uuid)',t);
 END LOOP;
END $$;
