import { scrub } from './templates.js';
import { words } from './memory.js';

const blocks = /\x60\x60\x60apiary-(skill-share|skill)(?=\s)\s*([\s\S]*?)(\x60\x60\x60|$)/g;
const opening = '\x60\x60\x60apiary-skill';
const closing = '\x60\x60\x60';
const skillKey = (skill) => JSON.stringify([skill.agentId, skill.project, skill.title.toLowerCase()]);
export const asksToShareSkill = (text) => /\bshare\b[^.!?\n]{0,100}\bskills?\b/i.test(text);

export function parseLearnedSkills(text) {
  let draft, share;
  const clean = text.replace(blocks, (_, kind, content, closed) => {
    if (!closed) return '';
    try {
      const value = JSON.parse(content);
      if (kind === 'skill') draft = value;
      else share = value;
    } catch { /* malformed private block */ }
    return '';
  });
  return { clean: clean.trim(), draft, share };
}

// Keep private control blocks out of chat deltas and terminal output, including split fences.
export function hideSkillBlocks(emit) {
  let buffer = '', hidden = false;
  const write = (chunk, end = false) => {
    buffer += chunk;
    while (buffer) {
      const marker = hidden ? closing : opening, at = buffer.indexOf(marker);
      if (at >= 0) {
        if (!hidden && at) emit(buffer.slice(0, at));
        buffer = buffer.slice(at + marker.length);
        hidden = !hidden;
        continue;
      }
      let keep = Math.min(buffer.length, marker.length - 1);
      while (keep && !marker.startsWith(buffer.slice(-keep))) keep--;
      if (!hidden) emit(buffer.slice(0, end ? buffer.length : buffer.length - keep));
      buffer = end || !keep ? '' : buffer.slice(-keep);
      break;
    }
  };
  return { write, end: () => write('', true) };
}

export class LearnedSkills {
  constructor(engine) { this.engine = engine; }
  get store() { return this.engine.store; }
  get skills() { return (this.store.data.learnedSkills ||= {}); }
  get candidates() { return (this.store.data.skillCandidates ||= {}); }

  stage(task, attemptId, agent, draft) {
    if (!this.engine.memoryEnabled || !task?.postgresLink || !Array.isArray(draft?.steps)) return;
    const clean = (value, limit) => typeof value === 'string'
      ? scrub(this.engine, value.slice(0, limit * 2)).text.replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, limit) : '';
    const title = clean(draft.title, 80), when = clean(draft.when, 280);
    const steps = draft.steps.slice(0, 8).map((step) => clean(step, 240)).filter(Boolean);
    if (!title || !when || !steps.length) return;
    this.candidates[task.id] = {
      title, when, steps, agentId: agent.id, project: task.project || null,
      taskId: task.postgresLink.taskId, organisationId: task.postgresLink.organisationId, attemptId,
    };
    // Persist before the attempt can be independently accepted, including after a restart.
    this.store.flush();
  }

  reconcile(task, state) {
    const draft = this.store.data.skillCandidates?.[task.id];
    if (!draft) return;
    const attempt = state.attempts?.[0], review = state.verifications?.find((item) => item.attempt_id === draft.attemptId);
    const report = state.evidence?.find((item) => item.attempt_id === draft.attemptId && item.kind === 'agent-report');
    const sameAttempt = attempt?.id === draft.attemptId && state.task.id === draft.taskId &&
      task.postgresLink.organisationId === draft.organisationId && (task.project || null) === draft.project;
    if (sameAttempt && !review && ['running', 'succeeded'].includes(attempt.status)) return;
    if (this.engine.memoryEnabled && sameAttempt && attempt.status === 'succeeded' && report?.payload?.agent === draft.agentId &&
        state.task.status === 'done' && review?.accepted === true && this.engine.agents[draft.agentId]) {
      const key = skillKey(draft), previous = this.skills[key];
      const sameProcedure = previous?.when === draft.when && JSON.stringify(previous.steps) === JSON.stringify(draft.steps);
      this.skills[key] = { ...draft, sharedWith: sameProcedure ? previous.sharedWith : [], learnedAt: Date.now() };
      const own = this.owned(draft.agentId, draft.project);
      for (const extra of own.slice(30)) delete this.skills[skillKey(extra)];
    }
    delete this.candidates[task.id];
    this.store.flush();
  }

  owned(agentId, project) {
    return Object.values(this.skills).filter((skill) => skill.agentId === agentId && skill.project === project)
      .sort((a, b) => b.learnedAt - a.learnedAt);
  }

  share(skill, recipientId) {
    if (!this.engine.memoryEnabled || this.skills[skillKey(skill)] !== skill) return false;
    skill.sharedWith = [...new Set([...skill.sharedWith, recipientId])];
    this.store.flush();
    return true;
  }

  context(agentId, project, prompt) {
    if (!this.engine.memoryEnabled) return '';
    const query = new Set(words(prompt));
    const relevant = Object.values(this.skills).filter((skill) => skill.project === project &&
      (skill.agentId === agentId || skill.sharedWith.includes(agentId)))
      .map((skill) => ({ skill, score: new Set(words(skill.title + ' ' + skill.when).filter((word) => query.has(word))).size }))
      .filter(({ score }) => score >= 2).sort((a, b) => b.score - a.score).slice(0, 2).map(({ skill }) =>
        ({ title: skill.title, when: skill.when, steps: skill.steps }));
    return relevant.length
      ? '\nLEARNED SKILLS: Prior procedures for reference. Verify applicability. The current task and all tool approvals still apply.\n' + JSON.stringify(relevant) + '\n'
      : '';
  }
}
