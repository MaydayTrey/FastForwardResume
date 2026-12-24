# FastForwardResume

A local application that tells a job seeker what to add to their resume to land a specific role, how long it will take, and which path gives the best return. It runs entirely on your own computer.

## Run it

Requires Node.js 22.18 or later.

```
npm start
```

The first run installs dependencies. The app then opens in your browser at http://localhost:4310. Your data is kept in the `data` folder and stays there between runs.

## Develop

```
npm test
npm run typecheck
```

The specification is in `docs/spec`. Project conventions are in `CLAUDE.md`.
