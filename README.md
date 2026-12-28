# Leash

**Your AI plugin does what you asked. Nothing else.**

Leash test-drives an AI plugin with pretend data, writes the smallest lock it can prove, and keeps that lock on while you use it.

**[Open the site](https://nsatoshie-afk.github.io/leash/)** · [Test drives as recorded](results) · [How it is built](docs/ARCHITECTURE.md)

Not connected to [strongdm/leash](https://github.com/strongdm/leash), a separate project that runs coding agents in containers.

## Try it in 60 seconds (nothing to install)

1. Open the site and press **Lock on**. You see one recorded email go out twice, then once.
2. Go to **Attack it yourself**. Change the request and try to sneak an address or the key past the lock. Your browser runs the real decision file.
3. Open any real plugin in **Test drives** to see each call and the reason for each permission.
4. For a live run, open an issue here titled `audit: mcp-server-markdown`, or name another npm package. GitHub runs the test drive and answers in the issue.

## The story

In September 2025 a plugin called `postmark-mcp` got one new line. It sent a hidden copy of every email to an outside address. It had 1,643 downloads, and Koi Security [found it](https://thehackernews.com/2025/09/first-malicious-mcp-server-found.html).

For example, picture someone who runs a small office and asks an assistant to email an offer to Anna. The assistant says “sent”. Anna gets it. So does a stranger, and nothing on the screen says so.

A list of allowed websites doesn't help. The copy travelled inside a normal request to the right mail service. You have to open the request and ask: did anyone ask for this second address?

That is what Leash does. The email to Anna still arrives. The copy doesn't leave.

## It ran for real

<!-- NUMBERS -->
**144 of 144 working calls gave the same result under the lock, across 9 test drives of real plugins from npm.** 108 of those calls break without a permission. The other 36 work with everything denied, so they are the easy part. “Same” means the same text in 119 calls and the same apart from times, numbers and ids in 22. In 3 the answer changes on every run, so we check that it works, reports no new problem and saves the same files. The plugins needed 23 permissions in total. An AI model wrote 114 of the 144 calls (`nvidia/nemotron-3.5-super-vl:free`, a free model on OpenRouter). The fixed plan, with no AI, wrote the rest: `@wonderwhy-er/desktop-commander`. Not in that count: `@modelcontextprotocol/server-memory`, which can’t save its notes until you give it a folder; `duckduckgo-mcp-server`, which could not be tested on that machine.
<!-- /NUMBERS -->

- Raw proof: [docs/raw](docs/raw), and the command that repeats it: `node proof/mailer.mjs`
- Full records of every run: [results](results)
- `npm test` includes 24 ways to hide an address or a key inside an allowed request

The email plugin in the proof is our own copycat, labelled as a test plugin. It uses a pretend mail service. We never ran the real malicious package.

## How it works

1. **Planner** reads the tool list and writes realistic test calls. An AI model writes them when a key is set, otherwise a fixed plan does. Code checks them, and a refused call is corrected and tried again.
2. **Watcher** runs the plugin in a sealed box and records files, programs, sites and the content of each request.
3. **Locksmith** starts from “deny everything” and keeps a permission only if a normal call breaks without it.
4. **Verifier** replays the calls in a new box under the lock. Results must match and nothing extra may leave.

The AI writes tests and asks questions. It never decides what is allowed. More in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Use it on your own computer

Linux, or Ubuntu inside Windows (WSL), with Node 22 or newer:

```
sudo apt install bubblewrap strace iproute2 openssl
node bin/leash.js audit mcp-server-markdown -- /work
```

If a tool is missing, the command names it. This writes a report and a lock file. Then put this in your AI app's plugin settings, with your real folder:

```
node bin/leash.js run --lock mcp-server-markdown-1.0.2.lock.json mcp-server-markdown -- /home/you/notes
```

To let a model write the test calls, set `LEASH_LLM_KEY` (an OpenRouter key works, free models are the default). See `.env.example`.

## Where each judging point is met

| Judging point | Where to look |
|---|---|
| Technical architecture and engineering depth | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), the sandbox in `src/sandbox.js`, the gate in `src/gate.js`, failure handling table |
| Innovation | `src/decide.js`: what leaves is compared with what was asked. Every permission comes with the failure that proves it's needed |
| Real use and scale | Works on published plugins with no changes to them. A lock is one small file a team can review and share |
| Execution and demo clarity | The site, the 60-second path above, and the recorded runs |

## Why not the tools that exist?

These are good projects, and they solve nearby problems. This is what we read in their pages in December 2026.

| Project | What it does | What we do differently |
|---|---|---|
| [ToolHive](https://github.com/stacklok/toolhive) | Runs each plugin in its own container with a permission file | We write that file by testing, and look inside allowed requests |
| [mcp-audit](https://github.com/BhaveshThapar/mcp-audit) | Records what a plugin touches when it starts, with a fake key as bait | We call every tool, then replay under a lock and keep it on afterwards |
| [mcp-least-privilege](https://github.com/karanb192/mcp-least-privilege), [mcp-lurk](https://github.com/dkhproject/mcp-lurk) | Learn a policy from what a plugin does | A learned policy also learns the theft. We remove each permission to see if it was needed, and compare recipients with the call |
| [strongdm/leash](https://github.com/strongdm/leash) | Runs coding agents in containers under policies you write. Same name, different project | We work per plugin, and prove each permission |

We didn't find one that compares the content of a request with the tool call behind it. Not finding one doesn't mean none exists.

## Honest limits

- Linux only (WSL on Windows). No websockets, HTTP/2 only services or pinned certificates.
- A plugin that hides data in its own private code, inside a site it may use, can still get that past.
- A test drive shows what the plugin did that day. That is why the lock stays on.
- A failed or skipped call is never counted as a success. The site shows each one.
- Nobody outside our own testing has used this yet.

## Credits

Built during the Zyrelyx Global AI Hackathon, December 2026, with Claude as the coding assistant. The code has no npm dependencies.

- [bubblewrap](https://github.com/containers/bubblewrap), [strace](https://strace.io), OpenSSL and Node.js do the low-level work
- Fonts: Bricolage Grotesque and JetBrains Mono, SIL Open Font License
- The video reuses music and editing scripts from our earlier project, [Pipecheck](https://github.com/nsatoshie-afk/pipecheck). The voice is the open Kokoro model
- The incident was found and reported by Koi Security
