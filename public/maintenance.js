export function maintenancePanel({ h, api, id }) {
  const box = h('div', {}, h('p', { role: 'status' }, 'Loading maintenance plan…'));
  const endpoint = '/api/projects/' + id + '/maintenance';

  const draw = ({ candidates, plan, stage }) => {
    const error = h('p', { role: 'alert' });
    const cadence = h('select', {}, ...['daily', 'weekly'].map(value => h('option', {
      value, selected: value === (plan?.cadence || 'daily'),
    }, value === 'daily' ? 'Daily' : 'Weekly')));
    const checks = candidates.map(candidate => {
      const field = h('input', { type: 'checkbox', checked: plan ? plan.selected.includes(candidate.id) : candidate.suggested });
      return { id: candidate.id, field, row: h('label', { class: 'check' }, field, candidate.name + ' · ' + candidate.label) };
    });
    let busy = false;
    const save = async body => {
      if (busy) return;
      busy = true;
      error.textContent = '';
      try { draw(await api(endpoint, 'PUT', body)); }
      catch (err) { error.textContent = err.message; }
      finally { busy = false; }
    };
    const time = stamp => new Date(stamp).toLocaleString();
    const status = plan?.enabled && stage === 'maintenance' ? 'Enabled' : plan?.enabled ? 'Waiting for Maintenance stage' : 'Paused';
    box.replaceChildren(h('h2', {}, 'Maintenance'),
      h('p', { class: 'hint' }, 'Choose the connected resources and checks for this project. Apiary creates follow-up tasks for findings.'),
      stage !== 'maintenance' ? h('p', {}, 'Move the project to Maintenance to enable scheduled checks.') : null,
      candidates.length ? h('div', { class: 'card' }, h('h3', {}, 'Suggested checks'),
        checks.map(check => check.row),
        h('label', { class: 'f' }, 'Check frequency', cadence),
        h('div', { class: 'formrow' },
          h('button', { class: 'btn primary', disabled: stage !== 'maintenance', onclick: () => save({
            enabled: true, cadence: cadence.value, selected: checks.filter(check => check.field.checked).map(check => check.id),
          }) }, 'Approve and enable checks'),
          plan?.enabled ? h('button', { class: 'btn', onclick: () => save({ enabled: false }) }, 'Pause checks') : null))
        : h('p', {}, 'Add a website or a device with a service health check under ', h('a', { href: '#/infrastructure' }, 'Infrastructure'), '.'),
      plan ? h('div', { class: 'card', style: 'margin-top:12px' },
        h('p', {}, status),
        plan.enabled && stage === 'maintenance' ? h('p', {}, 'Next due ', time(plan.nextDue)) : null,
        plan.lastRun ? h('p', {}, 'Last run ', time(plan.lastRun.at), ' · ', plan.lastRun.checked, ' checks · ', plan.lastRun.findings,
          ' findings · ', plan.lastRun.created, ' new tasks') : null,
        plan.enabled && !candidates.length ? h('button', { class: 'btn', onclick: () => save({ enabled: false }) }, 'Pause checks') : null,
        h('button', { class: 'btn', onclick: load }, 'Refresh maintenance status')) : null,
      error);
  };
  const load = () => api(endpoint).then(draw).catch(err => box.replaceChildren(h('p', { role: 'alert' }, err.message)));
  load();
  return box;
}
