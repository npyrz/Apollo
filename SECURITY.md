# Security

## Report a problem privately

Use [GitHub's private report form](https://github.com/npyrz/Apollo/security/advisories/new). Please don't open a public issue for a vulnerability, and leave real keys and personal data out of the report.

Say which commit you're on, your operating system, how to reproduce it, and what someone could do with it. This is a spare-time project, so there's no promised response time.

## What to expect from Apollo

It's early and hasn't had a security audit. These are the limits it's built around:

- It's for one person. There are no separate accounts or permissions.
- The hub listens only on its own machine, never directly on your network or the internet.
- Agents started from Apollo run with whatever access your agent app gives them.
