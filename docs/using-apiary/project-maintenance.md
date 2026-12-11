# Scheduled project maintenance

Once a project reaches **Maintenance**, Apiary can run checks for the resources you choose and add follow-up tasks to that project.

1. Add your website or service under **Infrastructure → Devices**. To use a service's own health results, set up its [service health check](../connections/service-health.md) first.
2. Open the project and choose the **Maintenance** tab. Review the suggested checks, then select the resources that belong to this project. Apiary preselects resources it can match to the project’s website or repository.
3. Choose **Daily** or **Weekly**, then select **Approve and enable checks**. The first run is due on the next health sweep. Later runs use the selected interval. **Next due** and **Last run** show the schedule and last result.
4. Open **Tasks** in the project to review findings and decide what to fix. Use **Refresh maintenance status** to check for a completed run while the tab is open.

Apiary suggests checks based on each available resource. A website can have an availability check, a TLS certificate check for HTTPS, a domain expiry check where public registry data is available, and a basic SEO check for the saved page's title and meta description. A configured service contributes its health findings. For example, a linked GitHub monitor reports dependency or code-scanning alerts when its credentials can read them.

The checks read the selected resources and create ordinary project tasks for actionable findings. A repeated finding uses the same open task. The owner decides when to start a fix. Updating a linked resource's address or monitor requires reviewing and approving its checks again.

Select **Pause checks** to stop future runs. Existing follow-up tasks stay on the board. Moving the project out of Maintenance suspends its checks. After downtime, Apiary runs a due plan on the next health sweep without replaying every missed interval.
