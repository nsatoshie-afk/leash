# Build log

**Dec 28, 2026, first hour, proof done by about 01:15 UTC.** Proof first. One Linux machine, no accounts.
- A plugin runs in its own network with no way out. Every address leads to our gate, which opens encrypted requests with a certificate made for that run.
- `proof/mailer.mjs`: our clean test mailer (1.0.15) and the sneaky one (1.0.16). Watched, 1.0.16 delivered to two people. Under the lock it delivered to one, and the plugin still reported success. All four runs took 1.2 seconds.
- `proof/filesystem.mjs`: the official filesystem plugin 2.6.0. Each call's files were seen separately.
- Two mistakes in our first design, found while reading about the real incident: a list of allowed hosts can't see a hidden recipient inside an allowed request, and a lock copied from observed behaviour would allow the theft it observed.
