# Handover — brahmini / Maataa Workstation

Last updated: 2026-12-09 (by Claude, session https://claude.ai/code/session_018RmhsDQ34Afq56shZmemVL)

**हिंदी सार (Hemant के लिए):** चरण 1 पूरा है। 28 नवंबर को चैट मुख्य पेज बना और local agents स्थिर हुए; 7 दिसंबर को picture/video engines और GPU मशीन जोड़ने का काम commit हुआ और `master` को काम वाली branch के बराबर लाया गया।
8 दिसंबर: Lipi OS में era styles, Tamil-Brahmi, print-ready export, kiosk, visitors के लिए QR और OCR नापने का launcher जुड़ा। Product brief / price sheet: https://claude.ai/artifact/Q335RmmgxChefDcQWdvyvv (kiosk/film के दाम आपको भरने हैं)।
9 दिसंबर: संयुक्ताक्षरों की जाँच और सुधार, नाम कोश (343 नाम), शब्द कोश (175 शब्द), Kosh tab, letters board पर युगों की पट्टी और संयुक्ताक्षर बोर्ड, आज की लिपियों के नासिक नियम, और 8 पन्नों की "Your name in Brahmi" नाम-किताब (PDF)। UI options canvas: https://claude.ai/artifact/FbEeRH9uiCZADjHcsXjeEg
प्रोडक्शन-तैयारी रिपोर्ट: https://claude.ai/artifact/2okJevx3RySdxbdc7sLLgy । आपके फ़ैसले बाक़ी हैं (नीचे "Open decisions")।

---

## 1. Owner and how to talk to him
- Hemant (Vesahe Film Solutions). Writes Hindi / Hinglish. **Reply in plain, layman-friendly Hindi.**
- He runs launchers himself and pastes Terminal output back. Give him a launcher to double-click rather than shell commands where possible.

## 2. Repo, branch, pushing
- Mac path: `/Users/vesahe/Documents/Repos/brahmini`. GitHub: `thelinep/nova`.
- Working branch: **`codex/absorb-tlps-locations`**. On 2026-12-07 `master` was fast-forwarded to it (it had been 256 commits behind); keep them equal. The push launcher pushes both.
- **Push only via `launchers/Push to GitHub as thelinep.command`** (switches `gh` to the `thelinep` account; the default account `wortforfilms` gets 403).
- Do **not** commit `nova-console/e2e/settings-privacy-state.spec.js` (untracked, not ours).
- If you work from a sandbox/VM on the connected folder: deletes are blocked until Hemant allows them, so git leaves `.git/*.lock` and `tmp_obj_*` files behind. Ask for delete permission first (cleared on 2026-12-07). The VM's git (2.34) may call the Mac's index corrupt (`feature.manyfiles`); `git reset -q` rebuilds it without touching files. Use `TMPDIR=$HOME/t` for tests if `/tmp` is full; Guru's torch tests need ~1 GB free.
- Commit style: conventional (`feat(x): …`, `fix(x): …`), plain-language body.

## 3. What the projects are
- `nova-console/` — **Maataa Workstation**: Node 22, zero-dependency `server.js`, UI in `public/index.html`, logic in `lib/`, skills in `skills/`, tests `tests/*.test.js` (node:test), Playwright e2e in `e2e/`, Tauri packaging.
- `guru/` — Python package; tests `pytest tests` (use a venv; e.g. `/tmp/gv`).
- `launchers/` + `Maataa.command` — double-click menus for Hemant.
- Roadmap doc (Claude Docs): https://claude.ai/artifact/GmMLLgradavjyngPpVS3Cx — tabs: Roadmap, License list, Phase 1 kit, Investor readiness.

## 4. Test status (2026-12-09)
- nova-console: `node --test tests/*.test.js` → 969 tests, 959 pass, 9 skipped; 1 fails only in the VM (`agent-browser.test.js`: no Playwright Chromium in the VM; passes on the Mac).
- Mac, `Maataa - Run all checks` 2026-12-08: 97/97 browser checks, Rust 21/21, real models 9/10 (translate names without glossary).
- Release evidence: `Build NOVA app.command` now records tests, artifact-manifest, clean-install and a signed update-manifest (`scripts/release-evidence.js`, `scripts/clean-install-check.js`; signing key in `~/.maataa-release`, public key `packaging/update-public-key.pem`). Still missing: codesign, notarization (need Apple Developer ID). Check with `npm run release:check`.
- Not run in the VM: 19 Playwright e2e specs, Rust tests, real-model checks — Hemant runs `launchers/Maataa - Run all checks.command` on the Mac; summary in `nova-console/data/checks/all-checks-latest.md`.
- guru (2026-12-07, without torch): 395 run, 394 pass; 7 torch files not run. Earlier on the Mac: 494 pass, 5 skipped, **1 VM-only flaky**: `tests/test_model_artifact_inspector.py::test_same_size_rewrite_with_mtime_restore_is_rejected` (Linux VM has coarse ctime; passes on the Mac). The earlier "7 failing" guru tests all pass now — no code change was needed.
- Real-model checks: `launchers/Maataa - Test with real models.command` (runs `nova-console/scripts/validate-real-models.js`: loop, summarize, translate, translate-glossary, slides, shotlist, shotlist-hindi, vision, 11 Indian languages). `launchers/Maataa - Try a new model.command` pulls + checks + keep/remove.

## 5. Local models (Mac: 18 GB RAM, ~9.9 GB disk free on 2026-12-07 after cleanup)
| Model | Status |
|---|---|
| `maataa` (Llama 3.2 + system prompt) | fast English work; Llama 3.2 Community License. Model list last checked on the Mac 2026-11-12. |
| `qwen3.5:9b-q4_K_M` | **main model** (decided 2026-12-07; `lib/main-model.js`, override `MAATAA_MAIN_MODEL`). 11/11 Indic, vision, Apache 2.0. Needs the glossary for name spelling. Skills send `think:false`. |
| removed | gemma4:12b (2026-12-07, to free disk), llama3.2-vision (broken on Ollama ≥0.30), qwen2.5-coder:7b, gpt-oss:20b (flaky under memory pressure) |
- Ollama 0.40.x. Prefer `-q4_K_M` tags: plain tags may pull MLX builds (slower; no `format:'json'` → we fall back to plain text in `lib/ollama.js`).
- Embeddings: default `nomic-embed-text` (`lib/knowledge.js`, env `EMBED_MODEL`).

## 6. What was done recently (newest first)
- 2026-12-08/09 `774e880`…`d881a7c` — **Lipi OS, letters and books** (checked on the Mac by typing on the kiosk):
  - Conjuncts checked with HarfBuzz in 21 fonts (39 clusters) and on the kiosk. Fixed: Dives Akuru boxes (Noto Serif Dives Akuru 2.000 lacks ca ja nya sha kha gha aa ii uu, anusvara, digits; `tools/build-lipi-scripts.py --fonts-only` drops what a font cannot draw, recorded as `notInFont`, kept in Devanagari); a kept letter keeps its signs (no dotted circle); Kharoshthi ङ्ग; outlined export draws kept letters with Noto Sans Devanagari; kiosk `fit()` measures ink (deep stacks, right-to-left width) and refits when fonts load.
  - Nasal before a consonant per script: Bengali/Odia/Malayalam join the class nasal (হেমন্ত); Gurmukhi tippi/bindi and addak (ਹੇਮੰਤ, ਪੱਤਾ, ਕੰਮ). IAST of nukta letters per ISO 15919 (fātimā).
  - नाम कोश `lib/lipi-names.json` (`tools/build-lipi-names.py`, 343 names, 458 spellings; `lib/lipi-phonetic.js` looks names up first). शब्द कोश `lib/lipi-brahmi-lexicon.json` 130 → 175 headwords; the 45 new ones carry `review` (check against Hultzsch 1925). `lib/lipi-kosh.js`, `GET /api/lipi/kosh`, Lipi OS tab "Kosh · कोश".
  - Letters board: Tamil-Brahmi column (ḻa ṟa ṉa), "Through the ages" strip per letter, 15th board of 22 conjuncts.
  - Name book `lib/lipi-namebook.js`: 8-page A5 outlined PDF from a name; `POST /api/lipi/namebook`; Export panel button; kiosk phone page link (setting "Name book on the phone page", default on). Noto Sans Bengali, Gurmukhi, Gujarati, Oriya, Telugu, Kannada, Malayalam shipped (fontsource 5.3.1, OFL).
  - Design canvas (UI options, language/sponsors/support/legal drafts, pricing matrix, conjunct chart, name-book sample): https://claude.ai/artifact/FbEeRH9uiCZADjHcsXjeEg
- 2026-12-08 `2135c6a`, `a9f088f`, `bff8528` — **Lipi OS**:
  - Era styles `Brah+Kush`/`Brah+Gupt`/`Brah+Turk` and Tamil-Brahmi `Brah-Taml` (30 scripts). Fonts are built by `tools/build-lipi-era-fonts.py` (fontTools + skia-pathops); the puḷḷi is a mark-to-base above.
  - Export: PDF/SVG with outlined letters, PNG made in the browser (`lib/lipi-export.js`, `tools/lipi-shape.py` with uharfbuzz; font tools are in `~/.maataa/fonttools`, installed by `scripts/install-font-tools-mac.sh`).
  - Kiosk `public/lipi-kiosk.html` + `launchers/Lipi - Kiosk.command`; phonetic Roman→Devanagari names (`lib/lipi-phonetic.js`).
  - **QR for visitors** (`lib/lipi-share.js`): an opt-in, separate, read-only server on 0.0.0.0:8790 (`NOVA_LIPI_SHARE_PORT`). It serves only tokenised visitor files for 15 min, GET/HEAD only, with a strict CSP, and every start is audited. Maataa itself stays 127.0.0.1-only. QR library: vendored qrcode-generator 2.0.4 (MIT).
  - OCR measurement: `scripts/lipi-ocr-eval.js` + `launchers/Lipi - Measure OCR.command` (readings.csv → ocr-report.md, CER + akshara F1). Known: 6.8% CER on generated lines, 9.4% on Lumbini.
  - Not yet tried: QR with real phones on a venue Wi-Fi (macOS asks to allow incoming connections for node the first time).
- 2026-12-07 `e116830`…`20a2b93`: release evidence (above); encryption keys for provider API keys and the vault moved into the Mac Keychain (`lib/key-store.js`, migrates file keys after a read-back check; files remain the fallback off-Mac / under node --test / `NOVA_KEYCHAIN=0`); main model `qwen3.5:9b-q4_K_M` as default where nobody picked one; `Maataa - Run all checks` launcher; GPU machine hardening (ComfyUI from tagged releases only, refuses a ComfyUI port open to the internet, private temp file, host-identity advice, privacy note). License list in the roadmap doc now covers Wan 2.2, LTX-2.3, LTX API, FLUX (fal.ai yes; self-hosted [dev] non-commercial), Kling API, SDXL.
- 2026-12-07 `b8c6001`: Picture engines and Video engines in Settings — this Mac (ComfyUI, LTX `lib/video-ltx.js`), a GPU machine through an SSH tunnel (`launchers/Connect GPU machine.command`, `scripts/gpu-machine-setup.sh`; ComfyUI on the GPU listens on its 127.0.0.1 only), or online (FLUX on fal.ai, LTX, Kling; keys encrypted in `secretRecords`). Code: `lib/image-engines.js`, `lib/video-engines.js`, `image-gen.withBase`.
- 2026-11-28 `8d10e67`: frozen blank console fixed (markdown renderer loop), lucide icons bundled offline, start-up error notice.
- 2026-11-28 `6e5c34b`: MAATAA chat served at `/chat/` as the main page (old console at `/console`, `NOVA_HOME=console` keeps it at `/`); agents plan first, repair tool calls, partial answer at the round limit, default to a local tool-capable model (newer Qwen first); `scripts/agent-eval.js` scores models on read-only file tasks; chat `body.instructions`; `GET /api/system/disk`; desktop app waits 90 s and ignores a stale lock.
- Workspace panel keeps typed text/focus/caret across the 2 s dev-loop refresh (`keepTypedInput` in `public/index.html`).
- Chat **Think** button (`thinkToggleBtn`); thinking models answer without thinking by default (`lib/chat-turn.js`, `lib/skill-host.js` `modelThinks`).
- Translate: phonetic name rules + **glossary** input + one correction round (`skills/translate.js`).
- Indian-language detection by script (`lib/indic-lang.js`); voice replies use a matching voice (`lib/voice-chat.js`).
- Print/PDF view for saved skill outputs (`lib/print-view.js`, `GET /api/skill-outputs/:id/print`).
- Shot list per screenplay scene, ≥3 shots, Hindi headings (`skills/shotlist.js`); slide count check (`skills/pptx.js`); summary citation repair (`skills/summarize.js`).
- Launchers: push as thelinep, real-model tests, try-a-new-model (auto-updates Ollama, MLX warning).

## 7. Open decisions (ask Hemant)
1. ~~Main model~~ — done 2026-12-07 (License list updated; Phase 1 kit tab may still name the old model).
2. ~~Remove `gemma4`~~ — removed 2026-12-07 (disk was full; 9.9 GB free after cleanup).
3. Build a **Settings name-glossary** (saved once, applied to every translation)?
4. (Latest ask) Coding / folder-understanding models: proposed adding two checks to `validate-real-models.js` — (a) answer a question from a file, (b) edit a file via a tool call — then compare `qwen3.5:9b` vs `ministral-3:8b` (~6 GB, reliable tool calls), and `nomic-embed-text` vs `qwen3-embedding:0.6b` (multilingual, code). Raise `num_ctx` to ~32k for coding (not more on 18 GB). Big coders (qwen3-coder:30b, devstral) do not fit this Mac.

5. Before customers: Apple Developer account for codesign + notarization; SDXL licence terms check; decide the 18 unmerged branches (mostly `codex/guru-*`); review the results of `Maataa - Run all checks` from the Mac.

6. Lipi OS: fill in the kiosk/film prices in the product brief (link at the top); run Lipi - Measure OCR on 30–50 photos before selling OCR (the 82 gallery images have no scholars' readings yet; Hultzsch/Fleet/Lüders give them).
7. Lipi OS: record the 21 approximate letter sounds (aspirates घ झ ढ ध भ, ऋ ॠ ऌ ॡ, …) with a Sanskrit speaker; have the 45 new शब्द कोश entries checked against Hultzsch; have the draft terms/privacy (DPDP Act 2023, Rules 2025) checked by a lawyer.
8. Lipi OS, not built yet: the kiosk's 11-language interface and sponsor strip (designed only); Grantha deep stacks slightly overflow their name-book card.

## 8. Next phases
See the roadmap doc. Phase 1 (services + film-toolkit pilot) is done in code; business items (3 service clients, pilot project choice) are Hemant's.
