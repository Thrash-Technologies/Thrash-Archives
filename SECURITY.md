# Security Policy

## Supported versions

Only the latest release on [GitHub Releases](https://github.com/Thrash-Technologies/Thrash-Archives/releases/latest) gets security fixes. Please update before reporting.

| Version | Supported |
| --- | --- |
| Latest release | Yes |
| Older releases | No |

## Reporting a vulnerability

**Do not open a public issue for security problems.**

Report it privately by email to the maintainer, Muhammad Zaini, at [muhammadzaini1118@gmail.com](mailto:muhammadzaini1118@gmail.com). Put `[Thrash Archive Tools security]` at the start of the subject.

Please include:

- what the problem is and what an attacker could do with it,
- the affected part, your browser and operating system, and the Thrash Archive Tools version (the release tag, e.g. `v0.1.0+1`),
- steps to reproduce, or a proof of concept,
- any fix you have in mind.

You should get a first reply within 7 days. Once the issue is confirmed, a fix goes into the next release and the problem is described in its release notes, with credit to you unless you would rather stay anonymous.

## Security model

muhammadzaini1118@gmail.com](mailto:muhammadzaini1118@gmail.com). Put `[Thrash Archive Tools runs entirely in the browser. It reads only the files the user picks, processes them on the device and offers the result as a download. It has no server, no accounts and no analytics. Options (never files) are kept in `localStorage`.

In scope: script injection through file names, file content or metadata, any request that sends user data to a server, and archive entries that escape the extraction folder (`../`, absolute paths).

Not a vulnerability: running out of memory on very large files, and problems inside a browser or operating system.
