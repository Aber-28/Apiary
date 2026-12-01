// What is waiting for the person, and which big buttons answer it.
// Pure functions (no DOM) so they can be tested in Node.

// Buttons for one pending approval. `review: true` means it needs typing or choosing, so the button opens the full card.
export function quickFor(ap) {
  const k = ap.kind;
  if (k === 'newsecret' || k === 'pickSecret') return { review: true, label: k === 'newsecret' ? 'Enter the secret…' : 'Choose the secret…', buttons: [] };
  if (k === 'plan' || k === 'hire') return { review: true, label: k === 'plan' ? 'Review and approve the plan…' : 'Review and approve hiring…', buttons: [] };
  if (k === 'command' || k === 'secret') return { buttons: [{ label: 'Allow once', primary: true, body: { decision: 'approve', mode: 'once' } }, { label: 'Deny', danger: true, body: { decision: 'deny' } }], more: 'More options…' };
  if (k === 'stuck') return { buttons: [{ label: 'Try again', primary: true, body: { decision: 'approve' } }, { label: 'Give up', danger: true, body: { decision: 'deny' } }] };
  if (k === 'complete') return { buttons: [{ label: 'Yes, close it out', primary: true, body: { decision: 'approve' } }, { label: 'No, there is more to do', body: { decision: 'deny' } }] };
  return { buttons: [{ label: k === 'merge' ? 'Approve merge' : 'Approve', primary: true, body: { decision: 'approve' } }, { label: 'Deny', danger: true, body: { decision: 'deny' } }] };
}

// Does the agent's last message wait for an answer? Returns the answers to offer, or null.
export function questionFor(last, agentIdle, asks) {
  if (!last || last.role !== 'agent' || !agentIdle) return null;
  const waiting = last.status ? last.status.state === 'needs-you' : asks(last.text);
  if (!waiting) return null;
  const ch = (last.status?.choices || []).filter(Boolean);
  return ch.length ? { choices: ch } : { choices: [], yesNo: true };
}
