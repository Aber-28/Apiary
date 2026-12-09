# Support tickets

Something wrong? Open **Support tickets**, write a short title and what happened, choose how urgent it is, and send it.

- By default your CEO handles it and passes it to the right person. You can choose someone yourself.
- The agent works on it and answers in plain English. If it needs something from you, the ticket stays *Open* and shows what it asks.
- When it is fixed the ticket says *Fixed. Please check*. If it is still broken, reply and the agent tries again. Otherwise close the ticket.
- Every ticket also appears on the Tasks board.

## Who is working, and what needs you

A ticket is a chat: your messages are on the right and the agents' on the left, and it stays scrolled to the newest message. While it is being worked on, it names who is working on it. If something is waiting for your yes, the approval appears inside the ticket with its Approve and Deny buttons, and the ticket shows a "Needs your approval" tag. Opening a ticket from its number (for example from a device) shows just that ticket.

## Tickets for devices that are down

Pressing **Troubleshoot** on a device that is not working opens a ticket for it and logs every check, command and result there (see [Infrastructure map](infrastructure.md)). The Troubleshoot button then becomes the ticket number, which opens that ticket. When the device is back the ticket is marked solved and kept as a **Reference**: if it happens again, the saved fix is tried first, without an AI, to save tokens.

## Writing a reply

Enter sends, Shift+Enter starts a new line, and your line breaks and paragraphs stay as you typed them. Your message appears at once and the conversation is already at the bottom. Code the agents give you is shown on a black background. Telegram can answer a ticket too (see [Telegram](telegram-alerts.md)).

Opening any ticket hides the "new ticket" fields; **← All tickets** brings the list back.


## Problems that come back

A restart can bring a service back without fixing why it stopped. If the same problem on the same device happens a third time within 30 days (the default), Apiary stops treating the symptom and goes after the cause:

1. It still tries the saved fix first, so the service comes back quickly.
2. The agent that knows the device then investigates with the most capable model for its AI, looking for the cause: logs from around each outage, memory and disk trends, scheduled jobs, updates, certificates, and what the device depends on.
3. It is told not to offer the same restart again. The report has two extra parts in plain words:
   - **Real cause:** why it keeps happening. For example: "The VM runs out of memory every few days because it has 2 GB and its services need about 3 GB."
   - **To fix it for good:** numbered steps. For example: "Give the VM 4 GB of memory in Proxmox, then restart it once." A restart is never accepted as the permanent fix. If the cause is not certain yet, it says what to measure and for how long.
4. You are told, on the dashboard and on Telegram if you use it, even when the quick fix already brought the device back: "Web server has had this problem 3 times in 30 days. Each time it was only patched… Real cause: … To fix it for good: …"
5. The ticket names the earlier tickets, holds the cause and the steps, and **stays open** until you have made the change and close it. Being back up for 15 minutes does not close it.

Change this under **Agents, Delegation rules, Problems that come back**: how many earlier fixes make a repeat (0 turns it off) and how many days back to count. A deeper look costs more tokens than a restart, but only for problems that keep returning.
