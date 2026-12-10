export const EXTRA_MONITORS = ['pbs','veeam','tailscale','prometheus','authentik','vaultwarden','nextcloud','jellyfin','frigate'];
export const PUBLIC_MONITORS = new Set(['vaultwarden','nextcloud','jellyfin']);
export const LOGIN_MONITORS = new Set(['esxi','vsphere','veeam']);

const finding = (key, summary) => ({ key, summary });
const hour = 3600000;
const label = value => String(value ?? '').replace(/[^a-zA-Z0-9._:/ -]/g,'').slice(0,80);

function array(value) {
  if (!Array.isArray(value)) throw Error('Unexpected connector response');
  return value;
}

function backupAge(times, hours, now) {
  const valid = times.filter(time => Number.isFinite(time) && time <= now);
  if (!valid.length) return [finding('backup-missing','No completed backup was found in the selected scope')];
  const newest = valid.reduce((latest,time) => Math.max(latest,time), 0);
  return now - newest > hours * hour ? [finding('backup-stale','The latest completed backup is older than ' + hours + ' hours')] : [];
}

export async function inspectConnector(type, monitor, credential, { get, request, now = Date.now() }) {
  const bearer = typeof credential === 'string' && credential ? { authorization:'Bearer ' + credential } : {};
  const read = (path, headers = bearer) => get(path, headers);
  if (type === 'pbs') {
    const headers = { authorization:'PBSAPIToken=' + credential };
    const [snapshots, tasks] = await Promise.all([
      read('/api2/json/admin/datastore/' + encodeURIComponent(monitor.scope) + '/snapshots',headers),
      read('/api2/json/nodes/localhost/tasks?limit=100',headers),
    ]);
    const results = backupAge(array(snapshots.data).map(s => Number(s['backup-time']) * 1000),monitor.maxAgeHours,now);
    if (array(tasks.data).some(task => /^(backup|syncjob|prune|verify)/i.test(task.worker_type || '') && task.status && task.status !== 'OK' && task.endtime * 1000 > now - monitor.maxAgeHours * hour))
      results.push(finding('backup-failed','Proxmox Backup Server recorded a failed backup or maintenance task in the monitoring window'));
    return results;
  }
  if (type === 'veeam') {
    const version = { 'x-api-version':monitor.scope };
    const body = new URLSearchParams({ grant_type:'password', username:credential.username, password:credential.password });
    const auth = await request('/api/oauth2/token',{ method:'POST', headers:{ ...version,'content-type':'application/x-www-form-urlencoded' },body });
    if (typeof auth.access_token !== 'string' || !auth.access_token) throw Error('Veeam did not return an access token');
    const { data } = await read('/api/v1/sessions?typeFilter=Backup&orderColumn=CreationTime&orderAsc=false&limit=100',{ ...version, authorization:'Bearer ' + auth.access_token });
    const sessions = array(data);
    const results = backupAge(sessions.filter(s => s.result?.result === 'Success').map(s => Date.parse(s.endTime)),monitor.maxAgeHours,now);
    if (sessions.some(s => s.result?.result === 'Failed' && Date.parse(s.endTime || s.creationTime) > now - monitor.maxAgeHours * hour))
      results.push(finding('backup-failed','Veeam recorded a failed backup session in the monitoring window'));
    return results;
  }
  if (type === 'tailscale') {
    const { devices } = await read('/api/v2/tailnet/' + encodeURIComponent(monitor.scope) + '/devices');
    return array(devices).filter(device => device.authorized === false || device.keyExpiryDisabled === false && Date.parse(device.expires) <= now + 7 * 24 * hour)
      .map(device => finding('device-review:' + label(device.id),'A Tailscale device needs authorization or has a key expiring within seven days (' + label(device.name) + ')'));
  }
  if (type === 'prometheus') {
    const [targets, alerts] = await Promise.all([read('/api/v1/query?query=' + encodeURIComponent('up == 0')),read('/api/v1/alerts')]);
    if (targets.status !== 'success' || alerts.status !== 'success') throw Error('Prometheus did not complete its query');
    return [
      ...array(targets.data?.result).map(target => {
        const name = label([target.metric?.job,target.metric?.instance].filter(Boolean).join('/'));
        return finding('target-down:' + name,'A Prometheus scrape target is down (' + name + ')');
      }),
      ...array(alerts.data?.alerts).filter(alert => alert.state === 'firing').map(alert => {
        const name = label(alert.labels?.alertname);
        return finding('alert-firing:' + name,'A Prometheus alert is firing (' + name + ')');
      }),
    ];
  }
  if (type === 'authentik') {
    const events = await read('/api/v3/events/events/?action=login_failed&ordering=-created&page_size=100');
    const count = array(events.results).filter(event => Date.parse(event.created) > now - hour).length;
    return count >= 5 ? [finding('failed-logins','Authentik reported at least five failed logins in the past hour')] : [];
  }
  if (type === 'vaultwarden') {
    await request('/alive',{ parse:'response' });
    return [];
  }
  if (type === 'nextcloud') {
    const state = await read('/status.php');
    if (typeof state.installed !== 'boolean') throw Error('Unexpected Nextcloud status response');
    return [
      ...(!state.installed ? [finding('unconfigured','Nextcloud setup is incomplete')] : []),
      ...(state.maintenance ? [finding('maintenance','Nextcloud is in maintenance mode')] : []),
      ...(state.needsDbUpgrade ? [finding('database-upgrade','Nextcloud requires a database upgrade')] : []),
    ];
  }
  if (type === 'jellyfin') {
    const state = await read('/System/Info/Public');
    if (typeof state.Version !== 'string') throw Error('Unexpected Jellyfin status response');
    return state.StartupWizardCompleted === false ? [finding('unconfigured','Jellyfin setup is incomplete')] : [];
  }
  if (type === 'frigate') {
    const state = await read('/api/stats');
    if (!state.cameras || typeof state.cameras !== 'object') throw Error('Unexpected Frigate stats response');
    return Object.entries(state.cameras).filter(([,camera]) => camera.camera_fps === 0)
      .map(([name]) => finding('camera-offline:' + label(name),'Frigate is receiving no frames from a camera (' + label(name) + ')'));
  }
  return null;
}

export function extraMonitorConfig(binding, body, url, invalid) {
  const type = binding.type;
  if (!EXTRA_MONITORS.includes(type)) return null;
  const scope = typeof body.scope === 'string' ? body.scope.trim() : '';
  if (type === 'tailscale' && (url.origin !== 'https://api.tailscale.com' || !/^[A-Za-z0-9@._-]{1,120}$/.test(scope) || scope === '.' || scope === '..')) throw invalid('Use https://api.tailscale.com and enter your tailnet name');
  if (type === 'pbs' && (!/^[A-Za-z0-9._-]{1,64}$/.test(scope) || scope === '.' || scope === '..')) throw invalid('Enter your Proxmox Backup Server datastore name');
  if (type === 'veeam' && !/^\d+\.\d+-rev\d+$/.test(scope)) throw invalid('Enter the Veeam API version supported by your server');
  if (['pbs','veeam'].includes(type)) {
    const maxAgeHours = body.maxAgeHours || 24;
    if (!Number.isSafeInteger(maxAgeHours) || maxAgeHours < 1 || maxAgeHours > 720) throw invalid('Enter a maximum backup age from 1 to 720 hours');
    return { ...binding, scope, maxAgeHours };
  }
  return { ...binding, ...(type === 'tailscale' ? { scope } : {}) };
}
