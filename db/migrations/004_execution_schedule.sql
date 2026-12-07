-- One-shot durable execution intents. A dispatched intent is not task completion.
CREATE TABLE execution_schedule (
 organisation_id uuid NOT NULL,
 id uuid NOT NULL,
 task_id uuid NOT NULL,
 worker_id uuid NOT NULL,
 due_at timestamptz NOT NULL,
 state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','leased','dispatched','interrupted','cancelled')),
 lease_token uuid,
 lease_until timestamptz,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 finished_at timestamptz,
 PRIMARY KEY (organisation_id,id),
 FOREIGN KEY (organisation_id,task_id) REFERENCES tasks(organisation_id,id),
 FOREIGN KEY (organisation_id,worker_id) REFERENCES agents(organisation_id,id),
 CHECK ((state='leased')=(lease_token IS NOT NULL AND lease_until IS NOT NULL)),
 CHECK ((state IN ('dispatched','interrupted','cancelled'))=(finished_at IS NOT NULL))
);
CREATE UNIQUE INDEX one_active_execution_schedule ON execution_schedule (organisation_id,task_id) WHERE state IN ('queued','leased');
CREATE INDEX due_execution_schedule ON execution_schedule (organisation_id,due_at,id) WHERE state='queued';
ALTER TABLE execution_schedule ENABLE ROW LEVEL SECURITY;
ALTER TABLE execution_schedule FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON execution_schedule
 USING (organisation_id=nullif(current_setting('apiary.organisation_id',true),'')::uuid)
 WITH CHECK (organisation_id=nullif(current_setting('apiary.organisation_id',true),'')::uuid);
