# Restart the sync

Synthetic troubleshooting article · General guidance

## Purpose

Document a single, controlled restart attempt for a scheduled integration run where the tenant's normal operating procedure permits one. Support owns the decision to request a restart. The system or queue owner controls any approval required to execute it.

## When it applies

Use only when the failed run is confirmed, the ticket and run history have no restart for the same incident, and the tenant's operating procedure explicitly permits the action. This article provides general process guidance. Verify connector version and use approved connector-specific instructions for any version-dependent operation.

## Review the run and its state

- Match the reported failure to an exact run ID, connector instance, source, and destination. Record the scheduled time, failure stage, and first error before queuing any recovery action.
- Check the run history for a restart submitted by another technician or an automated retry. If one is already active or pending, monitor it instead of submitting another run.
- Review whether the failed run wrote any partial data. If the restart policy does not cover partial processing or duplicate writes, hold the action and consult the system owner.
- Confirm the appropriate approval, execution window, and recovery procedure. Keep the original run record available for comparison.

## How to troubleshoot

1. If the restart is permitted and has never been attempted for this incident, use the approved support procedure to restart the sync once. Record the new run ID and the time it was queued.
2. Wait for a terminal status. Record the failure stage and first error if it fails. Compare them with the original run and avoid additional restart attempts.
3. If the run fails again, verify the installed connector version and use the failure stage to find the applicable connector-specific procedure. Capture any unknown or disputed version in the handoff.

## Verify recovery and close

Confirm that the restarted run completed successfully and that the sales dashboard's data timestamp reflects a refresh after that run. Add the original and restarted run IDs, outcome, and dashboard verification to the ticket. A successful restart can establish recovery while the original cause remains unknown.
