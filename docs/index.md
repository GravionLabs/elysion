---
title: Elysion
template: splash
vpHero:
  name: Elysion
  text: A collaborative whiteboard you can self-host
  tagline: An open-source alternative to Mural. Draw together in realtime, share boards and rooms, run a timer and a dot voting. Versions below 1.0.
hero:
  actions:
    - text: Run it
      link: /self-hosting
      variant: primary
    - text: Live demo
      link: /demo/
      variant: secondary
    - text: Specifications
      link: /specs/frontend
      variant: secondary
    - text: View on GitHub
      link: https://github.com/GravionLabs/elysion
      variant: secondary
features:
  - title: Boards, rooms and templates
    details: A board overview with rooms for teams, sharing with the roles owner, editor and viewer, built-in templates and your own, and PDF, PNG, SVG and .excalidraw export.
  - title: A realtime canvas
    details: Excalidraw in the ariadne look, light and dark, with sticky notes, connectors and a minimap. Every change is merged by Yjs CRDTs, and you see everybody's cursor.
  - title: Facilitation
    details: A shared timer with a countdown for everybody, and a dot voting with a ranked result when it ends, by the facilitator or when everybody has voted.
  - title: Identity you control
    details: Login through Keycloak. The BFF, the realtime service and the business backend each check the token, and a viewer's changes are refused by the server.
  - title: Four images
    details: Every merge to main publishes the frontend, BFF, realtime and business backend images to GHCR and creates a GitHub release, versioned by GitVersion.
  - title: A demo in one command
    details: pnpm demo starts the whole stack with Docker, including its own Valkey, and three users to log in with.
---

## Try it

The [live demo](https://gravionlabs.github.io/elysion/demo/) is the whole app in your browser, with nothing to install and no account: boards and rooms, templates, drawing with images, dot voting and the timer, versions and sharing with made-up people, in English and German. Its data stays in this browser. Administration, the audit log, webhooks, access tokens and working with other people are left out.

For the whole application:

With Docker, in one command (the images are built from a checkout; `docs/self-hosting.md` runs the published ones):

```sh
git clone https://github.com/GravionLabs/elysion.git && cd elysion
pnpm demo        # then open http://localhost and log in as dev, dev1 or dev2 (the password is the username)
```

## Where to read on

- [User guide](./user-guide.md): boards and rooms, the canvas, sharing, versions, the agenda, the timer and the dot voting, with screenshots (also in [German](./user-guide.de.md)).
- [MCP server](./mcp.md): let an AI agent read your boards, make one from a template and carry the actions of a retro over, with a token on your own computer.
- [Self-hosting](./self-hosting.md): the published images, running the demo from them, and what a real deployment needs.
- [Specifications](./specs/frontend.md): how each service behaves, as built.
- [Decisions](./adr/0001-gateway-and-bff.md): why it is built this way (the ADRs).
- [Roadmap](./roadmap.md): what has been built and what is next. Read [what is missing](../README.md#what-is-missing) before relying on it.
