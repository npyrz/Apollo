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

**Your agents**

- An agent started from Apollo runs with whatever access T3 Code gives it, which may be everything your account can do.
- So anyone signed in to Apollo can have an agent run code on your computers. Choose the password with that in mind.
- The wiki is read by every agent. Treat a change to it like a change to their instructions.
