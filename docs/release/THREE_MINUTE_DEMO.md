# Three-minute founder demo — Northstar Deploy

**Target length:** 3:00.

**Status:** timed run-of-show prepared; a live spoken rehearsal/recording has not been performed in this environment. Oajjas and Aarushi should rehearse with the clean demo database before capture.

**Truth rule:** read only values visible in the current run. Do not invent evidence, source success, customer demand, metrics, or model accuracy.

| Time | Screen/action | Spoken track |
| --- | --- | --- |
| 0:00–0:20 | Open `/chat`; create the Northstar Deploy decision. | “CAVIL helps a founder challenge a product bet before committing engineering time. Northstar Deploy is fictional; every included internal CSV row is synthetic.” |
| 0:20–0:40 | Review the brief and confirm it. | “We make the segment, desired outcome, and human-approval constraint explicit first. Confirmation is a real gate: research and evidence review do not start on an unconfirmed brief.” |
| 0:40–1:00 | Upload the three labelled CSVs and add the chosen public URL. Show parsing preview and source provenance. | “These feature requests, support tickets, and usage aggregates go through normal parsing and persistence. The public source is read-only. If it fails, CAVIL reports that failure instead of pretending it searched.” |
| 1:00–1:25 | Start decomposition and the bounded research run. | “CAVIL creates falsifiable hypotheses and separate support-seeking and disconfirmation plans. The run is bounded; model or adapter fallback is shown rather than hidden.” |
| 1:25–1:55 | Open the evidence workspace; inspect actual supporting and disconfirming cards. | “Each card keeps the exact excerpt, locator, source link, capture date, independent quality dimensions, and limitations together. Synthetic internal evidence is labelled. A missing counterexample is not confirmation.” |
| 1:55–2:15 | Review one material card; edit its relationship or mark it unresolved. Show the audit event. | “Here I change the suggested relationship. My override is stored separately with the original suggestion, actor, note, and timestamp. The system does not rewrite the model’s original view.” |
| 2:15–2:40 | Open the experiment workspace; review cohort, method, duration, metric, baseline plan, guardrails, success and failure rules, and rationale. Save edits. | “The experiment remains a draft until its required fields and evidence blockers are resolved. We use a collection plan when a baseline value is not available; no baseline or effect is invented.” |
| 2:40–2:52 | Explicitly approve using the founder checkpoint. | “This approval applies to the experiment record only. CAVIL never executes a rollout or makes the final build, kill, or pivot decision.” |
| 2:52–3:00 | Download and briefly open the JSON decision record. | “The dossier preserves the confirmed brief, hypotheses, evidence and adjudications, plus the approved experiment snapshot and approval event. The decision stays with the founder.” |

## Capture checklist

- Start from an isolated, clean SQLite database and verify the fixture list says `SYNTHETIC`.
- Use one selected public URL and inspect its canonical URL/excerpt before capture.
- Wait for actual workflow status; do not narrate while a request is unresolved.
- If an adapter fails, show the partial/failure state and state that coverage is incomplete.
- Ensure the final downloaded JSON filename and approval snapshot are visible.
- Stop at 3:00; do not use synthetic metrics as real company outcomes.
- Record the actual rehearsal duration and note any steps that exceed the timebox before calling this demo rehearsed.
