# Telegram

Apiary can message you on Telegram when something needs you, so you do not have to keep the page open. If you turn on **two-way**, you can also answer from Telegram: talk to your CEO and reply to support tickets. Open **Settings → General → Telegram**.

## Set it up

1. In Telegram, message **@BotFather**, send `/newbot` and follow the steps. Copy the token it gives you (it looks like `123456789:ABC...`).
2. Paste the token on the Telegram alerts page and press **Save token**. It is stored encrypted in your [Secrets vault](secrets-vault.md) as "Telegram bot token", so the vault must exist and be unlocked (turn on auto-unlock so alerts keep working after a restart).
3. Press **Link my chat**. Apiary shows a 6-digit code. Open your bot in Telegram and send it that code. The chat is linked and the bot confirms.
4. Tick **Send alerts**, choose what to send, and press **Save**. **Send a test alert** checks it works.

## What is sent

- An approval is waiting for you.
- A health warning appears (see [Health](health.md)). Only the title is sent.
- A long task finishes (you choose how many minutes counts as long, default 10).
- A support ticket needs you, is solved, or was opened by itself (see [Infrastructure](infrastructure.md), "Troubleshoot by itself"). The message includes what the agent said, with lists kept as lists.

Messages are short titles such as "Approval waiting (Website): Review the deployment plan". **Command output, file contents and secrets are never sent**, and anything matching a known secret value is masked. Alerts are never repeated just because Apiary restarted. An approval is announced once. Any other alert may come again after 24 hours, once more after a further 48 hours, and then never again for that event, and at most 30 are sent an hour.

## Who the bot answers

Only the chat you linked. Anyone else who finds your bot is ignored: no reply, nothing happens. A chat can only be linked by sending the one-time code, which expires after 10 minutes. In the linked chat, `/status` replies with one line: how many agents are working, how many approvals are waiting and how many health warnings there are. Press **Unlink** to remove the chat.

## API

`GET/PUT /api/telegram`, `POST /api/telegram/test`, `/link` and `/unlink` (see the API reference). The token is never returned.

## Answered in one place, settled in both

An approval you answer in Telegram disappears from the Approvals page. An approval you answer in Apiary loses its buttons in Telegram, and the message says it was approved or denied there. Pressing an old button afterwards just tells you it was already answered.

## Two-way: answer from Telegram

Off until you tick **Two-way** on the Telegram page (step 4). Then, in your linked chat:

- **Anything you write goes to your CEO**, in the general chat (marked "from Telegram" there), and the answer comes back to Telegram. If the CEO needs a decision, its answer choices are listed.
- **A chat is not a task.** A plain question or conversation with your CEO (on Telegram or on the web) stays in the general chat and opens no task. A task is opened only when the message turns out to be work: the CEO says so, or hands it to someone. The CEO tells you when it opened one ("Opened T-0012 for this").
- **One task per topic, not per message.** Your answer to a question the CEO asked, a reply to one of its messages, and a quick follow-up right after an answer all stay in the same task. Every answer ends with the task code (for example T-0012) so you can see which one. Something new, or a message after a long gap, opens a new task. Write `/new` (optionally followed by your request) to force a new task.
- **Reply to a ticket message** (swipe it, or long-press and Reply) to answer that ticket. Your answer is added to the ticket and the agent carries on; its reply comes back to you. You can also write `TK-0004 your answer`.
- **Commands:** `/status` (what is going on), `/tickets` (open tickets), `/down` (devices not answering), `/help`.

Only your linked chat is listened to. Anyone holding your phone with Telegram open could give your CEO work, so keep the phone locked. Approvals that need a secret are still only done in Apiary.

Approvals that expire because Apiary restarted lose their buttons in Telegram too. If the vault is locked at that moment, this happens as soon as it is unlocked.
