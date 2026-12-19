# Photobook Tracker

Page kung saan makikita ng clients kung nasaang stage na ang photobook nila, gamit ang tracking number (PB-XXXX-XXXX).

## Paano i-setup (isang beses lang)

1. Gumawa ng **public** repository sa GitHub, halimbawa `photobook-tracker`.
2. I-upload ang lahat ng files dito (Add file → Upload files). Kasama ang `data.json` at `.nojekyll`.
3. Settings → Pages → Source: **Deploy from a branch**, Branch: **main**, folder **/ (root)** → Save.
   Lalabas ang link mo: `https://USERNAME.github.io/photobook-tracker/`
4. Gumawa ng token: GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token.
   - Repository access: **Only select repositories** → piliin ang `photobook-tracker`
   - Permissions → Repository permissions → **Contents: Read and write**
   - Expiration: piliin ang pinakamatagal na gusto mo (kapag nag-expire, gumawa lang ng bago at ilagay sa Settings ng tracker)
5. Buksan ang link mo, pindutin ang **Owner login**, ilagay ang passcode (8+ characters), repository at token.

## Paano gumagana

- Naka-save ang orders sa `data.json`. Naka-encrypt ang bawat order gamit ang tracking number nito, at ang buong listahan mo ay naka-lock sa passcode mo, kaya kahit public ang repo, hindi mababasa ng iba ang detalye ng clients.
- Bawat Save / Next stage ay gumagawa ng commit sa repo. Makikita ng clients ang update after mga 1 minuto.
- Gumamit ng mahabang passcode. Kapag nakalimutan, hindi na mabubuksan ang order list (gagana pa rin ang tracking ng clients). Mag-**Copy backup** paminsan-minsan sa Settings.
- Desktop app: sa Chrome o Edge, buksan ang link → menu (⋮) → **Install** / "Apps → Install this site as an app".
