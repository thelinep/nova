# Launchers

Double-click **Maataa.command** in the brahmini folder for a menu of everything here. Each script also works on its own.

| Script | What it does |
| --- | --- |
| Maataa - Start coding | Starts Ollama and Maataa, makes sure a coding model is installed, approves ~/Maataa Projects, offers the coding checks |
| Lipi - Measure OCR | Measures the Brahmi OCR on your own photos of inscriptions against scholars' readings (readings.csv) and writes ocr-report.md |
| Lipi - Kiosk | Opens the Lipi OS kiosk full screen (a visitor types a name and sees it in Brahmi and other historic scripts); offline; settings by holding the top-left corner for 3 seconds |
| Maataa - Run all checks | Runs the unit tests, the 19 browser checks (Playwright; downloads Chromium once), the desktop-app Rust checks and the real-model checks with the main model, and writes one summary to nova-console/data/checks/all-checks-latest.md |
| Connect GPU machine | Links Workstation to a rented GPU machine (RunPod, Vast.ai, E2E) or your own PC through an SSH tunnel; ComfyUI there stays local and is installed from a tagged release |
| Maataa - Test with real models | Runs the coding loop and text skills against the local Ollama models you pick, and saves a pass/fail report per model in nova-console/data/checks |
| Maataa - Try a new model | Downloads one Ollama model you name, runs the same checks on it, shows the memory it uses, then asks whether to keep or remove it |
| Build NOVA app | Runs the tests and packs Maataa Workstation.app, the .dmg and the portable folder into nova-console/packaging/dist |
| Install Maataa app | Puts the newest built app into /Applications. An older copy goes to the Trash after you agree |
| Check NOVA on this Mac | Runs every media feature once and writes a report |
| Install ComfyUI for NOVA · Start ComfyUI for NOVA | The image engine, about 13 GB |
| Add upscale model · Add tensor view · Add audio models · Add ACE-Step 1.5 · Add Wan video models | ComfyUI add-ons and models |
| Install Kokoro voices for NOVA · Add multilingual speech model · Install LTX-2 video for NOVA | Voices, speech-to-text, video with sound |
| AAI - Set up | The Vidyut derivation engine for Maataa AAI |
| Lipi - Install font tools | fontTools (about 10 MB) so the Lipi OS conjunct editor can rebuild the Maataa Lipi fonts |
| Lipi - Install OCR · Lipi - Train OCR | The Brahmi OCR tools (about 80 MB) and retraining the OCR model on this Mac |
| Guru 0–6 | Guru: fix PyTorch, set up, corpus, train, talk, add to Ollama, look up a sutra. Corpus and Train are blocked by the current I7 gate |
| Build / Rebuild event directory · Fill event directory gaps from Google · Build event map | The Brahmini Knowledge Collector's event directory |
| Compare song engines · Rename local model to guru-maataa | Utilities |
| Push to GitHub as thelinep | Switches the GitHub CLI to the thelinep account, pushes, then switches back. The older Push to GitHub uses the Mac's saved login, which is wortforfilms and is refused |

Most installers can also be started from the **Install** page inside Maataa, which shows sizes, free space and what is already installed.
