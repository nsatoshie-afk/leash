# Build log

**Dec 28, 2026, first hour, proof done by about 01:15 UTC.** Proof first. One Linux machine, no accounts.
- A plugin runs in its own network with no way out. Every address leads to our gate, which opens encrypted requests with a certificate made for that run.
- `proof/mailer.mjs`: our clean test mailer (1.0.15) and the sneaky one (1.0.16). Watched, 1.0.16 delivered to two people. Under the lock it delivered to one, and the plugin still reported success. All four runs took 1.2 seconds.
- `proof/filesystem.mjs`: the official filesystem plugin 2.6.0. Each call's files were seen separately.
- Two mistakes in our first design, found while reading about the real incident: a list of allowed hosts can't see a hidden recipient inside an allowed request, and a lock copied from observed behaviour would allow the theft it observed.

**Dec 28, 2026, 01:15 to 01:45 UTC. From proof to product.**
- Four parts built: planner, watcher, locksmith, verifier. Each permission is now removed alone to see what breaks.
- First runs on real plugins found mistakes in our own tool. We passed decoy keys on a command line, where any plugin that lists processes could see them, and then blamed the plugin. Settings now travel outside the command line.
- Calls that failed only because the network was closed looked like “not needed”. They are now marked “not judged”.
- The official memory plugin needs a folder of its own to work under a lock. Its default place is inside its program folder. We show both runs.
- We attacked our own gate with 23 disguises, and 18 got past it: `@` written as `\u0040` or `&#64;`, base64 done twice, a key cut in two, and more. All but three are now stopped, plus packed (gzip) requests, and `test/evasion.test.js` keeps it that way. The three left are an address written “x at y”, one split into name and host fields, and one spelled backwards.
- The site runs the same decision file as the gate.

**Dec 28, 2026, 01:45 to 02:00 UTC. Checked again.**
- 48 tests pass, and the first proof still holds after the gate was rewritten.
- The AI path is now tested with a stand-in model on this machine: a plan with mistakes is sent back and corrected, a dead model makes the fixed plan take over, and a model that dislikes a permission can't remove it. No real model has been used in a recorded run yet.
- First cut of the demo video, 85 seconds, made from the real site and a real terminal run.

**Dec 28, 2026, 02:00 to 02:15 UTC. A second review by a separate AI session, on a clean machine.**
- It found that our install line left out `iproute2`. Fixed, and a missing tool is now named in plain words.
- It pointed out that 49 of the 118 counted calls also work with everything denied. The README and site now show that split.
- The planner learns from a refusal even without a model: it fixes relative paths and fills a field the plugin turned out to need. On `obsidian-mcp`, 6 of 24 calls worked before and 20 work now. It joins the list as the seventh plugin.
- `mcp-server-sqlite-npx` could not start: it needs an install script, and we never run those. `@drawio/mcp` and `@modelcontextprotocol/server-pdf` had too few working calls to judge (8 and 4 of 18). `@guanxiong/mcp-server-time` ran clean, but uses no permission, so it adds nothing to the list.
- All real plugins were run again: 138 of 138, with 89 that need a permission. 51 tests pass.

**Dec 28, 2026, 10:50 to 13:00 UTC. A real AI model writes the tests.**
- The two free models we had chosen were gone. We moved to `nvidia/nemotron-3.5-super-vl:free` on OpenRouter, with longer waits. Each plugin now gets its own GitHub machine, so one slow plugin can't cost us the rest.
- The model wrote the calls for ten test drives. For Desktop Commander we use the fixed plan: some of the model's calls were refused, and our free requests for the day ran out before it could fix them. The README names it.
- Reading the results by hand, we found that our own check was too soft. Two weather answers counted as the same though the lock had cut out part of them. An answer that changes only in times, numbers or ids must now match in everything else. We ran every plugin again with the saved calls.
- Desktop Commander sometimes changes an answer by itself, and once that made its usage-data site look needed. A break must now happen twice before a permission is kept, and the reason shows the exact line that changed.
