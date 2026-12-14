// What is waiting for the person, and which big buttons answer it.
// Pure functions (no DOM) so they can be tested in Node.

// Buttons for one pending approval. `review: true` means it needs typing or choosing, so the button opens the full card.
export function quickFor(ap) {
  const k = ap.kind;
  if (k === 'newsecret' || k === 'pickSecret') return { review: true, label: k === 'newsecret' ? 'Enter the secret…' : 'Choose the secret…', buttons: [] };
  if (k === 'plan' || k === 'hire') return { review: true, label: k === 'plan' ? 'Review and approve the plan…' : 'Review and approve hiring…', buttons: [] };
  if (k === 'command' || k === 'secret') return { buttons: [{ label: 'Allow once', primary: true, body: { decision: 'approve', mode: 'once' } }, { label: 'Deny', danger: true, body: { decision: 'deny' } }], more: 'More options…' };
  if (k === 'stuck') return { buttons: [{ label: 'Try again', primary: true, body: { decision: 'approve' } }, { label: 'Give up', danger: true, body: { decision: 'deny' } }] };
  if (k === 'project-change' || k === 'complete') return { buttons: [
    { label: k === 'complete' || ap.change.maintenance ? 'Approve maintenance' : 'Approve handover', primary: true, body: { decision: 'approve' } },
    { label: 'Deny', danger: true, body: { decision: 'deny' } },
  ] };
  return { buttons: [{ label: k === 'merge' ? 'Approve merge' : 'Approve', primary: true, body: { decision: 'approve' } }, { label: 'Deny', danger: true, body: { decision: 'deny' } }] };
}

// Chat replies are separate from approval records. Use the agent's question
// and its explicit choices, without inventing blanket approval buttons.
export function questionFor(last, agentIdle, asks) {
  if (!last || last.role !== 'agent' || !agentIdle) return null;
  const waiting = last.status ? last.status.state === 'needs-you' : asks(last.text);
  if (!waiting) return null;
  const reason = typeof last.status?.reason === 'string' ? last.status.reason.trim() : '';
  const message = typeof last.text === 'string' ? last.text.trim() : '';
  const genericReason = /^(?:(?:waiting|awaiting|asking) (?:for )?(?:your )?(?:approval|input|an answer|confirmation)|(?:approval|input|confirmation) (?:needed|required)|please (?:approve|confirm))[.!?]*$/i;
  const question = genericReason.test(reason) ? '' : reason;
  const genericChoice = /^(?:yes|no|ok(?:ay)?|approve|deny|allow|go ahead|continue|proceed|confirm)[.!]*$/i;
  const offered = last.status?.choices;
  const choices = question && Array.isArray(offered)
    ? offered.filter((choice) => typeof choice === 'string').map((choice) => choice.trim()).filter((choice) => choice && !genericChoice.test(choice))
    : [];
  return { question: question || message, context: question && question !== message ? message : '', choices };
}
