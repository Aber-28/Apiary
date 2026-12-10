# Backup, monitoring and home service connections

For each service, create a device under **Infrastructure → Devices**. Set its HTTPS base address and link a monitoring credential from **Secrets** where required. Choose **Set up service health check**, select the service, and save. Results appear in **Health** and **Support tickets** after the next sweep. The monitor needs to trust the server certificate.

## Proxmox Backup Server

1. Create a Proxmox Backup Server API token and grant only the read permissions needed for datastore snapshots and task history.
2. Save `user@realm!tokenid:secret` as a token in Apiary. Set the device address to your Backup Server.
3. Choose **Proxmox Backup Server**, enter the datastore and maximum snapshot age, and save. The age applies to the newest snapshot in that datastore. The monitor also checks the server's recent backup and maintenance task history. [Proxmox Backup Server API](https://pbs.proxmox.com/docs/api-viewer/index.html)

## Veeam Backup & Replication

1. Create an account with permission to read backup sessions through your Veeam Backup & Replication REST API.
2. Save it as **Username and password** and set the device address to the Veeam REST API's HTTPS listener.
3. Choose **Veeam Backup & Replication** and enter the API version advertised by that server and the maximum backup age. Apiary obtains a short-lived access token and checks its recent backup sessions. [Veeam Backup & Replication REST API](https://helpcenter.veeam.com/docs/vbr/rest/overview.html)

## Tailscale

1. Create an API credential with read access to devices in your tailnet.
2. Save it as a token and set the device address to `https://api.tailscale.com`.
3. Choose **Tailscale** and enter your tailnet name. Apiary reports unapproved devices and device keys expiring within seven days. It does not configure routes or change device access. [Tailscale API](https://tailscale.com/api)

## Prometheus

1. Set up a Prometheus HTTPS endpoint that accepts a read-only bearer credential. Save the token in Apiary and link it to the device.
2. Choose **Prometheus** and save. Apiary checks targets with `up == 0` and firing alerts. [Prometheus HTTP API](https://prometheus.io/docs/prometheus/latest/querying/api/)

## Authentik

1. Create a service account token that can read events and save it in Apiary.
2. Choose **Authentik** and save. Apiary reports five or more failed logins in the past hour from the recent events page. [Authentik API](https://api.goauthentik.io/)

## Vaultwarden

1. Add your Vaultwarden HTTPS address without linking a credential.
2. Choose **Vaultwarden** and save. The monitor requests only the built-in `/alive` endpoint. It never signs in or reads vault contents. [Official Vaultwarden project](https://github.com/dani-garcia/vaultwarden)

## Nextcloud

1. Add your Nextcloud HTTPS address without linking a credential. Use an endpoint where the installation is at the hostname root.
2. Choose **Nextcloud** and save. The monitor reads the built-in status page for setup, maintenance and pending database upgrade status. [Nextcloud administrator documentation](https://docs.nextcloud.com/server/latest/admin_manual/)

## Jellyfin

1. Add your Jellyfin HTTPS address without linking a credential.
2. Choose **Jellyfin** and save. The monitor uses the public system-information API to confirm that the service responds and that setup completed. [Jellyfin API](https://api.jellyfin.org/)

## Frigate

1. Set up the HTTPS API endpoint and save a read-only bearer credential in Apiary.
2. Choose **Frigate** and save. Apiary reads statistics and reports cameras returning zero frames. It does not open streams or recordings. [Frigate HTTP API](https://docs.frigate.video/integrations/api/)
