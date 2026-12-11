// Daily and weekly wall-clock recurrence, independent of host timezone.
// DST gaps skip the nonexistent wall time; folds choose the first instant.
// No replay of earlier occurrences: a missed run is considered only within
// the explicit grace interval and the cursor always advances beyond now.
const DAY=86400000;
function formatter(timezone){
 if(typeof timezone!=='string'||!timezone||timezone.length>100)throw Error('An explicit IANA timezone is required');
 return new Intl.DateTimeFormat('en-GB',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
}
function parts(fmt,ms){
 return Object.fromEntries(fmt.formatToParts(ms).filter(p=>p.type!=='literal').map(p=>[p.type,Number(p.value)]));
}
function stamp(p){return Date.UTC(p.year,p.month-1,p.day,p.hour||0,p.minute||0,p.second||0);}
export function normalizeRecurrence(rule){
 if(!rule||!['daily','weekly'].includes(rule.frequency))throw Error('Frequency must be daily or weekly');
 if(typeof rule.time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(rule.time))throw Error('Time must be HH:MM');
 if(rule.frequency==='weekly'&&(!Number.isInteger(rule.weekday)||rule.weekday<1||rule.weekday>7))throw Error('Weekly recurrence requires ISO weekday 1–7');
 const fmt=formatter(rule.timezone);
 return {frequency:rule.frequency,time:rule.time,timezone:fmt.resolvedOptions().timeZone,weekday:rule.frequency==='weekly'?rule.weekday:null};
}
function instant(value){
 const t=value instanceof Date?value.getTime():typeof value==='number'?value:typeof value==='string'&&/(Z|[+-]\d\d:\d\d)$/i.test(value)?Date.parse(value):NaN;
 if(!Number.isFinite(t)||t<Date.UTC(2000,0,1)||t>=Date.UTC(2100,0,1))throw Error('An offset-aware instant in 2000–2099 is required');
 return t;
}
function wallCandidate(fmt,date,hour,minute){
 const target=Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate(),hour,minute);
 // Sample surrounding offsets, including both sides of any DST change.
 const offsets=new Set();
 for(let delta=-36;delta<=36;delta+=6){
  const sample=target+delta*3600000;
  offsets.add(stamp(parts(fmt,sample))-sample);
 }
 const matches=[];
 for(const offset of offsets){
  const candidate=target-offset;
  if(stamp(parts(fmt,candidate))===target)matches.push(candidate);
 }
 return matches.length?Math.min(...matches):null;
}
function nearby(rule,at,direction){
 rule=normalizeRecurrence(rule);
 const now=instant(at),fmt=formatter(rule.timezone),local=parts(fmt,now);
 const date=Date.UTC(local.year,local.month-1,local.day);
 const [hour,minute]=rule.time.split(':').map(Number);
 // Fifteen calendar days cover a skipped weekly occurrence at a DST gap.
 for(let i=0;i<16;i++){
  const d=new Date(date+direction*i*DAY);
  if(rule.frequency==='weekly'&&(d.getUTCDay()||7)!==rule.weekday)continue;
  const candidate=wallCandidate(fmt,d,hour,minute);
  if(candidate!==null&&(direction===1?candidate>now:candidate<=now))return new Date(candidate).toISOString();
 }
 throw Error('No matching recurrence in bounded calendar window');
}
export const nextOccurrence=(rule,after)=>nearby(rule,after,1);
export const latestOccurrence=(rule,at)=>nearby(rule,at,-1);
export function planOccurrence(rule,cursor,now,graceMs=300000){
 const start=instant(cursor),current=instant(now);
 if(!Number.isSafeInteger(graceMs)||graceMs<0||graceMs>3600000)throw Error('Invalid missed-run grace period');
 if(start>current)return {dueAt:null,nextDueAt:new Date(start).toISOString(),skipped:false};
 const latest=instant(latestOccurrence(rule,current));
 const dueAt=latest>=start&&current-latest<=graceMs?new Date(latest).toISOString():null;
 return {dueAt,nextDueAt:nextOccurrence(rule,current),skipped:!dueAt||latest>start};
}
