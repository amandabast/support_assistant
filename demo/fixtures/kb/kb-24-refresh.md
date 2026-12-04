# Check the dashboard refresh after a successful sync (2.4.x)

Synthetic troubleshooting article · Connector 2.4.x only

## Purpose

Determine whether a completed connector sync was followed by a refresh of the reporting dataset. Establish the timeline before handing a stale sales dashboard to Reporting Support. Integration Support supplies the sync evidence. Reporting Support owns dataset and dashboard refresh investigation.

## When it applies

Use this procedure for connector version `2.4.x` when the run record confirms the sync completed successfully and the customer reports that the dashboard still shows older data. Verify the version against the run log and any deployment record. If the sync failed during source connection or row processing, investigate that failure first. If the version is missing or disputed, resolve it before applying this version-specific procedure.

## Identify the dataset and timestamps

- Confirm that the customer is viewing the sales dashboard and dataset fed by the affected connector instance. Record the workspace or dashboard identifier where available.
- Record the last successful connector run ID, its completion time, and the dashboard's last data refresh time. Use one time zone for both timestamps.
- Verify that the dashboard timestamp represents the data refresh. A browser reload time, report viewing time, or article update time is a different event. Record the timestamp as unavailable if no data refresh time is exposed.
- Check the documented reporting schedule. Note the first refresh window that should follow the completed sync, including any known schedule offset.

## How to troubleshoot

1. Compare the dashboard's last data refresh timestamp with the affected connector's last successful sync completion time. Include the expected reporting refresh window in the comparison.
2. If the sync completed after the last dashboard refresh and the next scheduled window is still pending, record when the refresh is due and recheck afterward. Leave the connector untouched.
3. If that window has passed and the dashboard timestamp is still older, send Reporting Support the connector run ID, both timestamps with their time zone, the expected refresh window, and the affected dashboard or dataset ID.
4. If the dashboard shows a refresh after the sync but the displayed data still looks stale, record the selected reporting period or filters and an example of the missing data. Reporting Support can then review the dataset or report configuration with evidence from the customer view.

## Verify recovery and close

Confirm the dashboard shows a data refresh after the successful sync and that the affected reporting period includes the expected data. Record the verification time and the dataset or dashboard identifier on the ticket.
