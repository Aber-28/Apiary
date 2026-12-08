import { isIP } from 'node:net';

const ipv4 = value => String(value||'').replace(/^::ffff:/i,'');
export function privateIPv4(value){
 const ip=ipv4(value);
 if(isIP(ip)!==4)return false;
 const [a,b]=ip.split('.').map(Number);
 return a===10||a===192&&b===168||a===172&&b>=16&&b<=31;
}
export function localAddress(value){return ['127.0.0.1','::1'].includes(ipv4(value));}
export function validFqdn(value){
 return typeof value==='string'&&value.length<=253&&value.includes('.')&&isIP(value)===0&&value.split('.').every(s=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s));
}
export function previewAccess(env){
 if(!env.APIARY_PREVIEW_DATABASE_URL)return null;
 const mode=env.APIARY_PREVIEW_ACCESS||'local';
 const host=env.APIARY_HOST||'127.0.0.1';
 const fqdn=env.APIARY_PREVIEW_FQDN||'';
 const proxy=env.APIARY_PREVIEW_PROXY_IP||'127.0.0.1';
 if(!['local','lan','fqdn'].includes(mode))throw Error('Invalid preview access mode');
 if(mode==='local'&&!['127.0.0.1','localhost','::1','[::1]'].includes(host))throw Error('Developer preview requires loopback access unless explicitly configured');
 if(mode==='lan'&&host!=='0.0.0.0')throw Error('LAN preview requires IPv4 listener');
 if(mode==='fqdn'&&(!validFqdn(fqdn)||!(proxy==='127.0.0.1'||privateIPv4(proxy))||host!==(proxy==='127.0.0.1'?'127.0.0.1':'0.0.0.0')))throw Error('Invalid preview FQDN or trusted proxy configuration');
 return {mode,fqdn,proxy};
}
export function previewSecure(config,req){
 if(req.socket.encrypted)return true;
 return config?.mode==='fqdn'&&ipv4(req.socket.remoteAddress)===config.proxy&&req.headers['x-forwarded-proto']==='https';
}
export function checkPreviewRequest(config,req,authExists){
 if(!config||config.mode==='local')return null;
 if(!authExists)return [503,'Remote preview requires an active sign-in account'];
 const source=ipv4(req.socket.remoteAddress),host=String(req.headers.host||'').replace(/:\d+$/,'').toLowerCase();
 const local=localAddress(source);
 const localHost=['127.0.0.1','localhost','[::1]'].includes(host);
 if(local&&localHost)return null;
 if(config.mode==='lan'){
  return (local||privateIPv4(source))&&privateIPv4(host)?null:[403,'Private LAN access only'];
 }
 if(source!==config.proxy||host!==config.fqdn||!previewSecure(config,req))return [403,'Use the configured HTTPS address through the trusted reverse proxy'];
 return null;
}

export function previewOriginMatches(config, req, origin) {
 if(origin.host!==req.headers.host)return false;
 return !config||origin.protocol===(previewSecure(config,req)?'https:':'http:');
}
