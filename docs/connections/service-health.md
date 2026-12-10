# Service health checks

Website devices use the existing uptime check. While a website is reachable, Apiary also checks expiry about once an hour and opens a ticket when the TLS certificate has 14 days or less or the domain has 30 days or less. Domain expiry requires a registry that returns an expiration date through RDAP.

For authenticated service checks:

1. Create a monitoring-only credential on the service using the provider's instructions below.
2. In Apiary, save the credential in **Secrets**. Use **Token** except for VMware, which uses **Username and password**.
3. On **Infrastructure → Devices**, create or update a device with its HTTPS address and link the saved credential. The server certificate must be trusted by Apiary.
4. Choose **Set up service health check**, choose the matching service, enter any required IDs and save. Expect results on the next health sweep. If you edit the device's origin or linked secret, save the health check again to approve that binding.
5. Review **Support tickets** and **Health** for findings. Telegram receives ticket alerts if enabled. A persistent finding keeps its ticket. Repeated findings tell you to inspect prior evidence and keep the latest ticket open for review. Checks do not make repairs.

| Service | Setup and checks |
| --- | --- |
| Proxmox VE | Give the token read access to cluster resources. Enter the IDs of guests expected to be running. Apiary checks offline nodes, high memory and disk usage, and stopped guests on that list. [Proxmox VE API](https://pve.proxmox.com/pve-docs/api-viewer/) |
| Kubernetes | Use a service account with permission only to list nodes and pods in the intended cluster. Apiary reports unready nodes, crash loops and unready pods still expected to run. [Kubernetes RBAC](https://kubernetes.io/docs/reference/access-authn-authz/rbac/) |
| Portainer | Use an account limited to the intended Docker environment and enter its endpoint ID. Enter container names expected to run. Apiary checks unhealthy, restarting and unexpectedly exited containers. [Portainer API guide](https://docs.portainer.io/api/docs) |
| GitHub | Use a fine-grained token scoped to the intended repository with read access to Actions, Dependabot alerts and code-scanning alerts. Set the device URL to the GitHub repository and enter its owner and name. Apiary checks the latest completed runs per workflow in the most recent 50 runs on the default branch and reports open alerts. [GitHub REST API](https://docs.github.com/en/rest) |
| VMware ESXi | Install VMware’s official `govc` binary in the Apiary service's executable path. Link a read-only ESXi account and enter the host object ID (commonly `ha-host`) and guest object IDs expected to run. Apiary checks triggered host alarms, stopped guests on that list and datastore usage via the vSphere Web Services property collector. [VMware govc](https://github.com/vmware/govmomi/tree/main/govc) |
| VMware vCenter | Use a read-only vCenter account and enter the VM IDs expected to run. Apiary checks host connection state, powered-off guests on that list and datastore usage using the vCenter REST inventory. It uses `govc` for triggered host alarms. [VMware vSphere Automation API](https://developer.broadcom.com/xapis/vsphere-automation-api/latest/) |

For VMware checks, install the appliance CA in the appropriate trust stores or configure the trusted CA for `govc`. Apiary queries up to 12 hosts for vCenter alarms and up to 12 datastores and 12 configured guests per standalone ESXi endpoint. It reports when an endpoint exceeds those limits.
