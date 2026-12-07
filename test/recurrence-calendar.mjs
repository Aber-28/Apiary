import assert from 'node:assert/strict';
import {test} from 'node:test';
import {nextOccurrence,latestOccurrence,planOccurrence,normalizeRecurrence} from '../db/recurrence-calendar.mjs';
const daily={frequency:'daily',time:'08:00',timezone:'Europe/Malta'};
test('daily and weekly wall-clock times are independent of host timezone',()=>{
 assert.equal(nextOccurrence(daily,'2026-12-07T06:59:59Z'),'2026-12-07T07:00:00.000Z');
 assert.equal(nextOccurrence(daily,'2026-12-07T07:00:00Z'),'2026-12-08T07:00:00.000Z');
 assert.equal(nextOccurrence(daily,'2027-07-01T04:00:00Z'),'2027-07-01T06:00:00.000Z');
 const weekly={...daily,frequency:'weekly',weekday:1};
 assert.equal(nextOccurrence(weekly,'2026-12-07T07:00:00Z'),'2026-12-14T07:00:00.000Z');
 assert.equal(latestOccurrence(weekly,'2026-12-13T23:59:00Z'),'2026-12-07T07:00:00.000Z');
 assert.equal(nextOccurrence({...daily,timezone:'Asia/Kolkata'},'2026-12-07T00:00:00Z'),'2026-12-07T02:30:00.000Z');
});
test('nonexistent spring time is skipped and repeated autumn time occurs only once',()=>{
 const rule={...daily,time:'02:30'};
 assert.equal(nextOccurrence(rule,'2027-03-27T23:00:00Z'),'2027-03-29T00:30:00.000Z');
 assert.equal(nextOccurrence({...rule,frequency:'weekly',weekday:7},'2027-03-27T23:00:00Z'),'2027-04-04T00:30:00.000Z');
 assert.equal(nextOccurrence(rule,'2027-10-30T23:00:00Z'),'2027-10-31T00:30:00.000Z');
 assert.equal(nextOccurrence(rule,'2027-10-31T00:30:00Z'),'2027-11-01T01:30:00.000Z');
 assert.equal(latestOccurrence(rule,'2027-10-31T01:31:00Z'),'2027-10-31T00:30:00.000Z');
});
test('missed occurrences never generate a backlog',()=>{
 const cursor='2026-12-07T07:00:00Z';
 assert.deepEqual(planOccurrence(daily,cursor,'2026-12-07T06:00:00Z'),{dueAt:null,nextDueAt:'2026-12-07T07:00:00.000Z',skipped:false});
 assert.deepEqual(planOccurrence(daily,cursor,'2026-12-10T07:02:00Z'),{dueAt:'2026-12-10T07:00:00.000Z',nextDueAt:'2026-12-11T07:00:00.000Z',skipped:true});
 assert.deepEqual(planOccurrence(daily,cursor,'2026-12-10T07:06:00Z'),{dueAt:null,nextDueAt:'2026-12-11T07:00:00.000Z',skipped:true});
 assert.deepEqual(planOccurrence(daily,cursor,'2026-12-07T07:00:00Z'),{dueAt:'2026-12-07T07:00:00.000Z',nextDueAt:'2026-12-08T07:00:00.000Z',skipped:false});
});
test('invalid input fails closed',()=>{
 assert.throws(()=>normalizeRecurrence({...daily,timezone:'Not/AZone'}));
 assert.throws(()=>normalizeRecurrence({...daily,time:'25:00'}));
 assert.throws(()=>normalizeRecurrence({...daily,frequency:'weekly',weekday:0}));
 assert.throws(()=>nextOccurrence(daily,'2026-12-07T07:00:00'));
 assert.throws(()=>planOccurrence(daily,'2026-12-07T07:00:00Z','2026-12-07T07:00:00Z',-1));
});
