# Selene

Cycle, temperature and mucus charting with Sensiplan double-check evaluation. See [METHOD.md](METHOD.md) for every charting rule and [NUTRITION.md](NUTRITION.md) for the nutrition content, each with sources.

This repo holds the app code only. Data lives in one JSON file in a separate private repo, read and written through the GitHub API with a fine-grained token. Each phone keeps a copy, works offline and syncs when it can; when both phones edit, the newest edit to each day wins.

## Set up

1. **Pages.** In this repo: Settings > Pages > Source: Deploy from a branch > `main` / `(root)` > Save.
2. **Token.** GitHub Settings > Developer settings > Personal access tokens > Fine-grained tokens > Generate new token. Repository access: only the private data repo. Permissions: Contents, Read and write.
3. **First phone.** Open the Pages site, add it to the Home Screen (Share > Add to Home Screen), open it from the icon, then Settings > GitHub sync > Save and sync.
4. **Second phone.** On the first phone, Settings > Copy setup code; send it privately. On the second phone, paste it under Settings > Paste a setup code.

The Home Screen app keeps its own storage, separate from Safari, so set it up from the icon.

## Privacy

GitHub Pages sites are public, so nothing personal goes in this repo. The token sits in each phone's browser storage, and anyone holding it can read and write the data repo. Revoke it on GitHub if a phone is lost.

## Tests

`node tests/engine.test.js`

## Fonts

Newsreader (Production Type) and Atkinson Hyperlegible (Braille Institute), both under the SIL Open Font License. Licence texts are in `fonts/`.
