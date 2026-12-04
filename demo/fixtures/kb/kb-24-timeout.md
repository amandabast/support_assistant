# Check where row processing timed out (2.4.x)

Synthetic troubleshooting article · Connector 2.4.x only

## When it applies

The source connection was established, rows started loading, and the log shows a timeout during processing. Do not use this article for a connection that never opened.

## How to troubleshoot

1. Compare the failed run's processing stage and row count with the last successful run.
2. Record where progress stopped before changing any limits. Verify the next successful sync refreshed the dashboard.
