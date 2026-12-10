# Monitor a personal Gmail inbox

1. Follow [Connect Gmail](gmail.md) and open **Secrets** in Apiary. Sign in with the personal Gmail account you want to monitor.
2. On the Gmail card, open **Gmail monitoring rules** and choose the connected account.
3. Try each search in Gmail first. Use a label or sender you already trust, such as `label:Bills` or `from:your-billing-contact@example.com`. Search matches are not proof that the sender is genuine. [Gmail search operators](https://support.google.com/mail/answer/7190)
4. Add a named rule for each search. Choose **Daily brief only** for routine mail, or **Ticket alert and daily brief** for items you want to see sooner. Turn on monitoring and save.
5. Turn on **Morning brief** if you want the daily summary. Open the monitoring rules again to see the last check status. Resolve an unavailable sign-in by reconnecting Gmail. [Gmail Messages API](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/list)

Monitoring starts with new matches and runs every five minutes while Apiary is running and the vault is unlocked. It stores short-lived duplicate-detection IDs and counts. Message bodies, subjects and attachments stay in Gmail. Alert channels receive generic ticket notifications. The monitor never marks mail as read, sends mail or moves it.

The daily brief shows counts per rule. The same email can match several rules, and matches within one check produce a single alert ticket. Very busy searches can hit the per-check result limit. Narrow the search when the monitor reports that limit.
