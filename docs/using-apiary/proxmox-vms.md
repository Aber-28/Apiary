# Create a Proxmox VM

Ask in chat, for example “Create a VM named shop on Proxmox with 2 cores and 4 GB RAM,” and select **Open VM request**. You can also start from **Infrastructure → Devices → Create Proxmox VM**. The shortcut handles VM settings. Requests with additional work such as software installation stay in the regular chat.

1. Apiary looks for confirmed Proxmox VE connections added with an API token. It preselects a matching connection when you name one, or the only connection when the request leaves the target open. Choose the connection if several are available.
2. If no eligible connection exists, select **Connect Proxmox** and add it through the Library. Open the saved request again to continue if you need to leave the page to unlock or create your Secrets vault.
3. Apiary loads online nodes and an available VM ID. Choose the node when there is more than one, and review the name, CPU cores, and memory. Settings recognised from your original request are filled in.
4. Select **Review and create VM**, check the target and settings in the confirmation, and confirm. This creates a stopped, empty VM. Add disks, networking and an operating system in Proxmox.
5. Check the result. **VM created and verified** means Apiary read back the VM ID, name, CPU cores, and memory from Proxmox. If the result is still pending, select **Check result** to verify without sending another creation request.

Use a token with permission to list nodes, allocate a VM and read its configuration, over HTTPS with a certificate trusted by the Apiary host. A read-only monitoring token can support inventory but creation requires provisioning permissions. If a submission is interrupted or Proxmox reports a failure, check the saved result and inspect the node for partial changes before starting another request.

If Proxmox uses its own cluster CA, copy the public CA certificate (by default `/etc/pve/pve-root-ca.pem` on Proxmox) to the Apiary host. Set `NODE_EXTRA_CA_CERTS` to the absolute path of that copy in the Apiary service environment and restart Apiary. Use a Proxmox hostname that matches the server certificate.

If Proxmox still uses its default self-signed certificate, you can instead open the Proxmox device under **Infrastructure → Devices**, select **Update** and tick **Trust this device's own certificate**. Apiary then accepts only that exact certificate from that address. See [Self-signed certificates](infrastructure.md#self-signed-certificates).
