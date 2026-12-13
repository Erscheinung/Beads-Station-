# App icon

`app-icon.svg` is the master: a prompt chevron strung from beads on a thread,
with an amber cursor. Original artwork for Beads Station.

Regenerate every size after editing it:

```sh
node scripts/render-icon.mjs            # -> design/icon/app-icon-1024.png
npx tauri icon design/icon/app-icon-1024.png -o src-tauri/icons
rm -rf src-tauri/icons/android src-tauri/icons/ios src-tauri/icons/64x64.png
cp design/icon/app-icon.svg public/app-icon.svg
```
