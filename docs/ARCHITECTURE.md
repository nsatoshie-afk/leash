# Architecture and setup

## The parts

```
AI app ⇄ run.js ⇄ [ plugin in a sealed box ] ⇄ gate.js ⇄ internet
                        files, programs          every request opened,
                        limited by the lock      compared with the call
```

| Part | File | Job |
|---|---|---|
| Planner | `src/planner.js`, `src/model.js`, `src/schema.js` | Turns the plugin's own tool list into test calls. A model writes them, code checks each one against the tool's schema, sends mistakes back once, and falls back to a fixed plan |
| Watcher | `src/session.js`, `src/sandbox.js`, `src/netns.js`, `src/trace.js`, `src/gate.js` | Runs the calls and records files, programs, sites and what was in each request |
| Locksmith | `src/lock.js`, `src/audit.js` | Collects what was used, sets aside anything that touched a planted secret, then removes permissions one at a time |
| Verifier | `src/verify.js` | Replays the calls in a new box and compares answers, files and mail |
| Reviewer | `src/review.js` | Lets a model question a permission. It can only add a question for the owner. It can't allow anything |
| Decision | `src/decide.js`, `src/inspect.js` | Pass, edit or refuse one request. No AI, no network, no clock. The website runs this same file |

## One test drive, step by step

1. The package is downloaded from npm. Install scripts never run.
2. A pretend world is made: people, files, and decoy keys that exist nowhere else.
3. The plugin starts in its own network with no route out. Its name lookups and connections all end at our gate, which opens encrypted requests with a certificate made for that one run.
4. The planned calls run once with nothing blocked. A second identical run shows which answers change by themselves, such as clocks, so they aren't blamed on the lock.
5. The calls run with everything denied. This is the floor.
6. Each permission is taken away alone. If every call still gives the same result, the permission is dropped. If a call breaks, the step is run once more, because some plugins change an answer now and then by themselves. A break that happens both times is written down as the reason to keep the permission.
7. The final lock is replayed in a new box. It is approved only if all counted calls match and nothing extra leaves.

**What “the same” means.** An answer that was identical in both open runs must be identical under the lock. If the two open runs differ only in times, numbers or random ids, the locked answer may differ only in those too. If the answer changes completely on every run, the call must work, report no new problem and save the same files. The site and README count these three groups apart.

Web answers from step 4 are recorded and played back in steps 5 to 7, so a slow or changing site can't change the verdict.

## The lock file

A small JSON file: package, version and checksum, folders, sites, programs, settings, and a fingerprint of each tool's description. Anything missing is denied. If an update changes a tool's description, that tool is hidden until you test it again.

## When things go wrong

| Failure | What happens |
|---|---|
| The model is down, slow or writes nonsense | Next model, then the fixed plan. The report says which one wrote the calls |
| A tool stops the plugin | That call is left out, the plugin restarts, and the report says so |
| A blocked plugin hangs | Each call has a time limit based on its normal speed |
| Fewer than half the calls work with no lock | Verdict is "could not test", never "clean" |
| A request is packed or in a protocol the gate can't read | Refused under a lock |
| An unknown address sits in a place that can't be edited safely | The whole request is refused instead of guessing |

## Limits

Linux only (WSL on Windows). IPv4 only. No websockets, HTTP/2 only services, gRPC or pinned certificates. Plugins that must compile code at install time won't start. Data hidden in a private code inside an allowed site can get past. In everyday mode, an address you mentioned earlier in the same session stays allowed until the session ends.

## Setup

Needs Node 22 or newer, `bubblewrap`, `strace`, `iproute2` and `openssl`. There are no npm packages to install.

```
sudo apt install bubblewrap strace iproute2 openssl
npm test
node bin/leash.js audit mcp-server-markdown -- /work
```

On Ubuntu 24.04 the sandbox may need this once per restart: `sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0`. It lets normal users make sandboxes, which Ubuntu limits by default, so set it back to 1 when you finish.
