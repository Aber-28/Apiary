# The Server chip (machine usage)

The **Server** chip in the top bar shows the health of the computer Apiary runs on, without filling the bar with numbers.

- A **green dot** means everything is fine. The chip just says *Server*.
- When something is running out, the dot turns **amber** (75% or more) or **red** (90% or more), and the chip names the problem, for example **Disk 92%**.
- **Click the chip** to see all the figures: **CPU**, **RAM**, **Disk** and **network speed** (download ↓ and upload ↑), refreshed **every second**. Hover over a figure for details: cores and load, gigabytes used and free.

Network speed adds up the real network cards; loopback, containers and virtual bridges are left out. The figures are read from Linux, the same source a task manager uses, so they add almost no load.

The chip shows only the local machine, not your other servers. Those are on the [Infrastructure](infrastructure.md) and [Health](health.md) pages. On a phone the chip is hidden, and it pauses while the page is in the background.
