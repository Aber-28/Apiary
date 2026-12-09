// Home Assistant through its own MCP server: the address comes from the device, the token from the vault, and only after approval.
import assert from 'node:assert/strict';
import '../src/engine.js'; // load the engine first: secrets.js is one of its parts
import { mcpUrlFor, SecretMethods } from '../src/engine/secrets.js';
import { byId } from '../src/library.js';
import { envName } from '../src/vault.js';

const ha = byId('homeassistant'), cf = byId('cloudflare');
let n = 0; const check = (name, fn) => { fn(); n++; console.log('  ok', name); };

check('Home Assistant is an MCP connector on its own address', () => {
  assert.deepEqual(ha.mcp, { name: 'homeassistant', path: '/api/mcp' });
  assert.match(ha.blurb, /official MCP server/);
});
check('the MCP address follows the saved web address, http or https', () => {
  assert.equal(mcpUrlFor({ url: 'http://192.0.2.40:8123' }, ha), 'http://192.0.2.40:8123/api/mcp');
  assert.equal(mcpUrlFor({ url: 'https://ha.example.com' }, ha), 'https://ha.example.com/api/mcp');
  assert.equal(mcpUrlFor({ url: 'https://ha.example.com/some/page?x=1' }, ha), 'https://ha.example.com/api/mcp', 'only scheme and host are kept');
  assert.equal(mcpUrlFor({ url: '', address: '192.0.2.40', port: 8123 }, ha), 'http://192.0.2.40:8123/api/mcp', 'built from the address when no web address is saved');
  assert.equal(mcpUrlFor({ url: '', address: '' }, ha), '', 'nothing to connect to');
  assert.equal(mcpUrlFor({}, cf), 'https://mcp.cloudflare.com/mcp', 'fixed servers keep their own address');
});
check('the connector appears only for a login approved for this turn', () => {
  const items = [
    { name: 'Biancaneve', lib: 'homeassistant', secret: 'Biancaneve login', url: 'http://192.0.2.40:8123', address: '192.0.2.40', port: 8123 },
    { name: 'Cloudflare', lib: 'cloudflare', secret: 'Cloudflare login', url: 'https://api.cloudflare.com' },
  ];
  const me = { leases: new Map(), infra: { items } };
  const get = (agent) => SecretMethods.prototype._connectorsFor.call(me, agent);
  assert.deepEqual(get({ id: 'a1' }), {}, 'no approval, no connector');
  me.leases.set('a1', new Map([['Biancaneve login', 'llat-secret']]));
  const got = get({ id: 'a1' });
  assert.deepEqual(Object.keys(got), ['homeassistant']);
  assert.equal(got.homeassistant.url, 'http://192.0.2.40:8123/api/mcp');
  assert.equal(got.homeassistant.envVar, envName('Biancaneve login'));
  assert.ok(!JSON.stringify(got).includes('llat-secret'), 'the token itself never goes into the config');
});
console.log(`ha-mcp checks passed (${n})`);
