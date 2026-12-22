# Working in this repo

## Shell commands

The user approves shell commands by hand or through an allowlist that matches
exact command prefixes, so keep every command simple:

- One command per call. Don't chain with `&&`, `;` or `|`, don't wrap in
  subshells, and don't prefix with `cd`: the working directory is already the
  repo root.
- Create and edit files with the file editing tools, never with shell
  redirection, heredocs, `sed` or `echo`.
- Read and search with the file reading and search tools, not `cat`, `grep`,
  `ls` or `find`.
- Don't start or stop servers. The user runs `npm run dev` on
  http://localhost:8080; it recompiles and restarts on save, so test against
  it. If it isn't running, ask the user to start it.
- Standard commands, run exactly like this:
  - Type-check (src and scripts, writes nothing): `npx tsc -p tsconfig.eslint.json`
  - Lint: `npm run lint`
  - Format: `npx prettier --write <files>`
- Browser tests: keep one reusable puppeteer script outside the repo that takes
  arguments, rather than writing a new one each time.
