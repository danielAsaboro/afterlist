# Eval

Runs the real pipeline on one household's photos, then scores it against a hand inventory: the on-device scan, the same-object grouping, the counts and the merge.

Photos and labels are private. They live in `$EVAL_DATA/<set>/` (default `../hackathon/eval-data`), outside this repo. Never commit them.

```bash
node --import ./experiments/eval/hooks.mjs experiments/eval/prep.ts <set> <photo-export-folder>   # macOS (sips)
npx vite --config experiments/eval/vite.config.ts                                                # http://127.0.0.1:5175
# In Chrome with Gemini Nano: /experiments/eval/run.html?set=<set>, then press Start
node --import ./experiments/eval/hooks.mjs experiments/eval/score.ts <set> [--same 0.6 --unsure 0.45]
```

- Truth format: `truth.ts`.
- Scan and box output is cached in `<set>/raw/`, so rescoring takes seconds.
- To test a prompt or embedding change, give it a new cache tag: `&scan=<tag>` or `&sight=<tag>&only=sight` on the run page, and `--scan <tag>` or `--sight <tag>` when scoring.
