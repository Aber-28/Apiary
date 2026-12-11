export async function vmRequestPage({ h, api, view, id, connect }) {
  const endpoint = '/api/proxmox/vm-requests/' + id;
  const panel = h('div', { class: 'card', style: 'max-width:680px' });
  view.replaceChildren(h('h1', {}, 'Create a Proxmox VM'), panel);

  const draw = data => {
    const alert = h('p', { role: 'alert' });
    if (data.state !== 'draft') {
      const check = h('button', { class: 'btn', onclick: async () => {
        check.disabled = true;
        try { draw(await api(endpoint + '/recheck', 'POST', {})); }
        catch (err) { alert.textContent = err.message; check.disabled = false; }
      } }, 'Check result');
      panel.replaceChildren(h('h2', {}, data.state === 'verified' ? 'VM created and verified' : data.state === 'failed' ? 'Proxmox task failed' : 'Awaiting verification'),
        h('p', {}, data.detail),
        h('p', {}, `${data.target.name} · ${data.config.node} · VM ${data.config.vmid} · ${data.config.name}`),
        data.state === 'pending' ? check : null, alert);
      return;
    }
    const brief = data.brief.message ? h('p', {}, data.brief.message) : null;
    if (!data.targets.length || data.vaultLocked) {
      panel.replaceChildren(brief, h('p', {}, data.vaultLocked ? 'Unlock the Secrets vault to load the Proxmox connection.'
        : 'Connect Proxmox with an API token to continue. This request is saved.'),
      data.vaultLocked ? h('a', { class: 'btn', href: '#/secrets' }, 'Open Secrets vault')
        : h('button', { class: 'btn primary', onclick: () => connect(load).catch(err => { alert.textContent = err.message; }) }, 'Connect Proxmox'),
      h('button', { class: 'btn', onclick: load }, 'Reload saved connections'), alert);
      return;
    }
    const target = h('select', {}, h('option', { value: '' }, 'Choose a Proxmox connection'), data.targets.map(item =>
      h('option', { value: item.id, selected: data.suggested === item.id }, item.name + ' · ' + item.origin)));
    const fields = h('div', {});
    let version = 0;
    const numberField = (value, min, max) => h('input', { type: 'number', min, max, value: value ?? '' });
    const name = h('input', { type: 'text', value: data.brief.name || '' });
    const cores = numberField(data.brief.cores, 1, 128);
    const memory = numberField(data.brief.memory, 128, 1048576);
    const vmid = numberField(data.brief.vmid, 100, 999999999);
    const loadNodes = async () => {
      const selected = target.value, current = ++version;
      alert.textContent = '';
      fields.replaceChildren();
      if (!selected) return;
      fields.replaceChildren(h('p', { role: 'status' }, 'Loading online nodes…'));
      try {
        const { target: host, nodes, nextId } = await api(endpoint + '/inventory?target=' + encodeURIComponent(selected));
        if (current !== version) return;
        if (!nodes.length) {
          fields.replaceChildren(h('p', {}, 'No online nodes were found for this connection.'));
          return;
        }
        const node = h('select', {}, nodes.length > 1 ? h('option', { value: '' }, 'Choose a node') : null,
          nodes.map(value => h('option', { value }, value)));
        vmid.value = data.brief.vmid || nextId;
        const submit = h('button', { class: 'btn primary', onclick: async () => {
          alert.textContent = '';
          if (!node.value || !name.value.trim() || !cores.value || !memory.value || !vmid.value) {
            alert.textContent = 'Complete the node, VM name, ID, CPU and memory settings.';
            return;
          }
          if (!confirm(`Create empty VM ${vmid.value} (${name.value.trim()}) on ${host.name}, node ${node.value}, with ${cores.value} cores and ${memory.value} MiB RAM?`)) return;
          submit.disabled = true;
          target.disabled = true;
          refresh.disabled = true;
          try {
            draw(await api(endpoint + '/submit', 'POST', {
              targetId: selected, reviewedOrigin: host.origin, reviewedName: host.name,
              node: node.value, name: name.value.trim(), vmid: Number(vmid.value), cores: Number(cores.value), memory: Number(memory.value),
            }));
          } catch (err) {
            alert.textContent = err.message;
            submit.disabled = false;
            target.disabled = false;
            refresh.disabled = false;
          }
        } }, 'Review and create VM');
        fields.replaceChildren(h('label', { class: 'f' }, 'Node', node), h('label', { class: 'f' }, 'VM name', name),
          h('label', { class: 'f' }, 'VM ID', vmid), h('label', { class: 'f' }, 'CPU cores', cores),
          h('label', { class: 'f' }, 'Memory in MiB', memory), submit);
      } catch (err) {
        if (current !== version) return;
        fields.replaceChildren();
        alert.textContent = err.message;
      }
    };
    const refresh = h('button', { class: 'btn', onclick: loadNodes }, 'Reload nodes');
    target.onchange = loadNodes;
    panel.replaceChildren(brief, h('p', { class: 'hint' }, 'This creates a stopped VM with CPU and memory. Add storage, networking and an operating system in Proxmox.'),
      h('label', { class: 'f' }, 'Proxmox connection', target), refresh, fields, alert);
    if (target.value) loadNodes();
  };
  const load = () => api(endpoint).then(draw).catch(err => panel.replaceChildren(h('p', { role: 'alert' }, err.message)));
  await load();
}
