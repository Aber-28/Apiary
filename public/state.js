// One way to say where a task is, everywhere in the app.
// Stored statuses (backburner, todo, inprogress, blocked, review, done) are mapped onto five plain groups.
export const GROUPS = [
  ['needs', 'Needs you', 'Waiting for your decision or answer'],
  ['working', 'Working', 'Someone is on it'],
  ['waiting', 'Waiting on another task', 'Cannot continue until something else is done'],
  ['todo', 'Not started', 'Ideas and tasks ready to begin'],
  ['done', 'Done', 'Finished'],
];
export const GROUP_LABEL = Object.fromEntries(GROUPS.map(([k, n]) => [k, n]));
// Names for the raw statuses when you move a task by hand (the same words as the groups).
export const MOVE = [['backburner', 'Not started: back burner'], ['todo', 'Not started: ready'], ['inprogress', 'Working'], ['blocked', 'Needs you (stuck)'], ['review', 'Needs you (review)'], ['done', 'Done']];

const open = (list) => (list || []).filter((x) => x && x.status !== 'done');

// Internal handoffs remain visible from their parent task. Keep orphaned work
// and open work with a closed parent visible on the main board.
export function boardTasks(tasks) {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  return tasks.filter((task) => {
    const parent = byId.get(task.parent);
    const automatic = task.source === 'system' || (task.source && task.source !== 'human' && task.labels?.includes('handover'));
    return !parent || !automatic || task.postgresLink || (parent.status === 'done' && task.status !== 'done');
  });
}

// taskState(task, { approvals }) -> { key, label, line }
// approvals: pending approvals (each may carry agentId) so a task whose agent is waiting for you counts as "Needs you".
export function taskState(t, { approvals = [] } = {}) {
  const approval = approvals.find((a) => a.status === 'pending' && (a.taskId ? a.taskId === t.id : t.assignee && a.agentId === t.assignee.id));
  if(t.postgresLink){
    if (t.postgresStatus === 'running' && approval?.taskId) return { key: 'needs', label: GROUP_LABEL.needs, line: `Approve: ${approval.title}` };
    const labels={
      pending:['needs','Preparing the PostgreSQL task; reopen to retry'],
      todo:t.postgresWaiting?['waiting','Waiting for '+t.postgresWaiting+' independently verified prerequisite(s)']:['todo','Ready for PostgreSQL execution'],
      running:['working','Execution running or awaiting lease recovery'],
      blocked:['needs','Execution report ready for independent review'],
      done:['done','Independently verified in PostgreSQL'],
      failed:['needs','Execution attempt limit reached']
    };
    const [key,line]=labels[t.postgresStatus]||['needs','Database status unavailable'];
    return {key,label:GROUP_LABEL[key],line};
  }
  const wait = open(t.dependsOn), kids = (t.waitingFor || []);
  if (t.status === 'done') return { key: 'done', label: GROUP_LABEL.done, line: t.closure || 'Finished' };
  if (t.status === 'blocked') return { key: 'needs', label: GROUP_LABEL.needs, line: t.help?.why ? firstSentence(t.help.why) : 'Stuck. It needs a decision from you' };
  if (t.status === 'review') return { key: 'needs', label: GROUP_LABEL.needs, line: 'Finished, ready for you to check' };
  if (approval) return { key: 'needs', label: GROUP_LABEL.needs, line: `Approve: ${approval.title || 'a request'}` };
  if (wait.length || kids.length) return { key: 'waiting', label: GROUP_LABEL.waiting, line: `Waiting on ${[...wait.map((x) => x.code), ...kids].join(', ')}` };
  if (t.status === 'inprogress') return { key: 'working', label: GROUP_LABEL.working, line: t.assignee?.name ? `${t.assignee.name} is working on it` : 'Working' };
  return { key: 'todo', label: GROUP_LABEL.todo, line: t.status === 'backburner' ? 'An idea for later' : t.autoStart ? 'Queued to start automatically' : 'Ready to start' };
}
const firstSentence = (s) => { const m = /^[^.!?\n]{8,140}[.!?]?/.exec(String(s).trim()); return m ? m[0] : String(s).slice(0, 120); };
