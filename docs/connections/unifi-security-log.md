# UniFi Gateway security logs

Your UniFi gateway (for example a Gateway Ultra) can send its security log to Apiary. Apiary then shows the last day at a glance and lets you search the events. It alerts you, on the dashboard, in a support ticket and on Telegram if you use it, when something looks like an attack:

- the gateway blocks or detects a threat,
- one address scans many ports or machines,
- many connections from one address are blocked in a minute,
- someone fails to sign in as an administrator several times.

When agents troubleshoot the network, they get a summary of the log. Apiary only **reads**: it never changes the gateway or the firewall. If something should be blocked, it tells you how.

**You need:** a UniFi gateway, the computer running Apiary on the same network, and about 5 minutes.

## Step 1: Switch the receiver on in Apiary

![The receiver setup form with example addresses](../images/network-security.png)

1. In Apiary, open **Infrastructure → Network security**.
2. Under **Set it up**:
    - **Listen on:** choose this computer's network address, the one the gateway can reach.
    - **Gateway address:** enter your gateway's address, for example `192.168.1.1`. If you added the UniFi controller in the Library, it is filled in for you. Only messages from this address are accepted.
    - **Port:** keep `5514` unless something else uses it.
    - **Keep events:** 7 days is the default; up to 30.
3. Press **Switch on**. The page says **Listening on …**.

> Tip: if the computer has a firewall, allow UDP and TCP port 5514 from the gateway's address only. With ufw: `sudo ufw allow from 192.168.1.1 to any port 5514`.

## Step 2: Turn on the log export in UniFi

1. Open **UniFi Network**, then **Settings → Control Plane → Integrations**. Some versions have it under **Settings → CyberSecure → Traffic Logging** instead.
2. Next to **Activity Logging (Syslog)**, choose **SIEM Server**. UniFi sends these logs in the CEF format, which is what Apiary reads.
3. Under the categories, include **security** (and **admin** activity if offered).
4. Enter the Apiary computer's address (the **Listen on** address from Step 1) and port **5514**. UniFi sends over UDP, which Apiary accepts.
5. Check that **Threat Management** (IDS/IPS) is on under **CyberSecure**, so the gateway has threats to report.
6. Press **Apply Changes**.

Ubiquiti's own page: [UniFi System Logs & SIEM Integration](https://help.ui.com/hc/en-us/articles/33349041044119).

## Step 3: Check that events arrive

1. Back in **Network security**, the receiver card shows **Last event …** once the first one arrives. Normal traffic, such as a blocked connection, is enough.
2. The tiles show the last day: threats blocked, threats not blocked, port scans, failed admin sign-ins and blocked connections.
3. **Events** lists what came in. Filter by period, kind, or an IP address. Your own devices show their names next to their addresses.

## Use it

- **Alerts:** an attack opens a support ticket titled **Network security: …** that says what happened, where it came from (your device or the internet) and what to do. It goes to Telegram too if you use it. There is at most one alert per kind of attack and address every 15 minutes, and no more than 12 an hour, so an attack cannot flood your phone.
- **Agents:** when you ask an agent about the network, the firewall or a suspicious address, it gets the last day's summary from the gateway. When Apiary troubleshoots the UniFi controller, it also gets the recent events.
- **Unknown devices:** tick **Also alert when an unknown device joins the network** if you want those alerts too.

## If something goes wrong

- **Nothing arrives:**
    - Check the address and port in UniFi.
    - Check the firewall on the Apiary computer.
    - Check that the gateway's address in Apiary is the address it really sends from.
- **"Port 5514 is already in use":** choose another port in Apiary and the same one in UniFi.
- **"Set in Apiary's service environment":** the receiver was set up with `APIARY_UNIFI_LOG_BIND` and `APIARY_UNIFI_LOG_SOURCE` (an older way). Change it there, or remove those lines to manage it from the page.

## Privacy and security

- **What is stored:** only the time, the kind of event, its severity, the addresses and port, and, for threats, the gateway's own threat name. Raw messages are never stored.
- **The connection isn't encrypted.** The log travels unencrypted on your network, and a UDP message can fake its sender. Keep the receiver on your home network and limit it with the firewall, as in Step 1.
- **To stop:** press **Switch off** on the Network security page, and turn the export off in UniFi.
