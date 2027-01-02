# ToDo List — Get Rewarded!


Create and complete TODO items, with a reward.

A deployment of the master branch of this repository is at [todo.metanet.app](https://todo.metanet.app)

## Overview

This TODO list application goes beyond the classic demo traditionally used to teach people the basics of UI libraries. It showcases Metanet technologies like tokenization, identity, encryption and state management. To learn more, [check out the accompanying tutorial series](https://docs.projectbabbage.com/docs/quickstarts/your-first-bsv-app).

To learn more about building Bitcoin-powered applications for the Metanet with these tools, head over to the [Babbage Docs](https://docs.projectbabbage.com).

## Standard BSV project structure.

Helpful Links:

- [LARS (for local development)](https://github.com/bitcoin-sv/lars)
- [CARS CLI (for cloud deployment)](https://github.com/bitcoin-sv/cars-cli)
- [RUN YOUR OWN CARS NODE](https://github.com/bitcoin-sv/cars-node)
- [Specification for deployment-info.json](https://github.com/bitcoin-sv/BRCs/blob/master/apps/0102.md)

## Getting Started

- Clone this repository
- Run `npm i` to install dependencies
- Run `npm run lars` to configure the local environment according to your needs
- Use `npm run start` to spin up and start writing code
- When you're ready to publish your project, start by running `npm run cars` and configuring one (or, especially for overlays, ideally multiple) hosting provider(s)
- For each of your configurations, execute `npm run build` to create CARS project artifacts
- Deploy with `npm run deploy` and your project will be online
- Use `cars` interactively, or visit your hosting provider(s) web portals, to view logs, configure custom domains, and pay your hosting bills
- Share your new BSV project, it is now online!

## Directory Structure

The project structure is roughly as follows, although it can vary by project.

```
| - deployment-info.json
| - package.json
| - local-data/
| - frontend/
  | - package.json
  | - webpack.config.js
  | - src/...
  | - public/...
  | - build/...
| - backend/
  | - package.json
  | - tsconfig.json
  | - mod.ts
  | - src/
    | - contracts/...
    | - lookup-services/...
    | - topic-managers/...
    | - script-templates/...
  | - artifacts/
  | - dist/
```

The one constant is `deployment-info.json`.

## License

[Open BSV License](./LICENSE.txt)


## Published wallet packages

The frontend connects directly to the wallet with SDK 4.6.0. The embedded
browser uses its installed bridge. Other browsers use SDK discovery.
ToDo does not sell wallet funding or add a developer fee. A low balance
leaves the task open so the user can add funds in their own wallet and
choose when to try again. Wallet fees can still apply.

If task preparation stops before submission, the user can edit the draft.
After submission, an error or lost response keeps an activity check in place
across a restart. Even a decline or low-balance code can lose payment details
in transit. The check is read-only and there is no automatic second attempt.
Stop waiting closes the prompt without claiming to cancel a wallet operation.
Only a successful receipt, a confirmed abort before signing, or the user's
review of their wallet and task list clears the pending step.

`npm test` in `frontend` includes complete task encryption, PushDrop locking,
full transaction evidence, JSON cold-cache recovery, task read/decryption and
redemption with an independently validated signature. These use synthetic
owned transactions and a synthetic Merkle anchor; they do not broadcast or
claim chain SPV, live funding, native-wallet permission-token behavior or
production release approval. The BRC-116 manifest requests task access without
a spending allowance; qualify real permissions and payment prompts with the
signed wallet before release.

The root CARS/LARS packages are development and deployment tools. Their
separate nested SDK 2 dependencies remain within their declared ranges; they
are not part of the shipped frontend bundle. The root direct SDK is 4.6.0,
and the former global override is removed so legacy tools are not silently
forced onto an unsupported API. Keep the app runtime graph and operational
CLI versions distinct when auditing or releasing.
