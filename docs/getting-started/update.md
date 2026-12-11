# Update and uninstall

Use the [offline upgrade procedure](../development/beta-1-release.md#upgrade-an-existing-managed-installation) to upgrade a PostgreSQL-managed installation. Use its [managed uninstaller](../development/beta-1-release.md#uninstall-a-managed-installation) to remove it. The commands below apply to standalone installations.

## Update

```bash
cd ~/.local/share/apiary
git pull
```

Restart Apiary (`systemctl --user restart apiary` if you use the service). Your projects and settings live in `~/.apiary` and are untouched.

## Uninstall

```bash
apiary uninstall
```

It shows you everything it will remove, including Claude Code and Codex if Apiary installed them, and asks first. See [Uninstall Apiary completely](uninstall.md) for what it removes and keeps, and its options.


## Updating from inside Apiary

**Settings → System → Updates** checks GitHub. You choose how often: **every day** (the default), **every week**, **every month**, or **only when you press the button**. A new version is **downloaded but not installed**, and an **Update ready** chip appears at the top.

### If nothing is running

Press **Install**. Apiary restarts and shows a progress screen. If applying the update fails, Apiary reports whether it restored the previous checkout. Inspect the installation before restarting if rollback could not finish.

### If agents are working

Apiary holds new work while existing jobs finish. When the count reaches zero, press **Update now!** to install the reviewed commit. New work resumes after the restart. You can cancel while waiting.

### After the update: What's new

The first thing you see after the restart is a **What's new** window listing what changed since the version you had before. Links inside it open in a new tab so you can come back to the list, and it stays until you press **OK**.

Installs that are not a git checkout cannot self-update. Updating from 0.6.x or older: do the first update with `git pull` and a restart.
