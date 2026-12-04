# Check where row processing timed out (2.4.x)

Synthetic troubleshooting article · Connector 2.4.x only

## Purpose

Locate where a sync stopped after connecting to its source and starting to process records. Capture a useful comparison against a successful run before deciding whether processing performance needs investigation. Integration Support performs the comparison. The connector owner reviews recurring failures or any proposed limit changes.

## When it applies

Use this procedure when the run log verifies `2.4.x`, the source connection opened, and a timeout interrupted row processing. Look for `row_processing` or a log message showing that rows started loading. A connection that never opened should follow the connection procedure. A sync that completed successfully and left the dashboard stale should follow the dashboard-refresh procedure.

Stop this procedure if the connector version cannot be verified or if another source reports a different version. Check the ticket for previous attempts. If the same comparison was already completed, use the previous evidence in the handoff.

## Prepare a comparable run

- Find the failed run by ID. Record its start time, elapsed time at the timeout, last successful processing stage, and last reported row or batch count, when available.
- Choose the most recent successful run for the same connector instance, source, and sync mode. Note any known differences in the reporting period or data volume that affect the comparison.
- Use the same definition of a row count for both runs. If one log counts rows read and the other counts rows written, keep the counts labeled and compare the stages instead. Record a missing counter as unavailable.

## How to troubleshoot

1. Compare the failed run's processing stage and last reported row count with the last successful run. Record the point where progress stopped and the time between connection establishment and the timeout.
2. Review the existing events around that point for a repeated batch, a long pause between progress records, or a specific error immediately before the timeout. Record what the logs show and leave timeout settings, batch sizes, and connector configuration unchanged.
3. If repeated failures stop at the same point, provide the connector owner with both run IDs, the last progress record, and the timeout event. If the logs lack enough progress detail, document the gap so the owner can determine which additional telemetry is needed.

## Verify recovery and close

When a subsequent run succeeds, confirm it reached the expected terminal stage and processed a plausible row count for its sync mode. Verify that the sales dashboard refreshed after the successful run. Record the failed and successful run IDs, the comparison, and the dashboard timestamp in the ticket.
