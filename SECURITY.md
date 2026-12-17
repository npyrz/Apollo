# Security

## Report a problem privately

Use [GitHub's private report form](https://github.com/npyrz/Apollo/security/advisories/new). Please don't open a public issue for a vulnerability, and leave real keys and personal data out of the report.

Say which commit you're on, your operating system, how to reproduce it, and what someone could do with it. This is a spare-time project, so there's no promised response time.

## What to expect from Apollo

It's early and hasn't had a security audit. These are the limits it's built around:

**The hub**

- It's for one person. There are no separate accounts or permissions.
- It listens only on its own machine. To reach it from elsewhere, put a private network such as Tailscale in front. Don't put it on the public internet.
- It answers only to `localhost` and the names you list in `config.toml`, and refuses changes sent by other websites.
- The first password needs a code from the hub's own window. After 10 wrong tries it pauses for 5 minutes.
- Passwords, sign-ins and keys are stored only as hashes. To-dos, drafts and agents' last messages are stored as plain text in `~/.apollo`, so protect that computer's account and disk.

**The companion**

- Each computer has its own key. It can report that computer's agents and collect its jobs, and nothing else. Removing the computer on the System page cancels the key.
- The hub can only ask it to start an agent in a project you listed, or to answer an open question. It checks every request itself.
- What you type reaches T3 Code through its input, never as part of a command line.

**VMs**

- The hub asks each vm-it address you add whether it's up, every few seconds while a page that shows it is open. It sends no password or key, and keeps none.

**The front door**

- It's optional, and nothing of Apollo is on the public internet without it. It has no key until you make one.
- It answers one path, and only if Amazon signed the request in the last few minutes, for your skill and your Amazon account.
- Its key can read the words of today's unfinished to-dos, add one, list the names of your projects, save a draft for an agent, and change the lights (unless locked). It can't change or delete a to-do, see your agents, see, start or discard a draft, change the lights lock, or read any lights settings. `npm run door-key -- off` cancels it at once.
- Anyone who can talk to your Echo can do those things. A draft does nothing until you press Start, so read one marked "from Alexa" before you do.
- What you say is kept out of its log. Amazon keeps its own voice history, which you can delete in the Alexa app.
- It runs on the hub's computer, so run it as an account that can't open your files. If it were broken into, it could still connect to other programs listening on that computer.

**Lights**

- Lights settings (a Tuya Access ID and Secret and Device ID, or a `.env` path) live in your environment, that `.env`, or `config.toml` in `~/.apollo`. They are never stored in Apollo's database, never sent to a browser or to Alexa, and never written to a log. The state Apollo sends out is words only: on or off, a colour name, a brightness.
- The lock stops Alexa and any Discord bot sharing the state file. It never locks out a signed-in browser, which is how you unlock it again.
- A `command` provider is a program you chose, run without a shell and given nothing but fixed arguments from `config.toml` plus a JSON request on stdin. What it prints on stderr can reach the screen, so a program of your own shouldn't print secrets.

**Your agents**

- An agent started from Apollo runs with whatever access T3 Code gives it, which may be everything your account can do.
- So anyone signed in to Apollo can have an agent run code on your computers. Choose the password with that in mind.
- The wiki is read by every agent. Treat a change to it like a change to their instructions.
