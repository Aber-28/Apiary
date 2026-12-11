# Infrastructure map

![The infrastructure map, with made-up devices](../images/map.png)

The **Infrastructure** menu keeps a living map of what you run: servers, Proxmox, Raspberry Pis, VMs, containers, NAS, routers, websites and services, and how they connect.

## Devices

Press **Add new**, or **Help me map it** (see below). For each item you can set a name, what it is, an address and port, a web address, what it **runs on**, what it **connects to**, the **vault login** to use, and notes. On every card:

* **Test connection** checks that the address is reachable (a quick connection to its port), or that the website answers. It changes nothing on the machine.
* **Update** edits the details. **Remove** takes it off the map only.

Passwords are never stored here. An item only names a login in the [Secrets vault](secrets-vault.md), so agents you allow can use it (for example through `apiary-ssh`).

## Map

A diagram drawn from your devices.

* **Boxes.** A box inside another box runs on it (a VM inside Proxmox, a website inside its VM). Each box has a small icon (the real logo when Apiary knows one), its name and what it is. A green or red dot shows whether the last connection test worked, and a dashed box is waiting for you to confirm it.
* **Layout.** Groups that talk to each other are placed next to each other. Things that run on nothing go in a tidy block underneath, "On their own".
* **Arrows.** Connections are drawn as smooth right-angle lines with rounded corners. They go around boxes instead of through them, and they carry the label you gave. Where two arrows cross, one hops over the other with a small bump, so you can tell they are separate.
* **Follow one box.** Hover over a box (or tab to it) and its arrows light up while everything else fades. Hover over an arrow to see which two things it joins.
* **Moving around.** Drag to move, use the slider or Ctrl + scroll to zoom, **Fit all** shows everything.
* **Editing or deleting a device.** Click its box. To remove the device and its links from Apiary’s map, select **Delete** at the bottom of the dialog and confirm.

## Help me map it

Press **Help me map it** and the CEO asks a few short questions, guesses what it can from what it knows and from the map so far, and suggests items. Each suggestion appears on the Devices and Map pages as **Is this right?**: *Yes, add it*, *Edit first*, or *No*. Questions the CEO needs answered appear on the card, where you type the answer. Nothing joins the map until you confirm it, and suggestions can be rejected without any effect.

Agents also suggest items on their own when you mention a device or they discover one while working.

The map is saved in `~/.apiary/infra.json` and is part of an export.

## Moving and zooming the map

The map sits in a window you can move around in. Drag with the mouse (or use the scroll bars, or swipe on a touch screen). Use the **slider** or the **−** and **+** buttons to zoom from 30% to 200%. **Fit all** shows the whole map at once and **100%** goes back to normal size. Holding Ctrl while you scroll also zooms.

Names and addresses shrink to fit their box. If one is still too long it is shortened with …, and hovering over the box shows all of it.

## Device history

Every device card shows a strip of the last 14 days: green when it worked all day, amber when it was down for part of the day, red when it was down most of the day, and grey for days before Apiary started watching it. Next to it: how many outages there were in the last 30 days and how long it was down in total. Click the strip to see every outage, with when it started, how long it lasted and what the check saw.

Apiary records a change each time the regular check (every 5 minutes) or a test finds the device has gone from working to not working, or back.

## Self-signed certificates

Many home devices come with their own self-signed certificate: UniFi consoles, Proxmox, Portainer, TrueNAS and others. Apiary's checks refuse these by default, so the device shows **The security certificate is self-signed** and stays red even though it works.

To trust such a device:

1. On the device card, select **Update**.
2. Tick **Trust this device's own certificate**. Apiary reads the certificate the device shows and displays who it is issued to, when it runs out and its SHA-256 fingerprint. Check it is your device. If you want to be sure, compare the fingerprint with the one in the device's own settings or in your browser.
3. Select **Save**. Apiary tests the device again, and the card turns green.

Apiary remembers only that exact certificate for that address and port. The connection test, service health checks, website checks and Proxmox VM requests then accept the device. Anything else, such as a different certificate at the same address, is refused before anything is sent, with **The certificate changed since you trusted it**. If you renewed the certificate yourself, tick the box again to trust the new one.

Changing the device's address, port or web address removes the trust, because it belongs to the old address. Untick the box and save to stop trusting a certificate. Each change is recorded in the Audit log.

## Troubleshoot by itself

Tick **Troubleshoot by itself when it goes down** on a device card to have Apiary do what pressing Troubleshoot does, without you. When the regular check finds the device down, Apiary checks again a minute later. If it is still down, it opens the support ticket (saying it started by itself) and starts troubleshooting. Repairs still need your yes, once per outage, as before. It is on for new websites and off for every other device until you turn it on.

## When a website is down

Apiary does not stop at "the website is down". It tells you, and at the same time checks the whole chain the site depends on, from the outside in, and names the first link that is broken:

1. **The domain:** is it still registered, or has it expired or been put on hold? (Asked from the registry's public RDAP service. Some registries, such as .mt, do not offer it, and the report says so.)
2. **The name (DNS):** does it still point somewhere?
3. **Cloudflare:** if Cloudflare answers, what its error code means. For example 521 means the web server refused, 522 the server or VM is off or overloaded, 526 the certificate on your server is not valid, and error 1033 the Cloudflare tunnel connector is not running.
4. **The certificate:** expired, for another name, or self-signed. You also get a warning two weeks before it runs out, and 30 days before the domain does.
5. **The reverse proxy:** if it answers 502, 503 or 504, the proxy is fine and the app behind it is down.
6. **The devices behind it:** everything the website "connects to" on the map, and what those "run on" (for example the proxy, its VM and the Proxmox host). The deepest one that is down is named as the most likely cause, and if it has an SSH login, the AI looks inside it for why: a stopped service, memory, a full disk, or a crash in the logs.

For this to work, link the website to its reverse proxy on the map (Connects to), and set what the proxy runs on.

Why it was down is kept on the outage, so the device history says, for example, "The web app ran out of memory" and not just "HTTP 502". If the same thing keeps happening, see [Problems that come back](support-tickets.md#problems-that-come-back).

## Troubleshoot a device that is down

**A support ticket is opened for you.** When you press Troubleshoot on a device that is not working, Apiary opens a ticket ("<device> is not reachable") on the Support tickets page and logs every check, command and result in it. The Troubleshoot panel links to it. While the ticket is open, the **Troubleshoot** button on the device, and on the Dashboard under "Needs you", turns into the ticket number (for example TK-0004). Click it to go straight to that ticket. When the device is back, the ticket is marked solved and kept as a **Reference**: what the problem looked like and what fixed it.

**It learns from past tickets.** If the same device breaks again, the saved fix is tried first, without calling an AI, which saves tokens. You are still asked once for the yes before anything runs. If the old fix does not work this time, the agent starts from scratch, with the earlier tickets as hints. Reference tickets also help with other devices of the same kind.

**It does the checking itself.** When you press Troubleshoot, Apiary uses the logins it already has before it asks you for anything. If the device is a virtual machine or container that was found on a host (Proxmox or Docker), it asks that host what state the machine is in. **If the machine has simply stopped, Apiary starts it again straight away**, with no approval, because starting never takes anything away, and tells you it did. Restarts and reboots still ask you once, as below.

The report then has up to four parts: **What was checked and tried**, what was found, **What it could not do** (for example "I have no saved login for the host") and **What you need to do**, which lists only the steps a person really has to do, such as a power cable. Press **Clear** on the card to wipe the steps and the report once you are done with them.

When a device is **Not reachable**, press **Troubleshoot** on its card. Apiary first tests it again, then looks (without logging in anywhere) at its name, its ports, the machine it runs on and its neighbours. The AI turns that into a plain-words explanation and a short list of what to check, most likely cause first. If no AI is connected you still get a built-in explanation.

If a safe repair could help, the troubleshooter asks you **once** for that problem. The card on the Approvals page shows exactly what it would run and on which machine (the device itself, or the host it runs on, through a login already in your vault). Only these are ever allowed: restarting or starting a service, a container or a virtual machine, rebooting, and read-only checks such as `uptime`, `df -h` or `ping`. Anything else the AI suggests is listed for **you** to do, and Apiary does not run it. Everything it ran is shown on the card and in the audit log.

You are not asked again while the problem lasts. Once the device has been back up for **15 minutes** the problem counts as over; if it goes down again later, the next press starts a fresh check and asks again. If you say no, it keeps the explanation and lists the repairs for you to do yourself.

## IP addresses in chat

When an agent writes an internal IP address that belongs to a device on the map, the device's name appears beside it, for example `192.168.1.20 (nas)`. Click the name to open the map with that box highlighted. An address that is not on the map is shown as it is.

## Moving boxes on the map

Drag a box with the mouse to move it; the arrows re-route as you drag. A box that runs on another one cannot leave it, and the outer box takes everything inside it along. Drag the empty background to move around. The layout is remembered in this browser only. **Reset boxes** puts everything back where Apiary placed it. On a touch screen the map scrolls instead of dragging boxes. Boxes never sit on top of each other: if you drop one onto another, the one you are not holding moves out of the way, and an outer box grows to hold whatever is pushed inside it.
