# Discord, Slack and email alerts

These opt-in channels send a ticket number and status. Ticket names, log contents, network addresses and credentials stay in Apiary. Telegram setup remains separate.

1. For **Slack**, create an official incoming webhook for your intended channel. Save the full webhook URL as a token in **Secrets**. [Slack incoming webhooks](https://api.slack.com/messaging/webhooks)
2. For **Discord**, create a webhook in the intended channel's Integrations settings. Save the webhook URL as a token in **Secrets**. [Discord webhooks](https://discord.com/developers/docs/resources/webhook)
3. For **email**, choose an SMTP provider with implicit TLS and support for SMTP AUTH PLAIN. Save its username and password in **Secrets**. Use an authorized sender and a destination you control. [RFC 8314, implicit TLS for mail submission](https://www.rfc-editor.org/rfc/rfc8314)
4. Set `APIARY_ALERT_CHANNELS` in the Apiary service environment. The JSON list contains names of secrets and destination configuration. Include only channels you want to use. Restart Apiary and unlock the vault.

For example, in a systemd environment file:

```ini
APIARY_ALERT_CHANNELS='[{"type":"slack","secret":"Slack alerts"},{"type":"discord","secret":"Discord alerts"},{"type":"smtp","secret":"Mail alerts","host":"smtp.example.net","port":465,"from":"apiary@example.net","to":"owner@example.net"}]'
```

Open a disposable support ticket and trigger a ticket alert to check delivery. Apiary limits each channel to five sends per minute and suppresses duplicate notifications for five minutes. Check the audit log for delivery failures. Apiary accepts only the official Slack and Discord webhook hostname and path formats, and requires trusted TLS for mail.

If the setting cannot be read, Apiary starts with the additional channels disabled and shows the reason under **Infrastructure → Health**. Correct the setting and restart Apiary.
