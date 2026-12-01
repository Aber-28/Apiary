// Team meetings: everyone reports, everyone hears the others, and the minutes are saved.
// These are Engine methods (they use `this` the same way); engine.js adds them to the Engine with useMethods().
import * as orgfiles from '../orgfiles.js';
import { httpErr } from '../engine.js';

export class MeetingMethods {
  // ---------- team meetings ----------
  // Everyone reports what they did, then everyone hears everyone else's report. Minutes are saved as Markdown.
  async runMeeting(rootId, { since } = {}) {
    const root = this.agents[rootId];
    if (!root) throw httpErr(404, 'No such project');
    const people = [root, ...this._roster(root)];
    if (people.length < 2) throw httpErr(409, 'A meeting needs at least two people on the team');
    const from = { id: 'meeting', name: 'Team meeting' };
    const now = new Date(), date = now.toLocaleDateString('en-CA');
    since = since || Math.max(this.meeting.last || 0, Date.now() - 7 * 86400000);
    const label = (a) => `${a.name}${a.title ? ` (${a.title})` : ''}`;
    const ask = (a, text) => this.send(a.id, text, from).then((t) => (t || '').trim() || '(no update)', (e) => `(no update: ${e.message})`);
    const upd = await Promise.all(people.map((a) => {
      const mine = this.memory.items.filter((m) => m.kind === 'episode' && m.agent === this._mkey(a) && m.ts >= since).slice(-8).map((m) => `- ${new Date(m.ts).toLocaleString()}: ${m.text.slice(0, 220)}`).join('\n');
      return ask(a, `TEAM MEETING, update round (${date}). Tell the team in 3 to 6 short lines: what you did since ${new Date(since).toLocaleString()}, anything others must know (changes you made, decisions, risks), and anything you are blocked on or need from someone. Do not start new work and do not use apiary-send, apiary-assign or apiary-spawn.\n\nWhat Apiary recorded for you in that time:\n${mine || '(nothing recorded)'}`);
    }));
    const report = people.map((a, i) => `### ${label(a)}\n${upd[i]}`).join('\n\n');
    const replies = await Promise.all(people.map((a) => ask(a, `TEAM MEETING, everyone's updates (${date}):\n\n${report}\n\nIn 1 to 3 lines: what affects your work, any conflict or gap you can see, and any follow-up you will take. If nothing, say "Noted."`)));
    const follow = people.map((a, i) => `- **${label(a)}**: ${replies[i].replace(/\s+/g, ' ')}`).join('\n');
    const md = `# Team meeting, ${date}\n\n${root.kind === 'general' ? 'Organisation' : `Project: ${root.name}`}\n\n## Updates\n\n${report}\n\n## Reactions and follow-ups\n\n${follow}\n`;
    const file = orgfiles.writeMinutes(this._scope(root), date, this._redact(md));
    this.memory.add({ kind: 'episode', agent: null, project: this._pkey(root), who: 'Team meeting', text: this._redact(`Team meeting ${date}. ${people.map((a, i) => `${a.name}: ${upd[i].replace(/\s+/g, ' ').slice(0, 160)}`).join(' | ')}`).slice(0, 1500) });
    return { file, date, scope: this._scope(root) };
  }
  // Called every minute by the server: holds the meeting when the chosen time has passed.
  async tickMeetings(now = new Date()) {
    const m = this.meeting;
    if (m.frequency === 'off') return null;
    const [hh, mm] = m.time.split(':').map(Number);
    const due = new Date(now); due.setHours(hh, mm, 0, 0);
    if (m.frequency === 'weekly') { due.setDate(due.getDate() - ((due.getDay() - m.weekday + 7) % 7)); }
    if (due > now) { if (m.frequency === 'daily') due.setDate(due.getDate() - 1); else due.setDate(due.getDate() - 7); }
    if ((m.last || 0) >= due.getTime()) return null;
    const since = m.last || due.getTime() - 86400000;
    this.store.data.settings.meeting = { ...m, last: now.getTime() }; this.store.save();
    const ran = [];
    for (const root of Object.values(this.agents).filter((a) => !a.parentId && this.stageOf(a) !== 'closed')) {
      if (this._roster(root).length < 1 || (root.kind !== 'general' && !this.memory.items.some((e) => e.project === this._pkey(root) && e.ts >= since))) continue;
      try { ran.push(await this.runMeeting(root.id, { since })); } catch (e) { this._log(root, `! team meeting failed: ${e.message}`); }
    }
    return ran;
  }
}
